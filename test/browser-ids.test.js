import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

test('browser IDs work over LAN HTTP without the secure-context randomUUID API',async()=>{
  const source=await readFile(new URL('../public/ids.js',import.meta.url),'utf8');
  const ids=runInNewContext(source.replace('export function','function')+'; Array.from({length:100},newId)',{
    crypto:{getRandomValues:array=>webcrypto.getRandomValues(array)}
  });
  assert.equal(new Set(ids).size,100);
  for(const id of ids)assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});
