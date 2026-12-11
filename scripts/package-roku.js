// ZIP's stored method keeps packaging dependency-free, including on Windows.
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const entries = [];
async function walk(dir, prefix = '') {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) await walk(path.join(dir, e.name), prefix + e.name + '/');
    else entries.push({ name: prefix + e.name, data: await readFile(path.join(dir, e.name)) });
  }
}
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) { crc ^= byte; for (let i=0;i<8;i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
await walk(path.join(root, 'roku'));
const local = [], central = [];
let offset = 0;
for (const entry of entries) {
  const name = Buffer.from(entry.name), crc = crc32(entry.data), size = entry.data.length;
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50,0); header.writeUInt16LE(20,4);
  header.writeUInt16LE(0x21,12); // DOS date: 1980-01-01
  header.writeUInt32LE(crc,14); header.writeUInt32LE(size,18); header.writeUInt32LE(size,22); header.writeUInt16LE(name.length,26);
  local.push(header,name,entry.data);
  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50,0); directory.writeUInt16LE(20,4); directory.writeUInt16LE(20,6);
  directory.writeUInt16LE(0x21,14); directory.writeUInt32LE(crc,16); directory.writeUInt32LE(size,20); directory.writeUInt32LE(size,24);
  directory.writeUInt16LE(name.length,28); directory.writeUInt32LE(offset,42);
  central.push(directory,name); offset += header.length + name.length + size;
}
const directory = Buffer.concat(central), end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(entries.length,8); end.writeUInt16LE(entries.length,10); end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
await mkdir(path.join(root,'dist'),{recursive:true});
const filename='home-cable-censor.zip';
await writeFile(path.join(root,'dist',filename),Buffer.concat([...local,directory,end]));
console.log(`Created dist/${filename} (${entries.length} files, manifest at ZIP root).`);
