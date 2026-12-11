import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateLibrary} from '../server/schedule.js';
test('mature channel labels accept booleans and existing channels remain valid without a label',()=>{
 for(const mature of [true,false,undefined])assert.doesNotThrow(()=>validateLibrary({media:[],channels:[{id:'channel',name:'Channel',number:2,epoch:0,playlist:[],...(mature===undefined?{}:{mature})}]}));
 for(const mature of ['true',1,null])assert.throws(()=>validateLibrary({media:[],channels:[{id:'channel',name:'Channel',number:2,epoch:0,playlist:[],mature}]}),/Mature channel/);
});
test('adult labels are separate booleans and do not require the mature flag to be saved',()=>{
 const channel={id:'adult',name:'Adult',number:3,epoch:0,playlist:[]};
 for(const adult of [true,false])assert.doesNotThrow(()=>validateLibrary({media:[],channels:[{...channel,adult}]}));
 assert.throws(()=>validateLibrary({media:[],channels:[{...channel,adult:'yes'}]}),/Hidden channel/);
});
