import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
export async function saveChannelLogo(dataDir,input){
  const match=typeof input==='string'&&/^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/=]+)$/i.exec(input);
  if(!match)throw Error('Choose a PNG, JPEG, WebP, or GIF logo.');
  const bytes=Buffer.from(match[2],'base64');if(!bytes.length||bytes.length>20*1024*1024)throw Error('Choose a logo smaller than 20 MB.');
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=bytes[0]===255&&bytes[1]===216,webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  const gif=['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));
  if(!png&&!jpeg&&!webp&&!gif)throw Error('This file is not a supported logo image.');
  const output=await new Promise((resolve,reject)=>{
    const child=spawn(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-threads','1','-filter_threads','1','-protocol_whitelist','pipe','-i','pipe:0','-frames:v','1','-vf',"scale=w='min(640,iw)':h='min(360,ih)':force_original_aspect_ratio=decrease",'-f','image2pipe','-c:v','png','pipe:1'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    const chunks=[];let size=0;const timer=setTimeout(()=>{child.kill();reject(Error('Logo conversion timed out. Try a smaller image.'));},15000);
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>4*1024*1024){child.kill();reject(Error('Logo image is too large.'));}else chunks.push(chunk);});
    child.stderr.resume();child.stdin.on('error',()=>{});
    child.on('error',()=>{clearTimeout(timer);reject(Error('FFmpeg is needed to prepare channel logos.'));});
    child.on('close',code=>{clearTimeout(timer);if(code!==0||!size)reject(Error('Could not read this logo. Try a different PNG, JPEG, or WebP image.'));else resolve(Buffer.concat(chunks));});child.stdin.end(bytes);
  });
  const directory=path.join(dataDir,'channel-logos');await mkdir(directory,{recursive:true});
  const id=randomUUID();await writeFile(path.join(directory,id+'.png'),output);
  if(gif){
    const scale="fps=12,scale=w='min(320,iw)':h='min(180,ih)':force_original_aspect_ratio=decrease";
    for(const extension of ['gif','webp']){
      const args=['-v','error','-threads','1','-filter_threads','1','-filter_complex_threads','1','-protocol_whitelist','pipe','-ignore_loop','1','-i','pipe:0','-t','30'];
      if(extension==='gif')args.push('-filter_complex',scale+',split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse=alpha_threshold=128','-loop','0','-f','gif','pipe:1');
      else args.push('-vf',scale,'-c:v','libwebp_anim','-quality','80','-loop','0','-f','webp','pipe:1');
      const animation=await new Promise((resolve,reject)=>{
        const child=spawn(process.env.FFMPEG_PATH||'ffmpeg',args,{windowsHide:true,stdio:['pipe','pipe','pipe']});const chunks=[];let size=0;
        const timer=setTimeout(()=>{child.kill();reject(Error('GIF preparation timed out. Try a smaller animation.'));},20000);
        child.stdout.on('data',chunk=>{size+=chunk.length;if(size>8*1024*1024){child.kill();reject(Error('GIF animation is too large. Try a shorter or simpler logo.'));}else chunks.push(chunk);});
        child.stderr.resume();child.stdin.on('error',()=>{});child.on('error',()=>{clearTimeout(timer);reject(Error('FFmpeg is needed to prepare animated logos.'));});
        child.on('close',code=>{clearTimeout(timer);if(code!==0||!size)reject(Error('Could not prepare this GIF logo. Try another GIF.'));else resolve(Buffer.concat(chunks));});child.stdin.end(bytes);
      });
      await writeFile(path.join(directory,id+'.'+extension),animation);
    }
  }
  return {url:`/api/channel-logos/${id}.${gif?'gif':'png'}`};
}
