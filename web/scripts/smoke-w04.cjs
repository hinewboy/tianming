const assert=require('node:assert/strict');
let calls=0, prompt, output;
global.window={Capacitor:{getPlatform:()=>'android',isPluginAvailable:()=>true,Plugins:{LocalInference:{
  complete:async r=>{calls++; prompt=r.prompt; return {mode:r.mode,text:output};}
}}}};
require('../tm-local-inference.js');
const model=window.TM.localInference;
const character={name:'李安',officialTitle:'兵部尚书',location:'京师'};
const variables={国库:{value:0},民心:{value:73.5}};
const ask=(message,opts={})=>model.reply({message,character,variables,history:[],...opts});
const history=[{role:'player',content:'怎样守山海关？'},{role:'npc',content:'先修烽台。'}];
(async()=>{
  for(const [q,key] of [['你现任何职？','兵部尚书'],['卿身在何处？','京师'],['你是谁？','李安'],
      ['国库还有多少两？','国库为0'],['民心数值多少？','73.5'],['军心几何？','未列明']]){
    const r=await ask(q);
    assert.ok(r.reply.includes(key),q);
    assert.equal(r.source,'local-record');
    assert.equal(r.loyaltyDelta,0);
  }
  assert.equal((await ask('国库多少？',{treasury:12.345,currency:'两'})).reply,'国库约为12.35两。');
  assert.equal((await ask('民心几何？',{perceived:42})).reply,'民心为42。');
  assert.equal((await ask('军心几何？',{variables:{军心:{value:81,visible:false}}})).reply,'本期账册未列明军心。');
  assert.equal(calls,0);
  output='0|先查官册。';
  await ask('张三担任什么官职？');
  assert.equal(calls,1);
  for(const [title,key] of [['兵部尚书','守备'],['户部尚书','钱粮调度'],['监察御史','监察']]){
    await ask('对于后清陈兵于山海关，你有何看法？',{character:{...character,officialTitle:title}});
    assert.ok(prompt.includes(key) && prompt.includes(title));
  }
  await ask('为何这样安排？',{history});
  assert.ok(prompt.includes('先修烽台')&&prompt.includes('怎样守山海关'));
  await ask('你今天吃饭了没有呢？',{history,chronicle:'敌军攻城'});
  assert.doesNotMatch(prompt,/烽台|山海关|敌军|国库|钱粮|守备/);
  await ask('不谈军情了，你早膳想吃什么？',{history});
  assert.doesNotMatch(prompt,/军情|粮道|山海关|守备/);
  assert.ok(prompt.includes('早膳'));
  await ask('那你现在身体如何？',{history});
  assert.doesNotMatch(prompt,/烽台|山海关/);
  await ask('再具体说说。',{history:[...history,{role:'player',content:'拒载消息',failed:true}]});
  assert.ok(prompt.includes('烽台')&&!prompt.includes('拒载消息'));
  output='0｜0|启禀陛下，臣请核实。2|朕已下令。';
  assert.equal((await ask('谈谈军务。')).reply,'臣请核实。');
  output='0|先探明敌情。再考虑调';
  assert.equal((await ask('如何守关？')).reply,'先探明敌情。');
  await ask('你喜欢读什么书？',{year:1627,dynasty:'明'});
  assert.ok(prompt.includes('明 1627年'));
  output='0|仓储已近极限。应查验粮册。';
  assert.equal((await ask('山海关如何守？')).reply,'应查验粮册。');
  output='0|臣接获密报，敌军大营已成。宜先探明虚实。';
  assert.equal((await ask('后清陈兵山海关，如何办？')).reply,'宜先探明虚实。');
  output='0|敌军有五万骑兵。';
  assert.equal(await ask('后清陈兵山海关，如何办？'),null);
  output='0|臣请派斥候细查关外军情。山路狭窄，不宜轻进。';
  assert.equal((await ask('为何？',{history:[{role:'npc',content:'臣请派斥候细查关外军情。'}]})).reply,'山路狭窄，不宜轻进。');
  output='0|责令守将限期补发。';
  assert.equal((await ask('军饷怎么办？')).reply,'臣请旨责令守将限期补发。');
  output='0|臣当差遣钦差前往。';
  assert.equal((await ask('如何核实军情？')).reply,'臣请陛下遣钦差前往。');
  output='0|臣身体尚好。 （说着抬手';
  assert.equal((await ask('身体如何？')).reply,'臣身体尚好。');
  output='0|臣睡得浅，倒让妾身有些疲惫。';
  assert.equal((await ask('昨夜休息如何？')).reply,'臣睡得浅，倒让臣有些疲惫。');
  output='0|臣记得她说：“妾身有些疲惫。”';
  assert.equal((await ask('她原话如何？')).reply,'臣记得她说：“妾身有些疲惫。”');
  const longHistory=[{role:'npc',content:'山海关'+'需谨慎'.repeat(30)+'。先遣斥候查明粮道。'}];
  await ask('那具体第一步呢？',{history:longHistory});
  assert.ok(prompt.includes('山海关') && prompt.includes('先遣斥候查明粮道'));
  output='0|臣请派斥候细查关外军情。';
  assert.equal(await ask('为何？',{history:[{role:'npc',content:'臣请派斥候细查关外军情。'}]}),null);
  output='0|立令边军严查，凡虚报者斩，不待奏报。臣建议比对账册。';
  assert.equal((await ask('怎样核实军情？')).reply,'臣建议比对账册。');
  output='0|臣只读《天工开物》。';
  assert.equal((await ask('读什么书？',{year:1627})).reply,'臣只读工艺书。');
  assert.equal((await ask('读什么书？',{year:1637})).reply,'臣只读《天工开物》。');
  output='0|即刻命户部核实。';
  assert.equal((await ask('如何核实军情？')).reply,'臣请旨命户部核实。');
  output='0|臣当令御史核实。';
  assert.equal((await ask('如何核实军情？')).reply,'臣请旨令御史核实。');
  output='0|有些 damp 的湿气。';
  assert.equal((await ask('天气怎样？')).reply,'有些湿气。');
  output='0|臣愿听命。';
  assert.equal((await ask('可好？',{consort:true})).reply,'妾愿听命。');
  assert.equal((await ask('可好？',{character:{...character,isEnvoy:true}})).reply,'外使愿听命。');
  output='1|谢恩。';
  assert.equal((await ask('不要赏他。')).loyaltyDelta,0);
  output='0|臣请核实。忠诚+4 压力+5';
  const r=await ask('谈谈军务。');
  assert.equal(r.reply,'臣请核实。');
  assert.equal(r.loyaltyDelta,0);
  for(const bad of ['0|待查。','2|朕已下令。','3|因为','残缺','0|臣以为……']){
    output=bad;
    assert.equal(await ask('有功当赏。'),null,bad);
  }
  console.log('W04 identity, record lookup, topic switching, continuation and malformed replies passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
