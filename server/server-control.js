import path from 'node:path';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,unlink} from 'node:fs/promises';

export function createServerControl({root,dataDir,getStatus,shutdown}) {
  const instance=randomUUID(),token=randomBytes(32).toString('hex'),started=Date.now();
  let runtimePath,stopping=false;
  return {
    async register(port) {
      runtimePath=path.join(dataDir,`server-runtime-${port}.json`);
      await mkdir(dataDir,{recursive:true});
      const temporary=runtimePath+`.${process.pid}.tmp`;
      await writeFile(temporary,JSON.stringify({application:'home-cable',root:path.resolve(root),port,pid:process.pid,instance,token}),{mode:0o600});
      await rename(temporary,runtimePath);
    },
    async remove() {
      if(!runtimePath)return;
      try {if(JSON.parse(await readFile(runtimePath,'utf8')).instance===instance)await unlink(runtimePath);}catch(e){if(e.code!=='ENOENT')console.error('Runtime cleanup:',e.message);}
    },
    handle(req,res,url) {
      const reply=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
      if(url.pathname==='/api/server/status'&&req.method==='GET'){
        reply(200,{application:'home-cable',instance,pid:process.pid,state:stopping?'stopping':'running',uptime:Math.floor((Date.now()-started)/1000),...getStatus()});return true;
      }
      if(url.pathname!=='/api/server/shutdown')return false;
      const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      const received=Buffer.from(String(req.headers['x-home-cable-token']||''));
      if(req.method!=='POST'){reply(405,{error:'Expected POST.'});return true;}
      if(!local||received.length!==token.length||!timingSafeEqual(received,Buffer.from(token))){reply(403,{error:'Local server control requires the tray app.'});return true;}
      reply(202,{stopping:true});
      if(!stopping){stopping=true;setImmediate(()=>{void shutdown();});}
      return true;
    }
  };
}
