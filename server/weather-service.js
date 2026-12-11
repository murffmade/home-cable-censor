import path from 'node:path';
import {mkdir,readFile,writeFile,rename,rm,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {renderWeather,weatherSeconds} from './weather-renderer.js';
const refreshMinutes=config=>[15,60,1440].includes(config.refreshMinutes)?config.refreshMinutes:15;
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const fahrenheit=value=>finite(value)?value*9/5+32:null;
function dateLabel(value,zone){return value?new Date(value).toLocaleString('en-US',{timeZone:zone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'Time unavailable';}
async function getJSON(url){
  const target=new URL(url);if(target.protocol!=='https:'||!['api.weather.gov','api.zippopotam.us'].includes(target.hostname))throw Error('Unexpected weather data address.');
  const response=await fetch(target,{headers:{'User-Agent':'HomeCable/0.1 (personal local weather display)','Accept':'application/geo+json, application/json'},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error(`Weather service returned HTTP ${response.status}.`);return response.json();
}
export async function resolveWeatherZip(zip,fetchJSON=getJSON){
  if(!/^\d{5}$/.test(zip))throw Error('Enter a five-digit US ZIP code.');
  const data=await fetchJSON('https://api.zippopotam.us/us/'+zip),place=data.places?.[0];
  if(!place)throw Error('Could not find that ZIP code.');
  return {zip,location:`${place['place name']}, ${place['state abbreviation']}`,latitude:Number(place.latitude),longitude:Number(place.longitude)};
}
export async function fetchWeather(config,fetchJSON=getJSON){
  const point=await fetchJSON(`https://api.weather.gov/points/${config.latitude.toFixed(4)},${config.longitude.toFixed(4)}`),properties=point.properties;
  if(!properties?.forecast)throw Error('No NWS forecast is available for this location.');
  const zone=properties.timeZone||'America/Chicago',now=Date.now();
  const results=await Promise.allSettled([fetchJSON(properties.forecast),fetchJSON(properties.forecastHourly),fetchJSON(properties.observationStations),fetchJSON(`https://api.weather.gov/alerts/active?point=${config.latitude},${config.longitude}`)]);
  const value=index=>results[index].status==='fulfilled'?results[index].value:null;
  const forecast=value(0);if(!forecast?.properties?.periods?.length)throw Error('The local forecast is temporarily unavailable.');
  let observation=null,station='';
  for(const feature of (value(2)?.features||[]).slice(0,3)){
    const id=feature.properties?.stationIdentifier;if(!/^[a-z0-9]{3,10}$/i.test(id||''))continue;
    try{const observed=await fetchJSON(`https://api.weather.gov/stations/${id}/observations/latest`);if(observed.properties&&finite(observed.properties.temperature?.value)){observation=observed.properties;station=id;break;}}catch{}
  }
  const periods=forecast.properties.periods.filter(p=>Date.parse(p.endTime)>now).slice(0,14).map(p=>({name:p.name,temperature:p.temperature??'--',temperatureUnit:p.temperatureUnit||'F',shortForecast:p.shortForecast||'Unavailable',detailedForecast:p.detailedForecast||'No detailed forecast available.',windSpeed:p.windSpeed||'--',windDirection:p.windDirection||'--',rainChance:p.probabilityOfPrecipitation?.value??null}));
  const hourly=(value(1)?.properties?.periods||[]).filter(p=>Date.parse(p.endTime)>now).slice(0,6).map(p=>({time:new Date(p.startTime).toLocaleTimeString('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit'}),temperature:p.temperature??'--',temperatureUnit:p.temperatureUnit||'F',shortForecast:p.shortForecast||'Unavailable',rainChance:p.probabilityOfPrecipitation?.value??null}));
  const current=observation?{temperature:fahrenheit(observation.temperature.value),feelsLike:fahrenheit(observation.heatIndex?.value??observation.windChill?.value??observation.temperature.value),humidity:observation.relativeHumidity?.value??null,description:(observation.textDescription||'Conditions unavailable').slice(0,48),windMph:finite(observation.windSpeed?.value)?observation.windSpeed.value*(observation.windSpeed.unitCode?.includes('km_h')?0.621371:2.23694):null,windDirection:finite(observation.windDirection?.value)?['N','NE','E','SE','S','SW','W','NW'][Math.round(observation.windDirection.value/45)%8]:null,station,observedLabel:dateLabel(observation.timestamp,zone),stale:now-Date.parse(observation.timestamp)>2*60*60*1000}:null;
  const alertData=value(3),alerts=alertData?alertData.features.filter(f=>!f.properties.expires||Date.parse(f.properties.expires)>now).slice(0,5).map(f=>({event:f.properties.event,headline:f.properties.headline})):null;
  return {...config,timeZone:zone,updatedAt:new Date(now).toISOString(),updatedLabel:dateLabel(now,zone),forecastUpdated:forecast.properties.updated,current,periods,hourly,alerts,error:null};
}
export async function createWeatherService({dataDir,root,getChannels,fetchJSON=getJSON,render=renderWeather,now=Date.now}){
  const directory=path.join(dataDir,'weather');await mkdir(directory,{recursive:true});
  const records=new Map(),jobs=new Map(),controller=new AbortController();let closed=false;
  for(const file of await readdir(directory))if(/^\d{5}\.json$/.test(file))try{const record=JSON.parse(await readFile(path.join(directory,file),'utf8'));records.set(file.slice(0,5),record);}catch{}
  async function build(config){
    const previous=records.get(config.zip);let data;
    try{data=await fetchWeather(config,fetchJSON);}catch(error){data={...config,timeZone:'America/Chicago',periods:[],hourly:[],alerts:null,...previous?.data,error:error.message};}
    data.musicEnabled=!!config.musicEnabled;data.musicVolume=config.musicVolume??20;
    if(closed)return;
    const version=config.zip+'-'+randomUUID(),work=path.join(directory,'work-'+version),output=path.join(directory,version+'.mp4');
    try{
      await render(data,output,work,path.join(root,'roku/fonts/Lato-Regular.ttf'),controller.signal);
      const record={version,data,checkedAt:now()};await writeFile(path.join(directory,config.zip+'.json.tmp'),JSON.stringify(record));await rename(path.join(directory,config.zip+'.json.tmp'),path.join(directory,config.zip+'.json'));records.set(config.zip,record);
      // Keep old clips long enough for current viewers and their range requests.
      const {stat}=await import('node:fs/promises');for(const file of await readdir(directory))if(new RegExp('^'+config.zip+'-[a-f0-9-]{36}\\.mp4$').test(file)&&file!==version+'.mp4'){const target=path.join(directory,file);if(Date.now()-(await stat(target)).mtimeMs>3600000)await rm(target,{force:true});}
      return record;
    }finally{await rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
  }
  function ensure(config,force=false){
    if(jobs.has(config.zip))return jobs.get(config.zip).then(record=>record&&record.data.musicEnabled===!!config.musicEnabled&&(record.data.musicVolume??20)===(config.musicVolume??20)?record:ensure(config));
    const record=records.get(config.zip);if(!force&&record&&now()-record.checkedAt<refreshMinutes(config)*60000&&record.data.musicEnabled===!!config.musicEnabled&&(record.data.musicVolume??20)===(config.musicVolume??20))return Promise.resolve(record);
    const job=build(config).finally(()=>jobs.delete(config.zip));jobs.set(config.zip,job);return job;
  }
  const timer=setInterval(()=>{for(const c of getChannels())if(c.type==='weather')void ensure(c.weather).catch(()=>{});},60000);timer.unref();
  for(const c of getChannels())if(c.type==='weather')void ensure(c.weather).catch(()=>{});
  return {resolve:zip=>resolveWeatherZip(zip,fetchJSON),ensure,directory,
    async plan(channel,input){const record=await ensure(channel.weather);if(!record)throw Error('Weather channel is stopping.');return {itemId:'weather:'+channel.id,requestKey:input.requestKey||'',url:`/api/weather/video/${record.version}.mp4`,format:'mp4',position:input.offset%weatherSeconds,timestampBase:0,mode:'direct',subtitleTracks:[]};},
    status(config){const r=records.get(config.zip);return {ready:!!r,preparing:jobs.has(config.zip),updatedAt:r?.data.updatedAt||null,nextUpdateAt:r?new Date(r.checkedAt+refreshMinutes(config)*60000).toISOString():null,refreshMinutes:refreshMinutes(config),error:r?.data.error||null,location:config.location,zip:config.zip};},
    async close(){closed=true;controller.abort();clearInterval(timer);await Promise.allSettled([...jobs.values()]);}
  };
}
