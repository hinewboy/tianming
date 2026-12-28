const assert=require('node:assert/strict');
let mode='medium',requests=[],released,aborted=[];
const plugin={
  complete:r=>new Promise(resolve=>{
    requests.push(r);
    released=text=>resolve({mode:r.mode,text});
  }),
  cancel:({id})=>{aborted.push(id);released('');}
};
global.window={GM:{running:true,turn:2},localStorage:{getItem:()=>mode},
  Capacitor:{getPlatform:()=>'android',isPluginAvailable:()=>true,Plugins:{LocalInference:plugin}}};
require('../tm-local-inference.js');
const ai=window.TM.localInference, tick=()=>new Promise(setImmediate);
const ask=()=>ai.reply({character:{name:'李安',officialTitle:'兵部尚书'},message:'你用过饭了吗？'});
(async()=>{
  mode='safe';
  assert.equal(await ai.warm(),false);
  assert.equal(requests.length,0);
  mode='medium';
  const ready=ai.warm();
  assert.equal(ai.warm(),ready);
  const pending=ask();
  await tick();
  assert.equal(requests.length,1);
  assert.equal(requests[0].limit,1);
  released('1');
  assert.equal(await ready,true);
  await tick();
  assert.equal(requests.length,2);
  released('0|早膳用过粥了。');
  assert.ok((await pending).reply);
  assert.ok(await ai.warm());
  assert.equal(requests.length,2);
  const background=ai.advise({evidence:'灾情',current:()=>true});
  await tick();
  const reply=ask();
  await tick();
  assert.equal(await background,null);
  assert.deepEqual(aborted,[requests[2].id]);
  assert.equal(requests.length,4);
  released('0|已用过清粥。');
  assert.ok((await reply).reply);
  mode="low";
  const decision=ai.advise({evidence:"军报",current:()=>true});
  await tick();
  assert.equal(requests[4].mode,2);
  assert.equal(requests[4].limit,1);
  released("1");
  assert.deepEqual(await decision,{choice:1,suggestion:""});
  console.log('W07 single warm pass, safe mode, shared loading and player priority passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
