export const weatherDuration=120;
export function weatherSlots(channel,at,count=8){
  const start=Math.floor(at/weatherDuration)*weatherDuration;
  return Array.from({length:count},(_,i)=>({id:'weather:'+channel.id,title:`Local Weather · ${channel.weather.location}`,kind:'program',duration:weatherDuration,url:'/media/weather-channel.mp4',format:'mp4',description:`Current conditions and forecasts for ${channel.weather.zip}. Source: National Weather Service.`,genres:['Weather'],start:start+i*weatherDuration,end:start+(i+1)*weatherDuration,offset:i?0:at-start}));
}
