const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const calls=[];
let mode='medium', respond=async()=> '1|建议先查营册，再核实粮道。';
const plugin={complete:async req=>{
  calls.push(req);
  return {mode:req.mode,text:await respond(req)};
}};
const ctx=vm.createContext({
  GM:{running:true,turn:4,chars:[],memorials:[]},console,setTimeout,clearTimeout,setInterval,clearInterval,
  Capacitor:{getPlatform:()=>'android',isPluginAvailable:()=>true,Plugins:{LocalInference:plugin}},
  localStorage:{getItem:()=>mode},_memCanPresent:c=>c.faction==='本朝'
});
ctx.window=ctx;
for(const name of ['local-inference','event-memorials','chaoyi'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../tm-'+name+'.js'),'utf8'),ctx);
const api=ctx.TM.eventMemorials, ai=ctx.TM.localInference;
let g=ctx.GM;
function merge(){g.memorials=api.merge(g,[]);return g.memorials;}
(async()=>{
  assert.equal(merge().length,0);
  await api.prepare(g);
  assert.equal(calls.length,0);
  g.chars=[{name:'甲',officialTitle:'兵部尚书',faction:'敌军'},{name:'乙',officialTitle:'兵部尚书',faction:'本朝'}];
  const report={battleId:'front',location:'山海关',turn:4,attackerLoss:0,defenderLoss:8};
  g.battleHistory=[report,{...report,attackerLoss:7},{...report,battleId:'hidden',secret:true}];
  g.activeDisasters=[{type:'洪灾',region:'甲地',startedTurn:1,duration:2},{type:'旱灾',region:'乙地',startedTurn:4}];
  g.currentIssues=[{id:'a',title:'修渠',status:'pending'},{id:'b',title:'隐情',status:'pending',visibility:'secret'}];
  assert.equal(merge().length,3);
  const first=g.memorials[0];
  assert.equal(first.from,'乙');
  assert.match(first.evidence,/攻方损失7/);
  assert.ok(!g.memorials.some(x=>x.content.includes('甲地')||x.content.includes('隐情')));
  await Promise.all([api.prepare(g),api.prepare(g)]);
  assert.equal(calls.length,1);
  assert.equal(first.priority,'urgent');
  assert.equal(first.request,'急呈兵部核议边防');
  assert.ok(first.suggestion);
  assert.equal(merge()[0],first);
  const agenda=ctx._cc2_collectAgendaSources({max:30});
  assert.ok(agenda.some(a=>a.detail.includes(first.request)));
  assert.equal(agenda.filter(a=>a.title==='修渠').length,1);
  assert.ok(!agenda.some(a=>a.title==='隐情'));
  g.battleHistory[1].attackerLoss=0;
  const changed=merge()[0];
  assert.equal(changed.id,first.id);
  assert.match(changed.evidence,/攻方损失0/);
  assert.ok(!changed.adviceSource);
  changed.status='approved';changed._commitApplied=true;
  g.turn++;
  g=ctx.GM=JSON.parse(JSON.stringify(g));
  assert.ok(!merge().some(m=>m.eventKey===first.eventKey));
  mode='safe';
  await api.prepare(g);
  assert.equal(calls.length,1);
  mode='medium';
  respond=async()=>{throw Error('memory');};
  await api.prepare(g);
  assert.match(g.memorials[0].content,/旱灾/);
  assert.ok(!g.memorials[0].adviceSource);
  let done;
  respond=()=>new Promise(r=>done=r);
  g.turn++;
  const late=api.prepare(g);
  await new Promise(setImmediate);
  g.memorials[0].status='approved';
  done('1|请核对灾情。');
  await late;
  assert.ok(!g.memorials[0].adviceSource);
  g.turn++;
  const pending=api.prepare(g);
  await new Promise(setImmediate);
  ctx.GM={...g};
  done('1|请立即核对清册。');
  await pending;
  assert.ok(!g.memorials.some(m=>m.adviceSource));
  ctx.GM=g;
  respond=async()=> '2|臣已拨银三百万两。';
  const ans=await ai.advise({evidence:'灾情',current:()=>true});
  assert.equal(ans.suggestion,'');
  assert.equal(ans.choice,2);
  console.log('W07 event evidence, duplicate, agenda, budget, old-save, private and stale tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
