import {test} from 'node:test';
import assert from 'node:assert/strict';
import {antennaChannels,antennaGuide,createAntennaService,rokuAddress} from '../server/antenna.js';

const row=(number,name='Station',type='air-digital',hidden=false)=>`<channel><number>${number}</number><name>${name}</name><type>${type}</type><user-hidden>${hidden}</user-hidden></channel>`;
const lineup=`<tv-channels>${row('6.10','News &amp; Weather')}${row('6.2')}${row('10.1')}${row('6.2')}${row('8.1','Hidden','air-digital',true)}${row('7.1','Cable','cable-digital')}${row('bad/../launch')}${row('4','Analog','air-analog')}</tv-channels>`;
function fixture(){
  const requests=[],states=new Map();let time=0;
  const service=createAntennaService({allowExternalHandoff:true,clock:()=>time,fetcher:async(url,options)=>{
    requests.push({url,method:options.method});const parsed=new URL(url),state=states.get(parsed.hostname)||{};
    let body='';if(parsed.pathname==='/query/device-info')body=`<device-info><is-tv>${state.tv!==false}</is-tv></device-info>`;
    else if(parsed.pathname==='/query/tv-channels'){if(state.blocked)return{ok:false,status:403};body=state.lineup??lineup;}
    else if(parsed.pathname==='/query/apps')body=state.noInput?'<apps/>':'<apps><app id="tvinput.dtv" type="tvin">Live TV</app></apps>';
    else if(parsed.pathname==='/launch/tvinput.dtv'){if(state.launchBlocked)return{ok:false,status:403};}
    else throw Error('Unexpected URL '+url);
    return{ok:true,text:async()=>body};
  }});
  return{service,states,requests,tick:n=>{time+=n;}};
}
test('antenna discovery respects hidden stations and broadcast types and preserves decimal numbers',()=>{
  const channels=antennaChannels(lineup);assert.deepEqual(channels.map(c=>c.number),['4','6.2','6.10','10.1']);assert.equal(channels[2].name,'News & Weather');
  assert.equal(antennaChannels('<tv-channels/>').length,0);assert.throws(()=>antennaChannels('<error/>'),/lineup/);
  const guide=antennaGuide(channels,10000,9000,14400);assert.equal(guide[2].number,'6.10');assert.equal(guide[0].slots[0].id,'antenna:4');assert.match(guide[0].listings[0].description,/antenna player/);assert.equal(guide[0].graphics,null);
});
test('input switching is not advertised as in-app support and cannot be launched by the production service',async()=>{
  let requests=0;const service=createAntennaService({fetcher:async()=>{requests++;throw Error('Unexpected network request');}});
  const result=await service.capability('192.168.50.77');assert.equal(result.supported,false);assert.equal(result.reason,'in-app-source-required');assert.deepEqual(result.channels,[]);
  await assert.rejects(service.tune('192.168.50.77','antenna:6.1'),/not available/);assert.equal(requests,0);
});
test('capability checks use only private socket addresses and never mistake a Roku player for a TV',async()=>{
  const {service,states,requests}=fixture();for(const ip of ['127.0.0.1','::1','8.8.8.8','roku.example','169.254.1.2','192.168.1.2:8060']){assert.equal(rokuAddress(ip),null);assert.equal((await service.capability(ip)).supported,false);}assert.equal(requests.length,0);
  assert.equal(rokuAddress('::ffff:192.168.50.77'),'192.168.50.77');
  states.set('192.168.1.2',{tv:false});assert.equal((await service.capability('192.168.1.2')).reason,'not-roku-tv');assert.equal(requests.length,1);
});
test('blocked network control, missing tuner inputs, and empty scans hide the feature; recovery is automatic',async()=>{
  const {service,states,tick}=fixture();states.set('192.168.1.2',{blocked:true});assert.equal((await service.capability('192.168.1.2')).reason,'network-control-disabled');
  states.set('192.168.1.2',{noInput:true});tick(10001);assert.equal((await service.capability('192.168.1.2')).reason,'no-antenna-input');
  states.set('192.168.1.2',{lineup:'<tv-channels/>'});tick(10001);assert.equal((await service.capability('192.168.1.2')).reason,'no-scanned-channels');
  states.set('192.168.1.2',{});tick(10001);assert.equal((await service.capability('192.168.1.2')).supported,true);
});
test('discovery is cached, concurrent probes share work, and each TV has its own lineup',async()=>{
  const {service,states,requests}=fixture();const [a,b]=await Promise.all([service.capability('192.168.1.2'),service.capability('192.168.1.2')]);assert.equal(a,b);assert.equal(requests.length,3);await service.capability('192.168.1.2');assert.equal(requests.length,3);
  states.set('192.168.1.3',{lineup:`<tv-channels>${row('44.1')}</tv-channels>`});assert.deepEqual((await service.capability('192.168.1.3')).channels.map(c=>c.number),['44.1']);assert.equal(a.channels.length,4);
});
test('tuning freshly validates the local lineup and can only open a listed antenna channel on that TV',async()=>{
  const {service,states,requests}=fixture();await service.capability('192.168.1.2');
  await assert.rejects(service.tune('192.168.1.2','antenna:99.1'),/no longer/);await assert.rejects(service.tune('192.168.1.2','antenna:6.2&other=true'),/no longer/);assert.equal(requests.filter(r=>r.method==='POST').length,0);
  const result=await service.tune('::ffff:192.168.1.2','antenna:6.10');assert.equal(result.handoff,true);assert.equal(requests.at(-1).url,'http://192.168.1.2:8060/launch/tvinput.dtv?ch=6.10');
  states.set('192.168.1.2',{blocked:true});await assert.rejects(service.tune('192.168.1.2','antenna:6.10'),/not available/);assert.equal((await service.capability('192.168.1.2')).supported,false);
  states.set('192.168.1.2',{launchBlocked:true});await assert.rejects(service.tune('192.168.1.2','antenna:6.10'),/Enable Control/);
});
