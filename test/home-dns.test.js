import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import net from 'node:net';
import {localDnsAnswer,privateAddress,startHomeDns} from '../server/home-dns.js';
function query(name,type=1){const header=Buffer.alloc(12);header.writeUInt16BE(4521,0);header.writeUInt16BE(0x0100,2);header.writeUInt16BE(1,4);const tail=Buffer.alloc(5);tail.writeUInt16BE(type,1);tail.writeUInt16BE(1,3);return Buffer.concat([header,...name.split('.').map(s=>Buffer.concat([Buffer.from([s.length]),Buffer.from(s)])),tail]);}
test('home DNS overrides only Home Cable, suppresses public IPv6, and rejects public clients',()=>{
 const message=query('home-cable.example.ts.net'),answer=localDnsAnswer(message,'home-cable.example.ts.net','192.168.50.67');assert.equal(answer.readUInt16BE(0),4521);assert.equal(answer.readUInt16BE(6),1);assert.deepEqual([...answer.subarray(-4)],[192,168,50,67]);
 assert.equal(localDnsAnswer(query('home-cable.example.ts.net',28),'home-cable.example.ts.net','192.168.50.67').readUInt16BE(6),0);
 assert.equal(localDnsAnswer(query('example.com'),'home-cable.example.ts.net','192.168.50.67'),null);assert.equal(localDnsAnswer(Buffer.alloc(5),'home-cable.example.ts.net','192.168.50.67'),null);
 assert.equal(privateAddress('192.168.50.25'),true);assert.equal(privateAddress('203.0.113.20'),false);assert.equal(privateAddress('172.32.0.1'),false);
});
test('other DNS questions forward over UDP and TCP while the home hostname stays local',async t=>{
 const upstream=dgram.createSocket('udp4');await new Promise(r=>upstream.bind(0,'127.0.0.1',r));const port=upstream.address().port;let forwarded=0;
 const answer=message=>{forwarded++;const reply=Buffer.from(message);reply.writeUInt16BE(0x8183,2);return reply;};
 upstream.on('message',(message,peer)=>upstream.send(answer(message),peer.port,peer.address));
 const upstreamTcp=net.createServer(socket=>socket.once('data',data=>{const body=answer(data.subarray(2)),prefix=Buffer.alloc(2);prefix.writeUInt16BE(body.length);socket.end(Buffer.concat([prefix,body]));}));await new Promise(r=>upstreamTcp.listen(port,'127.0.0.1',r));
 const dns=await startHomeDns({address:'127.0.0.1',port:0,hostname:'home-cable.example.ts.net',upstream:'127.0.0.1',upstreamPort:port});
 t.after(async()=>{await dns.close();upstream.close();await new Promise(r=>upstreamTcp.close(r));});
 const udpQuery=message=>new Promise((resolve,reject)=>{const socket=dgram.createSocket('udp4');socket.once('message',data=>{socket.close();resolve(data);});socket.once('error',reject);socket.send(message,dns.port,'127.0.0.1');});
 const local=await udpQuery(query('home-cable.example.ts.net'));assert.deepEqual([...local.subarray(-4)],[127,0,0,1]);assert.equal(forwarded,0);
 const remote=await udpQuery(query('example.com'));assert.equal(remote.readUInt16BE(2)&15,3);assert.equal(forwarded,1);
 const tcp=await new Promise((resolve,reject)=>{const socket=net.createConnection({host:'127.0.0.1',port:dns.port},()=>{const message=query('example.org'),prefix=Buffer.alloc(2);prefix.writeUInt16BE(message.length);socket.write(Buffer.concat([prefix,message]));});socket.once('data',data=>{socket.destroy();resolve(data.subarray(2));});socket.once('error',reject);});assert.equal(tcp.readUInt16BE(2)&15,3);assert.equal(forwarded,2);
});
