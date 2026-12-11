import path from 'node:path';
import {mkdir,writeFile,copyFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {writeWeatherMusic} from './weather-music.js';
export const weatherSeconds=120;
const clean=text=>String(text??'').replace(/[\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim();
export function wrapWeather(text,width=74,max=8){
  const words=clean(text).split(' '),lines=[];let line='';
  for(const word of words){if(line&&line.length+word.length+1>width){lines.push(line);line='';}line+=(line?' ':'')+word;}
  if(line)lines.push(line);if(lines.length>max){lines.length=max;lines[max-1]=lines[max-1].slice(0,width-3)+'...';}return lines;
}
const number=value=>Number.isFinite(value)?Math.round(value):'--';
export function weatherSlides(data){
  const current=data.current,period=data.periods?.[0],alerts=data.alerts;
  const now=current?[
    `${number(current.temperature)}°F   ${current.description||'Conditions unavailable'}`,
    `Feels like ${number(current.feelsLike)}°F     Humidity ${number(current.humidity)}%`,
    `Wind ${current.windDirection||'--'} ${number(current.windMph)} mph`,
    `Observation: ${current.observedLabel||'Time unavailable'}`,
    current.stale?'OBSERVATION IS OLD - CONDITIONS MAY HAVE CHANGED':'',
    current.station?`Reporting station: ${current.station}`:''
  ]:['Current observations are unavailable.','Forecast information may still be available.'];
  return [
    {title:'CURRENT CONDITIONS',lines:now},
    {title:period?.name?.toUpperCase()||'LOCAL FORECAST',lines:period?[`${period.temperature}°${period.temperatureUnit}   ${period.shortForecast}`,`Wind ${period.windDirection} ${period.windSpeed}`,`Chance of precipitation: ${number(period.rainChance)}%`,'',...wrapWeather(period.detailedForecast,72,4)]:['Forecast is temporarily unavailable.','We will try again automatically.']},
    {title:'EXTENDED OUTLOOK',lines:(data.periods||[]).slice(0,6).map(p=>`${p.name.padEnd(17)} ${p.temperature}°${p.temperatureUnit}   ${clean(p.shortForecast).slice(0,44)}`)},
    {title:'THE NEXT SIX HOURS',lines:(data.hourly||[]).slice(0,6).map(p=>`${p.time.padEnd(10)} ${p.temperature}°${p.temperatureUnit}   ${clean(p.shortForecast).slice(0,34)}   Rain ${number(p.rainChance)}%`)},
    {title:'LOCAL FORECAST DETAILS',lines:wrapWeather((data.periods||[]).slice(0,2).map(p=>p.name+': '+p.detailedForecast).join('  '),76,8)},
    {title:alerts?.length?'WEATHER ALERTS':'LOCAL WEATHER INFORMATION',lines:alerts===null?['Alert information is unavailable.','Check weather.gov for current official information.']:alerts?.length?wrapWeather(alerts.slice(0,3).map(a=>a.event+': '+a.headline).join('  '),74,8):['No active NWS alerts were returned for this location.',`Checked: ${data.updatedLabel||'Unavailable'}`,'','Forecasts and observations update every 15 minutes.','Weather data provided by the National Weather Service.','Visit weather.gov for official local information.']}
  ].map(slide=>({...slide,lines:slide.lines.length?slide.lines:['Information is temporarily unavailable.']}));
}
export async function renderWeather(data,output,work,fontFile,signal){
  await mkdir(work,{recursive:true});await copyFile(fontFile,path.join(work,'font.ttf'));
  const music=!!data.musicEnabled&&Number(data.musicVolume??20)>0;
  if(music)await writeWeatherMusic(path.join(work,'music.wav'));
  const filters=['drawbox=x=0:y=0:w=1280:h=145:color=0x123d75:t=fill','drawbox=x=42:y=141:w=1196:h=4:color=0xefce73:t=fill','drawbox=x=0:y=645:w=1280:h=75:color=0x123d75:t=fill'];let serial=0;
  async function text(value,x,y,size,color='white',enable=''){
    const file=`text-${serial++}.txt`;await writeFile(path.join(work,file),clean(value));filters.push(`drawtext=fontfile=font.ttf:textfile=${file}:expansion=none:fontcolor=${color}:fontsize=${size}:x=${x}:y=${y}${enable?`:enable='${enable}'`:''}`);
  }
  await text('HOME CABLE / LOCAL WEATHER',48,23,25,'0xefce73');await text(data.location+'  /  '+data.zip,48,66,42);
  await text('UPDATED '+(data.updatedLabel||'WEATHER UNAVAILABLE'),48,119,16,'0xc5d9ef');
  await text('Source: National Weather Service   /   weather.gov',48,663,20);
  await text(data.error?'UPDATE UNAVAILABLE - CHECK LAST UPDATE TIME':data.location+' forecasts / Refreshes every 15 minutes',48,693,16,'0xefce73');
  const slides=weatherSlides(data);
  for(let i=0;i<slides.length;i++){
    const enable=`gte(t,${i*20})*lt(t,${(i+1)*20})`;
    await text(slides[i].title,48,173,32,'0xefce73',enable);await text(`${i+1} / ${slides.length}`,1150,178,20,'0xc5d9ef',enable);
    for(let row=0;row<slides[i].lines.length;row++)await text(slides[i].lines[row],52,235+row*48,row===0&&i===0?42:27,'white',enable);
  }
  await new Promise((resolve,reject)=>{
    const audio=music?['-i','music.wav','-af',`volume=${Number(data.musicVolume??20)/100}`]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo'];
    const child=spawn(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-f','lavfi','-i','color=c=0x092653:s=1280x720:r=10',...audio,'-t',String(weatherSeconds),'-threads','4','-filter_threads','2','-vf',filters.join(','),'-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-profile:v','main','-level:v','4.1','-g','20','-c:a','aac','-b:a','128k','-ar','48000','-ac','2','-movflags','+faststart',output],{cwd:work,windowsHide:true,signal,stdio:['ignore','ignore','pipe']});
    let error='';const timer=setTimeout(()=>{child.kill();reject(Error('Weather video generation timed out.'));},120000);child.stderr.on('data',c=>error=(error+c).slice(-1500));child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Could not create the weather channel: '+error));});
  });
}
