import dgram from 'node:dgram';
import net from 'node:net';
export function privateAddress(address){const ip=address.replace(/^::ffff:/,'');if(ip==='::1')return true;const parts=ip.split('.').map(Number);return parts.length===4&&parts.every(n=>Number.isInteger(n)&&n>=0&&n<=255)&&(parts[0]===127||parts[0]===10||parts[0]===192&&parts[1]===168||parts[0]===172&&parts[1]>=16&&parts[1]<=31);}
export function localDnsAnswer(message,hostname,address){
 if(message.length<12||message.readUInt16BE(4)!==1||message.readUInt16BE(2)&0x8000)return null;
 let offset=12;const labels=[];
 while(offset<message.length){const length=message[offset++];if(!length)break;if(length>63||offset+length>message.length)return null;labels.push(message.toString('ascii',offset,offset+length));offset+=length;}
 if(offset+4>message.length||labels.join('.').toLowerCase()!==hostname.toLowerCase())return null;
 const type=message.readUInt16BE(offset),klass=message.readUInt16BE(offset+2);if(klass!==1||![1,28].includes(type))return null;
 const question=message.subarray(12,offset+4),header=Buffer.alloc(12);message.copy(header,0,0,2);header.writeUInt16BE(0x8080|(message.readUInt16BE(2)&0x0100),2);header.writeUInt16BE(1,4);header.writeUInt16BE(type===1?1:0,6);
 if(type===28)return Buffer.concat([header,question]);
 const answer=Buffer.alloc(16);answer.writeUInt16BE(0xc00c,0);answer.writeUInt16BE(1,2);answer.writeUInt16BE(1,4);answer.writeUInt32BE(60,6);answer.writeUInt16BE(4,10);address.split('.').forEach((part,i)=>answer[12+i]=Number(part));return Buffer.concat([header,question,answer]);
}
function failure(message){const reply=Buffer.from(message);if(reply.length>=12){reply.writeUInt16BE(0x8182,2);reply.writeUInt16BE(0,6);reply.writeUInt16BE(0,8);reply.writeUInt16BE(0,10);}return reply;}
export async function startHomeDns({address,port=53,hostname,upstream='192.0.2.1',upstreamPort=53,timeout=3000}){
 const udp=dgram.createSocket('udp4');let active=0,closed=false,lastLocalLog=0;
 async function answer(message,tcp=false){
  const local=localDnsAnswer(message,hostname,address);if(local){if(Date.now()-lastLocalLog>60000){lastLocalLog=Date.now();console.log('Home DNS: resolved Home Cable to '+address+' over '+(tcp?'TCP':'UDP'));}return local;}if(active>=128)return failure(message);active++;
  try{for(const server of Array.isArray(upstream)?upstream:[upstream]){const response=await new Promise(resolve=>{
   let finished=false;const socket=tcp?net.createConnection({host:server,port:upstreamPort}):dgram.createSocket('udp4');
   const done=data=>{if(finished)return;finished=true;clearTimeout(timer);if(tcp)socket.destroy();else socket.close();resolve(data);};
   const timer=setTimeout(()=>done(failure(message)),timeout);socket.on('error',()=>done(failure(message)));
   if(tcp){let buffer=Buffer.alloc(0);socket.on('connect',()=>{const prefix=Buffer.alloc(2);prefix.writeUInt16BE(message.length);socket.write(Buffer.concat([prefix,message]));});socket.on('data',data=>{buffer=Buffer.concat([buffer,data]);if(buffer.length>=2&&buffer.length>=buffer.readUInt16BE(0)+2)done(buffer.subarray(2,buffer.readUInt16BE(0)+2));});socket.on('end',()=>done(failure(message)));}
   else{socket.on('message',data=>{if(data.length>=2&&data.readUInt16BE(0)===message.readUInt16BE(0))done(data);});socket.connect(upstreamPort,server,()=>socket.send(message));}
  });if(response.length>=12&&(response.readUInt16BE(2)&15)!==2)return response;}return failure(message);}finally{active--;}
 }
 udp.on('message',(message,peer)=>{if(!privateAddress(peer.address)||message.length<12)return;void answer(message).then(data=>{if(!closed)udp.send(data,peer.port,peer.address,error=>{if(error)console.error('Home DNS reply failed:',error.code||error.message);});}).catch(()=>{});});
 udp.on('error',()=>{});
 const sockets=new Set();const tcp=net.createServer(socket=>{if(!privateAddress(socket.remoteAddress||'')){socket.destroy();return;}sockets.add(socket);socket.setTimeout(5000,()=>socket.destroy());socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});let buffer=Buffer.alloc(0);socket.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=2){const size=buffer.readUInt16BE(0);if(size<12){socket.destroy();return;}if(buffer.length<size+2)return;const message=buffer.subarray(2,size+2);buffer=buffer.subarray(size+2);void answer(message,true).then(data=>{if(socket.destroyed)return;const length=Buffer.alloc(2);length.writeUInt16BE(data.length);socket.write(Buffer.concat([length,data]));});}});});
 await new Promise((resolve,reject)=>{udp.once('error',reject);udp.bind(port,address,resolve);});
 const actualPort=udp.address().port;
 try{await new Promise((resolve,reject)=>{tcp.once('error',reject);tcp.listen(actualPort,address,resolve);});}catch(e){udp.close();throw e;}
 return {port:actualPort,async close(){closed=true;for(const socket of sockets)socket.destroy();await Promise.all([new Promise(r=>udp.close(r)),new Promise(r=>tcp.close(r))]);}};
}
