const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const ctx=vm.createContext({console,TM:{TaxPolicy:{
  now:g=>g.turn*30,turnDays:()=>30,player:()=>({id:'a',name:'本朝'}),
  number:n=>n==='十'?10:Number(n)
}}});
ctx.window=ctx;
for(const file of ['imperial-orders','local-inference']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../tm-'+file+'.js'),'utf8'),ctx);
}
const orders=ctx.TM.ImperialOrders;
const officer={id:'one',name:'甲',officialTitle:'度支尚书',factionId:'a'};
const g={turn:10,chars:[officer],guoku:{money:4000}};
const task=orders.create(g,'one','筹饷',{sourceType:'event-memorial',sourceId:'receipt',deadline:2}).task;
g._eventExecutions=[{taskId:task.id,key:'receipt',actorId:'one',turn:10,dueTurn:12,
  action:'fundraising',title:'灾情',responsible:'甲',office:officer.officialTitle,
  cost:1000,status:'assigned',actionTitle:'筹饷调度'}];
const clone=x=>JSON.parse(JSON.stringify(x));
for(const change of [{dead:true},{retired:true},{officialTitle:'侍郎'},{factionId:'b'},{id:'two'}]){
  const other=clone(g);
  Object.assign(other.chars[0],change);
  other.turn=12;
  orders.tick(other);
  orders.tick(other);
  assert.equal(other._eventExecutions[0].status,'interrupted');
  assert.equal(other._imperialReports?.length||0,0);
  assert.equal(orders.acceptByPlayer(other,task.id),false);
}
const approved=clone(g);
orders.update(g,'甲',task,{status:'completed',feedback:'已筹足'});
assert.equal(task.verificationStatus,'pending_review');
for(let turn=11;turn<=30;turn++){
  g.turn=turn;
  orders.tick(g);
  orders.tick(g);
}
assert.equal(g._imperialReports.filter(r=>r.reason==='overdue').length,1);
assert.equal(task.status,'failed');
assert.equal(g.guoku.money,4000);
assert.equal(task.sourceText,undefined);
assert.equal(orders.acceptByPlayer(approved,task.id),true);
assert.equal(approved._eventExecutions[0].status,'verified');
(async()=>{
  ctx.GM=clone(g);
  const question='第十回合交办的筹饷进展如何？';
  const answer=await ctx.TM.localInference.reply({character:ctx.GM.chars[0],message:question});
  assert.match(answer.reply,/未完成/);
  assert.match(answer.reply,/未独立核实/);
  assert.equal(orders.recallEvent({chars:[officer]},officer,question),'臣名下未查到相符的交办记录。');
  console.log(answer.reply);
})().catch(error=>{console.error(error);process.exitCode=1;});
