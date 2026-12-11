import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {fetchWeather,resolveWeatherZip,createWeatherService} from '../server/weather-service.js';
import {weatherSlides} from '../server/weather-renderer.js';
import {schedule,guideWindow,validateLibrary} from '../server/schedule.js';
import {weatherMusic} from '../server/weather-music.js';
const config={zip:'76657',location:'McGregor, TX',latitude:31.4431,longitude:-97.3943};
function provider({noAlerts=false,noObservation=false}={}){
  return async url=>{
    if(url.includes('zippopotam'))return {places:[{'place name':'McGregor','state abbreviation':'TX',latitude:'31.4431',longitude:'-97.3943'}]};
    if(url.includes('/points/'))return {properties:{timeZone:'America/Chicago',forecast:'https://api.weather.gov/forecast',forecastHourly:'https://api.weather.gov/hourly',observationStations:'https://api.weather.gov/stations'}};
    const period={name:'Today',startTime:new Date(Date.now()-60000).toISOString(),endTime:new Date(Date.now()+86400000).toISOString(),temperature:70,temperatureUnit:'F',shortForecast:'Partly cloudy',detailedForecast:'Partly cloudy with light winds.',windSpeed:'5 mph',windDirection:'N',probabilityOfPrecipitation:{value:null}};
    if(url.endsWith('/forecast')||url.endsWith('/hourly'))return {properties:{updated:new Date().toISOString(),periods:[period]}};
    if(url.includes('/alerts/')){if(noAlerts)throw Error('Alerts unavailable');return {features:[]};}
    if(url.endsWith('/stations'))return {features:[{properties:{stationIdentifier:'KPWG'}}]};
    if(url.includes('/observations/')){if(noObservation)throw Error('Observation unavailable');return {properties:{temperature:{value:20},windSpeed:{value:16.09344,unitCode:'wmoUnit:km_h-1'},relativeHumidity:{value:60},textDescription:'Cloudy',timestamp:new Date().toISOString()}};}
    throw Error('Unexpected request '+url);
  };
}
test('ZIP lookup and NWS weather preserve missing values and distinguish unavailable alerts',async()=>{
  assert.deepEqual(await resolveWeatherZip('76657',provider()),config);
  await assert.rejects(resolveWeatherZip('../76657',provider()),/ZIP/);
  const data=await fetchWeather(config,provider());assert.equal(data.current.temperature,68);assert.ok(Math.abs(data.current.windMph-10)<0.01);assert.equal(data.periods[0].rainChance,null);assert.deepEqual(data.alerts,[]);
  const missing=await fetchWeather(config,provider({noAlerts:true,noObservation:true}));assert.equal(missing.current,null);assert.equal(missing.alerts,null);
  assert.match(weatherSlides(missing).at(-1).lines[0],/unavailable/);
  assert.match(weatherSlides(missing)[1].lines[2],/--%/,'missing rain chance must not become zero');
});
test('weather channels have a continuous two-minute clock shared by the guide and tuning',()=>{
  const channel={id:'weather',name:'LOCAL WEATHER',number:14,type:'weather',weather:config,playlist:[],epoch:0};validateLibrary({media:[],channels:[channel]});
  const slots=schedule(channel,[],1000,3);assert.equal(slots[0].id,'weather:weather');assert.equal(slots[0].start,960);assert.equal(slots[0].offset,40);assert.equal(slots[1].start,1080);
  const grid=guideWindow(channel,[],1000,1500);for(const entry of grid)assert.equal(schedule(channel,[],entry.start+1,1)[0].start,entry.start);
  assert.throws(()=>validateLibrary({media:[],channels:[{...channel,weather:{...config,latitude:100}}]}),/location/);
});
test('weather video jobs are shared, cached across restarts, and retain clearly marked data after failures',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'home-cable-weather-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  let builds=0,fail=false;const render=async(data,file)=>{builds++;await writeFile(file,'test video');};
  const service=await createWeatherService({dataDir:directory,root:process.cwd(),getChannels:()=>[],fetchJSON:async url=>{if(fail)throw Error('Offline');return provider()(url);},render});
  const [a,b]=await Promise.all([service.ensure(config),service.ensure(config)]);assert.equal(a.version,b.version);assert.equal(builds,1);
  const withMusic=await service.ensure({...config,musicEnabled:true,musicVolume:20});assert.notEqual(withMusic.version,a.version);assert.equal(withMusic.data.musicEnabled,true);assert.equal(withMusic.data.musicVolume,20);
  const channel={id:'one',weather:config};const plan=await service.plan(channel,{offset:25,requestKey:'native'});assert.equal(plan.position,25);assert.equal(plan.requestKey,'native');assert.match(plan.url,/\.mp4$/);
  fail=true;await service.ensure(config,true);assert.match(service.status(config).error,/Offline/);assert.equal(service.status(config).ready,true);
  const cached=JSON.parse(await readFile(path.join(directory,'weather/76657.json'),'utf8'));assert.equal(cached.data.current.temperature,68);assert.match(cached.data.error,/Offline/);
  await service.close();
  const restored=await createWeatherService({dataDir:directory,root:process.cwd(),getChannels:()=>[],fetchJSON:provider(),render});assert.equal(restored.status(config).ready,true);await restored.close();
});
test('original weather music contains bounded stereo audio with the requested duration',()=>{
  const wave=weatherMusic(12,12000);assert.equal(wave.toString('ascii',0,4),'RIFF');assert.equal(wave.readUInt16LE(22),2);assert.equal(wave.readUInt32LE(24),12000);assert.equal((wave.length-44)/4/12000,12);
  let energy=0,peak=0,difference=0;for(let i=44;i<wave.length;i+=4){const left=wave.readInt16LE(i),right=wave.readInt16LE(i+2);energy+=left*left;peak=Math.max(peak,Math.abs(left),Math.abs(right));difference+=Math.abs(left-right);}
  assert.ok(energy>0);assert.ok(peak<32767);assert.ok(difference>0);
});

test('weather refresh choices control cache expiry, survive restart, and allow manual refresh',async t=>{
 const directory=await mkdtemp(path.join(tmpdir(),'home-cable-weather-frequency-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 let clock=Date.now(),builds=0;
 const options={dataDir:directory,root:process.cwd(),getChannels:()=>[],fetchJSON:provider(),now:()=>clock,render:async(data,file)=>{builds++;await writeFile(file,'test video');}};
 let service=await createWeatherService(options);
 for(const minutes of [15,60,1440]){
  const settings={...config,refreshMinutes:minutes};
  const channel={id:'weather',name:'Weather',number:14,type:'weather',weather:settings,playlist:[],epoch:0};
  validateLibrary({media:[],channels:[channel]});
  await service.ensure(settings,true);const before=builds;
  clock+=minutes*60000-1;await service.ensure(settings);assert.equal(builds,before);
  clock++;await service.ensure(settings);assert.equal(builds,before+1);
  assert.equal(service.status(settings).refreshMinutes,minutes);
  await service.close();service=await createWeatherService(options);
  await service.ensure(settings);assert.equal(builds,before+1,'fresh cached video survives restart');
  await service.ensure(settings,true);assert.equal(builds,before+2,'manual refresh overrides frequency');
 }
 const channel={id:'weather',name:'Weather',number:14,type:'weather',weather:{...config,refreshMinutes:30},playlist:[],epoch:0};
 assert.throws(()=>validateLibrary({media:[],channels:[channel]}),/15 minutes/);
 await service.close();
});
