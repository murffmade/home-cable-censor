import https from 'node:https';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {X509Certificate} from 'node:crypto';
import {startHomeDns,privateAddress} from './home-dns.js';
const execute=promisify(execFile);
export async function startLocalAccess({dataDir,handler}){
 let config;try{config=JSON.parse(await readFile(path.join(dataDir,'local-access.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}
 if(!config.enabled)return null;
 if(!/^\d+\.\d+\.\d+\.\d+$/.test(config.address)||!privateAddress(config.address)||config.hostname!=='home-cable.invalid')throw Error('Invalid direct home access settings.');
 const certFile=path.join(dataDir,'local-tls/home-cable.crt'),keyFile=path.join(dataDir,'local-tls/home-cable.key');
 const load=async()=>({cert:await readFile(certFile),key:await readFile(keyFile)});
 const credentials=await load();const server=https.createServer(credentials,(req,res)=>{
  if(!privateAddress(req.socket.remoteAddress||'')){res.writeHead(403);res.end();return;}
  req.homeCableLocal=true;void handler(req,res);
 });
 server.requestTimeout=30000;server.headersTimeout=15000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(config.httpsPort||443,config.address,resolve);});
 let dns;try{dns=await startHomeDns({address:config.address,port:config.dnsPort||53,hostname:config.hostname,upstream:config.upstreamDns||'192.0.2.1'});}catch(e){server.close();throw e;}
 let renewing=false;
 const timer=setInterval(async()=>{if(renewing)return;renewing=true;try{const cert=new X509Certificate(await readFile(certFile));if(Date.parse(cert.validTo)-Date.now()<30*86400000){await execute(config.tailscalePath||'C:/Program Files/Tailscale/tailscale.exe',['cert','--cert-file='+certFile,'--key-file='+keyFile,'--min-validity=720h',config.hostname],{windowsHide:true,timeout:45000});server.setSecureContext(await load());console.log('Direct home HTTPS certificate renewed.');}}catch(e){console.error('Direct home HTTPS renewal:',e.message);}finally{renewing=false;}},12*3600000);timer.unref();
 console.log('Direct home HTTPS ready on '+config.address+':'+(config.httpsPort||443)+'; home DNS on port '+dns.port);
 return {address:config.address,async close(){clearInterval(timer);server.closeAllConnections();await Promise.all([dns.close(),new Promise(r=>server.close(r))]);}};
}
