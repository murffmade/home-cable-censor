// IPC closes even when Windows forcibly ends the main server. Stop FFmpeg then,
// so closing/restarting Home Cable cannot leave a converter running indefinitely.
import { spawn } from 'node:child_process';
let encoder, stopping = false;
function stop() { stopping=true;if(encoder)encoder.kill();else process.exit(0); }
process.on('disconnect',stop);
process.on('message',message=>{
  if(message.type==='stop')return stop();
  if(message.type!=='start'||encoder)return;
  encoder=spawn(message.command,message.args,{stdio:['ignore','ignore','pipe'],windowsHide:true});
  encoder.stderr.pipe(process.stderr);
  encoder.on('error',error=>{process.stderr.write(error.code==='ENOENT'?'FFMPEG_NOT_FOUND':error.message);process.exit(1);});
  encoder.on('exit',code=>process.exit(stopping?0:code||0));
});
