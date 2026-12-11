import {test} from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {serverIdentity,discoveryReply,startDiscovery,discoveryIdentity} from '../server/discovery.js';

const request=nonce=>Buffer.from(JSON.stringify({service:'home-cable-discover',protocol:1,nonce}));
test('the server identity survives restarts and does not depend on its IP address',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'home-cable-discovery-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const first=await serverIdentity(dir),second=await serverIdentity(dir);assert.equal(first,second);assert.match(first,/^[a-f0-9-]{36}$/);
 const identity=discoveryIdentity(first,8787);const a=discoveryReply(request('first'),'192.168.50.77',identity),b=discoveryReply(request('next'),'192.168.70.22',identity);assert.equal(a.serverId,b.serverId);assert.equal(b.nonce,'next');assert.equal(a.port,8787);assert.equal(Object.hasOwn(a,'token'),false);
});
test('discovery ignores malformed, oversized, public-network, and unrelated datagrams',()=>{
 const identity={serverId:'a'.repeat(36),port:8787,name:'PC'};
 for(const packet of [Buffer.from('garbage'),Buffer.alloc(1000),Buffer.from('{}'),Buffer.from('{"service":"other","protocol":1,"nonce":"x"}'),request('bad nonce')])assert.equal(discoveryReply(packet,'192.168.50.77',identity),null);
 assert.equal(discoveryReply(request('valid'),'8.8.8.8',identity),null);
});
test('UDP discovery returns a nonce-bound response from a real listening socket and closes cleanly',async t=>{
 const identity={serverId:'a'.repeat(36),port:8787,name:'Windows PC'},server=await startDiscovery(identity,{port:0,host:'127.0.0.1'}),client=dgram.createSocket('udp4');
 t.after(()=>{client.close();server.close();});
 const reply=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Discovery timed out')),3000);client.once('message',(data,peer)=>{clearTimeout(timer);resolve({data:JSON.parse(data),peer});});});
 client.send(request('test-nonce'),server.port,'127.0.0.1');const result=await reply;assert.equal(result.data.serverId,identity.serverId);assert.equal(result.data.nonce,'test-nonce');assert.equal(result.peer.address,'127.0.0.1');assert.equal(result.data.port,8787);
});
