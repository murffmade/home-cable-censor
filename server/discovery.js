import dgram from 'node:dgram';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {isIP} from 'node:net';

export const discoveryPort=8788;
export async function serverIdentity(dataDir){
  await mkdir(dataDir,{recursive:true});
  const file=path.join(dataDir,'server-identity.json');
  try{const saved=JSON.parse(await readFile(file,'utf8'));if(/^[a-f0-9-]{36}$/.test(saved.serverId))return saved.serverId;}catch(error){if(error.code!=='ENOENT')throw error;}
  const id=randomUUID();await writeFile(file,JSON.stringify({serverId:id}));return id;
}
export function localDiscoveryAddress(address){
  if(isIP(address)!==4)return false;const[a,b]=address.split('.').map(Number);
  return a===127||a===10||a===192&&b===168||a===172&&b>=16&&b<=31;
}
export function discoveryReply(message,address,identity){
  if(message.length>512||!localDiscoveryAddress(address))return null;
  let request;try{request=JSON.parse(message.toString('utf8'));}catch{return null;}
  if(request.service!=='home-cable-discover'||request.protocol!==1||typeof request.nonce!=='string'||! /^[a-zA-Z0-9-]{1,100}$/.test(request.nonce))return null;
  return{service:'home-cable',protocol:1,serverId:identity.serverId,name:identity.name,port:identity.port,nonce:request.nonce};
}
export async function startDiscovery(identity,{port=discoveryPort,host='0.0.0.0',onError=()=>{}}={}){
  const socket=dgram.createSocket('udp4'),seen=new Map();let closed=false;
  socket.on('message',(message,peer)=>{
    const now=Date.now(),last=seen.get(peer.address)||0;if(now-last<200)return;
    const reply=discoveryReply(message,peer.address,identity);if(!reply)return;
    if(seen.size>200)seen.clear();seen.set(peer.address,now);
    socket.send(Buffer.from(JSON.stringify(reply)),peer.port,peer.address,()=>{});
  });
  await new Promise((resolve,reject)=>{socket.once('error',reject);socket.bind(port,host,()=>{socket.removeListener('error',reject);resolve();});}).catch(error=>{socket.close();throw error;});
  socket.on('error',onError);socket.unref();
  return{port:socket.address().port,close(){if(closed)return;closed=true;socket.close();}};
}
export function discoveryIdentity(serverId,port){return{service:'home-cable',protocol:1,serverId,name:os.hostname(),port};}
