import path from 'node:path';
import {writeFile,mkdir,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {promoDuration,promoDisplayTitle} from '../public/auto-promos.js';

function execute(program,args,signal){return new Promise((resolve,reject)=>{
  const child=spawn(program,args,{windowsHide:true,signal,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',c=>{stdout+=c;if(stdout.length>100000)stdout=stdout.slice(-100000);});child.stderr.on('data',c=>{stderr+=c;if(stderr.length>8000)stderr=stderr.slice(-8000);});
  child.on('error',reject);child.on('close',code=>code===0?resolve(stdout):reject(Error(`Promo rendering failed: ${stderr.slice(-1200)}`)));
});}
export async function renderPromo({channel,target,input,voice,logo,output,work,root,signal}){
  await mkdir(work,{recursive:true});
  const ff=args=>execute(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','2','-filter_complex_threads','1',...args],signal);
  const title=target?promoDisplayTitle(target):channel.name;
  const wrapped=title.match(/.{1,38}(?:\s|$)|.{1,38}/g)?.map(s=>s.trim()).slice(0,3).join('\n')||title;
  const text=path.join(work,'title.txt');await writeFile(text,wrapped);
  const font=path.join(root,'roku/fonts/Lato-Bold.ttf');
  const escape=value=>value.replaceAll('\\','/').replaceAll(':','\\:').replaceAll("'","\\'");
  const bright=channel.autoPromos?.tone==='playful',background=bright?'0x004e58':'0x080b18',accent=bright?'0xffdf79':'0xff3410';
  const args=[];let filter,videoIndex=0,audioIndex;
  if(target&&input){
    const total=target.duration,start=Math.max(0,Math.min(total-5,total*.16));
    args.push('-ss',String(start),'-i',input.input,'-ss',String(Math.max(0,Math.min(total-5,total*.36))),'-i',input.input);videoIndex=1;
    const normalize='scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,trim=duration=3.5,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=4,trim=duration=3.5';
    filter=`[0:v]${normalize}[one];[1:v]${normalize}[two];[one][two]concat=n=2:v=1:a=0,tpad=stop_mode=clone:stop_duration=12,trim=duration=12[clip];`;
  }else{
    args.push('-f','lavfi','-i',`color=c=${background}:s=1280x720:r=30:d=${promoDuration}`);
    filter='[0:v]null[clip];';
  }
  if(logo){args.push('-loop','1','-i',logo);videoIndex++;filter+=`[${videoIndex}:v]scale=500:-1[logo];[clip][logo]overlay=x=(W-w)/2:y=120:enable='gte(t,${target?7:0})'[branded];`;}else filter+='[clip]null[branded];';
  const hasVoice=!!voice;
  if(voice){args.push('-i',voice);audioIndex=videoIndex+1;}
  const music=path.join(root,'assets/audio',bright?'cartoon-lagoon-bed.wav':'anime-sensei-bed.wav');let musicIndex;
  try{if((await stat(music)).isFile()){musicIndex=hasVoice?audioIndex+1:videoIndex+1;args.push('-i',music);}}catch{}
  filter+=`[branded]drawbox=x=0:y=540:w=iw:h=180:color=${background}@0.94:t=fill,drawbox=x=40:y=566:w=5:h=118:color=${accent}:t=fill,drawtext=fontfile='${escape(font)}':text='${target?'UP NEXT':'STAY TUNED'}':fontcolor=${accent}:fontsize=21:x=65:y=556,drawtext=fontfile='${escape(font)}':textfile='${escape(text)}':fontsize=30:fontcolor=0xffffee:line_spacing=4:x=65:y=590,fade=t=in:st=0:d=0.2,fade=t=out:st=11.6:d=0.4[v];`;
  if(hasVoice){
    const seconds=Number((await execute(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',voice],signal)).trim());
    if(!Number.isFinite(seconds))throw Error('Narration could not be read.');
    const tempo=Math.max(1,seconds/10.7);
    filter+=`[${audioIndex}:a]atempo=${tempo},adelay=400|400,apad,atrim=duration=12[spoken];`;
    if(musicIndex!==undefined)filter+=`[${musicIndex}:a]volume=0.25,atrim=duration=12[bed];[spoken][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.9,afade=t=out:st=11.6:d=0.4[a]`;
    else filter+='[spoken]alimiter=limit=0.9,afade=t=out:st=11.6:d=0.4[a]';
  }else if(musicIndex!==undefined){filter+=`[${musicIndex}:a]volume=0.4,atrim=duration=12,afade=t=out:st=11.6:d=0.4[a]`;
  }else filter=filter.slice(0,-1);
  const base=['-filter_complex',filter,'-map','[v]'];
  if(hasVoice||musicIndex!==undefined)base.push('-map','[a]');else base.push('-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-map',String(videoIndex+1)+':a');
  // Input options must precede output mapping options.
  if(!hasVoice&&musicIndex===undefined){args.push('-f','lavfi','-i','anullsrc=r=48000:cl=stereo');base.splice(base.indexOf('-f'),4);}
  await ff([...args,...base,'-c:v','libx264','-preset','fast','-profile:v','main','-crf','21','-pix_fmt','yuv420p','-r','30','-c:a','aac','-ac','2','-ar','48000','-b:a','160k','-t',String(promoDuration),'-movflags','+faststart',output]);
}
