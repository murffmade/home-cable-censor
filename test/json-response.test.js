import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {sendJson} from '../server/json-response.js';
test('large catalogs compress, cache their serialization, and respect client encoding preferences',()=>{
 let serializations=0;const data={toJSON(){serializations++;return {title:'Synthetic catalog',items:Array.from({length:1000},(_,id)=>({id,description:'A repeated movie description for transfer testing.'}))};}};
 const respond=encoding=>{const result={req:{headers:{'accept-encoding':encoding}},writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};sendJson(result,200,data,{cache:true});return result;};
 const raw=respond('identity'),gzip=respond('gzip, deflate');assert.equal(serializations,1);assert.equal(gzip.headers['Content-Encoding'],'gzip');assert.deepEqual(gunzipSync(gzip.body),raw.body);assert.ok(gzip.body.length<raw.body.length/5);assert.equal(gzip.headers.Vary,'Accept-Encoding');assert.equal(respond('gzip;q=0').headers['Content-Encoding'],undefined);
});
