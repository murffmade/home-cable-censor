import {isIP} from 'node:net';

// The destination always comes from the requesting Roku's socket, never a URL
// or forwarded header supplied by a browser. Antenna video stays on that TV.
export function rokuAddress(address='') {
  const ip=address.replace(/^::ffff:/,'');
  if(isIP(ip)!==4)return null;
  const [a,b]=ip.split('.').map(Number);
  return a===10||a===192&&b===168||a===172&&b>=16&&b<=31?ip:null;
}
function xmlText(xml,tag){
  const value=new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`,'i').exec(xml)?.[1]||'';
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&#(x[\da-f]+|\d+);|&(amp|lt|gt|quot|apos);/gi,(raw,code,name)=>{
    if(code){const point=code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):Number(code);return point>0&&point<=0x10ffff?String.fromCodePoint(point):'';}
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[name.toLowerCase()];
  }).trim();
}
export function antennaChannels(xml){
  if(!/<tv-channels\b/i.test(xml))throw Error('The TV did not return an antenna lineup.');
  const channels=new Map();
  for(const [entry] of xml.matchAll(/<channel\b[^>]*>[\s\S]*?<\/channel>/gi)){
    const number=xmlText(entry,'number'),type=xmlText(entry,'type');
    if(!/^\d{1,3}(?:\.\d{1,3})?$/.test(number)||!['air-digital','air-analog'].includes(type)||xmlText(entry,'user-hidden')==='true')continue;
    channels.set(number,{id:`antenna:${number}`,type:'antenna',number,name:(xmlText(entry,'name')||`Antenna ${number}`).slice(0,200)});
  }
  return [...channels.values()].sort((a,b)=>a.number.localeCompare(b.number,'en',{numeric:true})).slice(0,500);
}
export function antennaGuide(channels,now,start,end){
  return channels.map(channel=>{
    const description='Over-the-air broadcast from this TV’s antenna. Opens the TV’s antenna player. Press Home and open Home Cable to return. Program listings are available in the TV’s Live TV guide.';
    const slot={id:channel.id,title:'Antenna TV · '+channel.name,kind:'antenna',description,start,end,duration:end-start,offset:Math.max(0,now-start),genres:[],hasSubtitles:false};
    return {...channel,graphics:null,slots:[slot],listings:[slot]};
  });
}
export function createAntennaService({fetcher=fetch,clock=Date.now,allowExternalHandoff=false}={}){
  const cache=new Map(),pending=new Map();
  async function request(ip,resource,method='GET'){
    const response=await fetcher(`http://${ip}:8060/${resource}`,{method,redirect:'error',signal:AbortSignal.timeout(2500)});
    if(!response.ok){const error=Error(response.status===403?'Enable Control by mobile apps in the Roku TV’s advanced system settings.':`The TV could not open antenna channels (HTTP ${response.status}).`);error.status=response.status;throw error;}
    const text=await response.text();if(text.length>512000)throw Error('The TV returned an oversized response.');return text;
  }
  async function probe(ip){
    try{
      const device=await request(ip,'query/device-info');
      if(xmlText(device,'is-tv')!=='true')return{supported:false,reason:'not-roku-tv',channels:[]};
      const [lineup,apps]=await Promise.all([request(ip,'query/tv-channels'),request(ip,'query/apps')]);
      if(!/<app\b[^>]*\bid=["']tvinput\.dtv["']/i.test(apps))return{supported:false,reason:'no-antenna-input',channels:[]};
      const channels=antennaChannels(lineup);
      return {supported:channels.length>0,reason:channels.length?'ready':'no-scanned-channels',channels};
    }catch(error){return{supported:false,reason:error.status===403?'network-control-disabled':'unavailable',channels:[]};}
  }
  async function capability(address,{fresh=false}={}){
    // A native-input handoff is not in-app playback. Do not advertise scanned
    // TV channels as playable until an actual stream source is available.
    // The legacy handoff remains opt-in for diagnostic tests only.
    if(!allowExternalHandoff)return{supported:false,reason:'in-app-source-required',channels:[]};
    const ip=rokuAddress(address);if(!ip)return{supported:false,reason:'not-local-roku-tv',channels:[]};
    const saved=cache.get(ip);
    if(!fresh&&saved&&clock()-saved.at<(saved.value.supported?60000:10000))return saved.value;
    if(pending.has(ip))return pending.get(ip);
    const job=probe(ip).then(value=>{if(cache.size>=100)cache.delete(cache.keys().next().value);cache.set(ip,{at:clock(),value});return value;}).finally(()=>pending.delete(ip));
    pending.set(ip,job);return job;
  }
  return {capability,async tune(address,id){
    const ip=rokuAddress(address),state=await capability(address,{fresh:true});
    if(!state.supported){const error=Error('Antenna TV is not available on this device. Check the antenna, channel scan, and Control by mobile apps setting on your Roku TV.');error.status=409;throw error;}
    const channel=state.channels.find(c=>c.id===id);if(!channel){const error=Error('That antenna channel is no longer in this TV’s lineup. Reopen the guide.');error.status=404;throw error;}
    try{await request(ip,`launch/tvinput.dtv?ch=${encodeURIComponent(channel.number)}`,'POST');}catch(error){cache.delete(ip);throw error;}
    return{handoff:true,channel};
  }};
}
