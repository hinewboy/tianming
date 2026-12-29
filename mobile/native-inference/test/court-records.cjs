const assert=require('node:assert/strict');
const {world,TM,reload,env}=require('./campaign-world.cjs');
const {state,tick}=TM.Campaign,C=TM.CourtRecords;
let g=world();
const actor=id=>g.chars.find(c=>c.id===id);
const court=()=>state(g).court;
const sovereign=g.chars.find(c=>c.isPlayer).id;
tick(g);
const row=court().cases[0];
assert.ok(row.critic&&row.ally&&row.charge);
const original=JSON.stringify(row.evidence);
const proposal=C.review(g,row.ref);
actor(row.target).party='移籍测试';
assert.throws(()=>C.decide(g,proposal));
C.decide(g,C.review(g,row.ref));
assert.equal(JSON.stringify(row.evidence),original);
assert.equal(row.charge.status,'证据不足，存查');
assert.equal(actor(row.target).officialTitle,row.office);
assert.throws(()=>C.decide(g,proposal));
assert.ok(C.read(g,row.critic).some(n=>n.type==='传闻'));
assert.ok(!C.read(g,row.ally).some(n=>n.type==='传闻'));
const test=C.examPlan(g);
C.examine(g,test);
assert.throws(()=>C.examine(g,test));
env.P.keju={currentExam:{id:'test',chiefExaminerId:test.id,dianshiResults:[
  {name:'甲',rank:1,score:89},{name:'乙',rank:2,score:78}]}};
const scores=JSON.stringify(env.P.keju);
const exam=C.examPlan(g);
C.examine(g,exam);
assert.equal(JSON.stringify(env.P.keju),scores);
assert.ok(C.read(g,exam.id).some(n=>n.type==='考官私评'));
const insider=g.chars.find(x=>x.officialTitle==='皇后');
C.audience(g,insider.id,'家学');
assert.throws(()=>C.audience(g,insider.id,'节用'));
const privateRecord=C.read(g,insider.id).find(n=>n.type==='内廷密谈');
assert.ok(privateRecord);
assert.ok(!JSON.stringify(state(g).history).includes(privateRecord.body));
assert.ok(!C.read(g,row.target).some(n=>n.id===privateRecord.id));
assert.ok(C.read(g,sovereign).some(n=>n.id===privateRecord.id));
for(let i=1;i<=30;i++){
  g.turn++;tick(g);tick(g);
  if(i%10===0)g=reload();
}
assert.ok(C.read(g,insider.id).some(n=>n.id===privateRecord.id));
assert.ok(!C.read(g,row.critic).some(n=>n.ref===row.ref&&n.type==='传闻'));
assert.ok(!JSON.stringify(state(g).history).includes(privateRecord.body));
assert.equal(JSON.stringify(court().cases[0].evidence),original);
assert.equal(court().cases[0].checked.now.factions[1],'移籍测试');
actor(insider.id).dead=true;
assert.throws(()=>C.audience(g,insider.id,'节用'));
assert.deepEqual([...C.read(g,insider.id)],[]);
assert.ok(court().cases.length>1);
console.log(JSON.stringify({turns:30,cases:court().cases.length,review:row.status,charge:row.charge.status,
  historicalEvidence:true,scoresUnchanged:true,rumourExpired:true,privateAfterReload:true,
  noPublicLeak:true,deadSpeakerBlocked:true},null,2));
