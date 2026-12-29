// Formal revolt leaders and untrusted text may have the same prefix.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const leader={id:'r1',name:'应天府义军渠帅',_origin:'revolt-leader',_revoltEntity:true,sourceRevoltId:'revolt-17'};
const noise={id:'text',name:leader.name};
const ctx={GM:{chars:[leader,noise,{...leader,id:'fake',sourceRevoltId:''}],_pendingCharacters:[noise]},P:{},console,setTimeout,clearTimeout};
ctx.global=ctx.window=ctx;
vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8'),ctx);
const result=ctx.purgeBlacklistedCharacters();
assert.equal(ctx.GM.chars.length,1);
assert.equal(ctx.GM.chars[0],leader);
assert.equal(result.chars.length,2);
assert.equal(result.pending.length,1);
assert.equal(ctx.purgeBlacklistedCharacters().chars.length,0);
console.log('PASS: keep formal leader, purge bad text and incomplete records, repeat safely');
