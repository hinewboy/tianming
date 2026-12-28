const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const node={appendChild(){},querySelector(){},remove(){}};
const ctx=vm.createContext({console,AbortController,GM:{turn:1,chars:[{name:'陈平',id:'b'}]},
  document:{getElementById:()=>node,createElement:()=>({...node})},_cyUseLocal:()=>true,
  _cyCannotAttend:c=>!c||c.dead,findCharByName:n=>ctx.GM.chars.find(c=>c.name===n),
  TM:{localInference:{available:()=>true,profile:()=>({id:'medium'})}}});
ctx.window=ctx;
for(const suffix of ['-adapter','','-flows']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../tm-chaoyi-changchao'+suffix+'.js'),'utf8'),ctx);
}
const {state,AGENDA,CHARS}=vm.runInContext('({state,AGENDA,CHARS})',ctx);
CHARS.陈平={};
vm.runInContext('Math.random=()=>0',ctx);
const results=[],ledger=[],speeches=[];
Object.assign(ctx,{delay:async()=>{},updateProgress(){},runNextItem(){},runActionReactions:async()=>{},
  showDetailActions(){},_cc3_writeNextItemEmperorIntent(){},_cc3_writeActionToGM:a=>results.push(a),
  _cc3_writeJishiRecord:a=>ledger.push(a),_cy_jishiAdd:(...args)=>speeches.push(args),
  addBubble:o=>{if(!o.kind)state._transcript.push({speaker:o.name});return node;}});
function start(){
  const item={title:'边防',presenter:'李安',controversial:8};
  AGENDA.splice(0,AGENDA.length,item);
  Object.assign(state,{phase:'detail',currentIdx:0,_transcript:[],decisions:[],_strictQueue:[{}],pendingPlayerInput:'问题'});
  return item;
}
(async()=>{
  const item=start();
  let resolve,signal;
  const ai=ctx.TM.localInference;
  ai.deliberate=r=>new Promise(done=>{resolve=done;signal=r.signal;});
  const pending=ctx.onPlayerSpeak('陈平，是否增兵？');
  ctx._ccLocalInterrupt();
  assert.ok(signal.aborted);
  assert.equal(state.pendingPlayerInput,null);
  assert.equal(state._strictQueue,null);
  const reply={actorId:'b',name:'陈平',line:'若加征恐误农时。',stance:'反对',source:'local-model'};
  resolve(reply);
  await pending;
  assert.equal(speeches.length,0);
  ai.deliberate=async()=>reply;
  await ctx.finalizeAction('probe','陈平，此议可行否？');
  assert.equal(speeches.length,1);
  assert.equal(state.currentIdx,0);
  assert.equal(results.length,0);
  assert.equal(ctx.collectByStance(item,'oppose',1)[0],'陈平');
  await ctx.finalizeAction('approve');
  assert.equal(results.length,0);
  await ctx.resolveDissent('listen');
  await Promise.all([ctx.resolveDissentFinal('accept'),ctx.resolveDissentFinal('accept')]);
  assert.deepEqual(results,['reject']);
  assert.deepEqual(ledger,results);
  assert.equal(state.decisions[0].action,'reject');
  const second=start();
  second._localReplies=[{name:'陈平',stance:'支持'}];
  await ctx.finalizeAction('reject');
  await ctx.resolveDissent('override');
  assert.deepEqual(results,['reject','reject']);
  assert.deepEqual(ledger,results);
  console.log('W06 cancel, question, dissent, final decision and deduplication passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
