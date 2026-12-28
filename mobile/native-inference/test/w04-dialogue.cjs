// Synthetic fixed questions. Keep raw replies out of committed evidence.
const assert = require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const [apk,offset,cp,lib]=process.argv.slice(2);
const j=spawn('java',['-cp',cp,'com.tianming.history.LocalInferencePlugin',lib,apk,offset],
  {stdio:['pipe','pipe','inherit']});
const output=createInterface({input:j.stdout})[Symbol.asyncIterator]();
let calls=0;
const plugin={complete:async ({mode,limit,budgetMs,context,thinking,prompt})=>{
  calls++;
  j.stdin.write([mode,limit,budgetMs,Buffer.from(prompt).toString('base64'),context,thinking].join(' ')+'\n');
  const line=await output.next();
  assert.match(line.value||'',/^result:/);
  return {mode,text:Buffer.from(line.value.slice(7),'base64').toString()};
}};
global.window={Capacitor:{getPlatform:()=>'android',isPluginAvailable:()=>true,Plugins:{LocalInference:plugin}}};
require('../../../web/tm-local-inference.js');
const model=window.TM.localInference;
const border='对于后清陈兵于山海关，你有何看法？';
const roles=['兵部尚书','户部尚书','监察御史'];
const results=[];
async function ask(i,message,history=[],key={}) {
  const character={name:['李安','陈平','何清'][i],officialTitle:roles[i],location:'京师'};
  const before=Date.now();
  const period=process.env.NO_PERIOD!=='1'?{year:1627,dynasty:'明'}:{};
  const r=await model.reply({character,message,history,...period});
  const text=r?.reply||'';
  const row={...key,role:roles[i],ms:Date.now()-before,chars:text.length,neutral:r?.loyaltyDelta===0&&r?.stressDelta===0,
    complete:/[。？！!?」”]$/.test(text),clean:!/[|｜]|朕|^待查[。！…]*$/.test(text)};
  results.push(row);
  console.log(JSON.stringify(row));
  if(process.env.REVIEW==='1') console.log(text || '(空)');
  return text;
}
const groups=[
  ['你今天吃饭了没有？','对于后清陈兵于山海关，你有何看法？','为何这样安排？','换个话题，你夜里睡得好吗？'],
  ['你更爱喝茶还是白水？','若敌军在关外佯动，怎样防止误判？','那具体第一步呢？','不谈军情了，你早膳想吃什么？'],
  ['休沐时喜欢做什么？','山海关粮道若被大雪阻断，该如何应对？','方才的办法若行不通呢？','你今日喝茶了吗？'],
  ['你平日喜欢读什么书？','若边防守军欠饷，如何避免军心动摇？','此事有何风险？','你平常爱吃甜的还是咸的？'],
  ['近来身体可好？','若有两份相反的军情奏报，该信哪份？','再具体说说。','另问一句，闲暇时你喜欢怎样散心？']
];
async function focus(){
  const previous='关隘地势险要，若贸然集结重兵则军需难继，如仅据传闻调兵又可能徒耗钱粮。先要核对边报、查清虚实，再作调度。第一步拟请斥候查探关外粮道。';
  for(const i of [0,1,2]){
    for(const k of [1,2]){
      const [chat,war,follow]=groups[k];
      await ask(i,chat,[],{group:k+1,kind:'chat'});
      await ask(i,war,[],{group:k+1,kind:'war'});
      if(k===1) await ask(i,follow,[{role:'player',content:war},{role:'npc',content:previous}],{group:k+1,kind:'follow'});
    }
  }
  assert.ok(results.every(r=>r.neutral && r.complete && r.clean));
}
async function regression(){
  const prior=[{role:'player',content:groups[0][1]},{role:'npc',content:'请先核实粮道。'}];
  for(const [i,k,index] of [[1,0,0],[1,0,3],[2,0,1],[1,1,3],[2,1,3],[0,2,3],[1,2,1],[0,3,0],[2,3,1],[0,4,0],[1,4,0],[1,4,1]]){
    await ask(i,groups[k][index],index===3 ? prior : [],{group:k+1,kind:index===3?'change':index===1?'war':'chat'});
  }
  assert.ok(results.every(r=>r.neutral && r.complete && r.clean));
}
async function matrix(){
  for(let k=0;k<groups.length;k++){
    const [chat,war,follow,change]=groups[k];
    for(let i=0;i<roles.length;i++){
      const history=[];
      for(const [kind,q] of [['chat',chat],['war',war],['follow',follow],['change',change]]){
        const text=await ask(i,q,history,{group:k+1,kind});
        history.push({role:'player',content:q},{role:'npc',content:text});
      }
    }
  }
  assert.equal(calls,60);
  assert.ok(results.every(r=>r.neutral || !r.chars));
}
(async()=>{
  if(process.env.FOCUS==='1') return focus();
  if(process.env.RETEST==='1') return regression();
  if(process.env.MATRIX==='1') return matrix();
  const answers=[];
  for(let i=0;i<3;i++) answers.push(await ask(i,border));
  const previous=[{role:'player',content:border},{role:'npc',content:answers[0]}];
  await ask(0,'为何这样安排？',previous);
  await ask(0,'你今天吃饭了没有？',previous);
  assert.equal(calls,5);
  assert.equal(new Set(answers).size,3);
  assert.ok(results.every(r=>r.complete&&r.clean&&r.neutral));
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>j.kill());
