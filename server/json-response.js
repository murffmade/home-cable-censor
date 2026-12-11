import {gzipSync} from 'node:zlib';
const cached=new WeakMap();
function encoding(req){return /(?:^|,)\s*gzip(?:\s*;\s*q=(?!0(?:\.0*)?(?:\s|,|$))[0-9.]+)?\s*(?:,|$)/i.test(req?.headers?.['accept-encoding']||'');}
export function sendJson(res,status,data,{cache=false}={}){
 let record=cache&&data&&typeof data==='object'?cached.get(data):null;
 if(!record){const body=Buffer.from(JSON.stringify(data));record={body,gzip:null};if(cache&&data&&typeof data==='object')cached.set(data,record);}
 const compressed=record.body.length>2048&&encoding(res.req);
 if(compressed&&!record.gzip)record.gzip=gzipSync(record.body,{level:1});
 const body=compressed?record.gzip:record.body;
 res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Accept-Encoding','Content-Length':body.length,...(compressed?{'Content-Encoding':'gzip'}:{})});res.end(res.req?.method==='HEAD'?undefined:body);
}
