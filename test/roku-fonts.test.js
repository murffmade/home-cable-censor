import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';

test('Roku labels resolve to bundled static TrueType fonts rather than empty font nodes',async()=>{
  const directory=path.resolve('roku'),components=await readdir(path.join(directory,'components'));
  const uris=new Set();
  for(const name of components.filter(n=>n.endsWith('.xml'))){
    const source=await readFile(path.join(directory,'components',name),'utf8');
    for(const [font] of source.matchAll(/<Font\b[^>]*>/g)){
      const uri=/\buri="([^"]+)"/.exec(font)?.[1];assert.ok(uri,`${name}: explicit Font needs a font source`);uris.add(uri);
    }
  }
  const guide=await readFile(path.join(directory,'components/Guide.brs'),'utf8');
  const labelHelper=/function guideLabel\([\s\S]+?end function/.exec(guide)[0];
  assert.match(labelHelper,/font\.uri\s*=\s*"pkg:\/fonts\//,'Programmatic labels need a font source too');
  for(const [,uri] of labelHelper.matchAll(/font\.uri\s*=\s*"([^"]+)"/g))uris.add(uri);
  assert.ok(uris.size>=2);
  for(const uri of uris){
    assert.ok(uri.startsWith('pkg:/fonts/'));
    const bytes=await readFile(path.join(directory,uri.slice(5)));
    assert.equal(bytes.readUInt32BE(0),0x00010000,`${uri}: valid TrueType header`);
    const tables=new Set();
    for(let index=0;index<bytes.readUInt16BE(4);index++){
      const entry=12+index*16;tables.add(bytes.toString('ascii',entry,entry+4));
      assert.ok(bytes.readUInt32BE(entry+8)+bytes.readUInt32BE(entry+12)<=bytes.length,`${uri}: font table fits in file`);
    }
    for(const table of ['cmap','glyf','head','name'])assert.ok(tables.has(table),`${uri}: ${table} exists`);
    assert.ok(!tables.has('fvar'),`${uri}: uses a static font for Roku compatibility`);
  }
  assert.match(await readFile(path.join(directory,'fonts/OFL.txt'),'utf8'),/SIL OPEN FONT LICENSE/);
});
