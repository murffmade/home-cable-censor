import test from 'node:test';
import assert from 'node:assert/strict';
import {lanRequestAllowed} from '../server/lan-access.js';
const policy={enabled:true,rokuAddresses:['192.168.50.65','192.168.50.76']};
const check=(ip,path,method='GET',headers={})=>lanRequestAllowed({socket:{remoteAddress:ip},method,headers},new URL(path,'http://localhost'),policy);
test('home-network browsers cannot bypass sign-in or change anything using the old address',()=>{
 for(const path of ['/','/api/guide','/api/channel-catalog','/media/private.mp4','/api/streams/uuid/index.m3u8'])assert.equal(check('192.168.50.90',path),false,path);
 assert.equal(check('192.168.50.90','/api/library','PUT'),false);
 assert.equal(check('192.168.50.90','/api/guide','GET',{'x-forwarded-for':'127.0.0.1'}),false);
 assert.equal(check('127.0.0.1','/remote-access/kids'),true);
 assert.equal(check('::ffff:127.0.0.1','/api/library','PUT'),true);
});
test('verified Rokus keep read and playback access but cannot edit the library',()=>{
 for(const ip of policy.rokuAddresses){assert.equal(check(ip,'/api/guide?grid=1'),true);assert.equal(check(ip,'/api/on-demand?id=one'),true);assert.equal(check(ip,'/api/playback','POST'),true);assert.equal(check(ip,'/media/movie.mp4'),true);assert.equal(check(ip,'/api/library','PUT'),false);assert.equal(check(ip,'/api/sources','POST'),false);assert.equal(check(ip,'/api/guide','GET',{origin:'http://evil.example'}),false);}
});
