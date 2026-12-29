// Offline host harness. Use an anonymized game and the matching APK's own fiscal engine.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),zlib=require('node:zlib');
const [dir,save]=process.argv.slice(2);
const record=JSON.parse(zlib.gunzipSync(fs.readFileSync(save)));
const g=record.GM;
const player=g.facs.find(f=>f.id===g.chars.find(c=>c.isPlayer).factionId)||g.facs[0];
const env={clamp:(x,a,b)=>Math.max(a,Math.min(b,x)),_dbg:()=>{},P:record.P,GM:g,console,TM:{TaxPolicy:{player:()=>player}}};
env.window=env;
vm.createContext(env);
for(const file of ['tm-fiscal-engine','tm-campaign','tm-relief','tm-frontier','tm-court-records']){
  const name=path.join(dir,file+'.js');
  if(fs.existsSync(name))vm.runInContext(fs.readFileSync(name,'utf8'),env,{filename:name});
}
if(env.TM.Frontier){
  vm.runInContext(fs.readFileSync(path.join(dir,'tm-relations.js'),'utf8'),env);
  const src=fs.readFileSync(path.join(dir,'tm-feudal-warfare.js'),'utf8');
  vm.runInContext(src.slice(src.indexOf('var WarWeightSystem ='),src.indexOf('var CasusBelliSystem =')),env);
}
const initial={};
for(const k of ['sid','turn','running','chars','armies','guoku','adminHierarchy','activeWars','factionRelationsMap','factionRelations','_warTruces','rels','campaignBook'])initial[k]=g[k];
initial.facs=g.facs.map(({members,...f})=>f);
initial.mapData={regions:(g.mapData||record.P.mapData).regions.map(r=>{
  const {id,name,terrain,neighbors,adminBinding,ownerKey,currentOwnerKey,center,factionId}=r;
  return {id,name,terrain,neighbors,adminBinding,ownerKey,currentOwnerKey,center,factionId};
})};
const raw=JSON.stringify(initial);
const world=()=>env.GM=JSON.parse(raw);
const reload=()=>env.GM=JSON.parse(JSON.stringify(env.GM));
module.exports={env,world,reload,TM:env.TM};
