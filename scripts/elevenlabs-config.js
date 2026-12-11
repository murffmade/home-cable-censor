import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';

// Keep the existing credential in its original local environment file. The
// project stores only its location and voice preferences, never the API key.
export function elevenLabsConfig(){
  let saved={};
  try{saved=JSON.parse(readFileSync(new URL('../data/elevenlabs-settings.json',import.meta.url),'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw Error('Could not read the local ElevenLabs settings.');}
  let key=process.env.ELEVENLABS_API_KEY||process.env.XI_API_KEY;
  if(!key&&saved.envFile){
    try{const env=parseEnv(readFileSync(saved.envFile,'utf8'));key=env.ELEVENLABS_API_KEY||env.XI_API_KEY;}
    catch{throw Error('The saved ElevenLabs credential file is unavailable. Reconnect its drive or set ELEVENLABS_API_KEY locally.');}
  }
  if(!key)throw Error('No ElevenLabs credential is configured. Set ELEVENLABS_API_KEY locally.');
  return{key,voiceId:process.env.ELEVENLABS_VOICE_ID||saved.voiceId||null,narrationDirectory:saved.narrationDirectory||null};
}
