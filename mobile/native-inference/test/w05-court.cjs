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
const roles=['兵部尚书','户部尚书'];
(async()=>{
  for(const kind of ['tinyi','yuqian']){
    let prior;
    for (const i of [0,1]){
      const character={name:['李安','陈平'][i],officialTitle:roles[i]};
      const result=await model.deliberate({character,actorId:'test'+i,kind,private:kind==='yuqian',round:1,prior,
        topic:'是否增派边军驻守山海关，由各州加征粮饷？'});
      assert.equal(result?.actorId,'test'+i);
      assert.ok(result.reason && result.line!==prior?.line);
      console.log({kind,role:roles[i],stance:result.stance,length:result.line.length});
      prior=result;
    }
  }
  assert.equal(calls,4);
})().finally(()=>j.stdin.end());
