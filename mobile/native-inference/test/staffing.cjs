module.exports=async function staffing(extended){
  const api=TM.LocalOffices;
  const map=TMPhase8FormalBridge.map;
  const checks={};
  const regions=map.getMapData().regions.filter(r=>{
    const d=map.__findLiveAdminDivision(r);
    if(!d || !d.id || d.id!==r.adminBinding)return false;
    try{return api.inspect(GM,d.id).division.id===d.id;}catch{return false;}
  });
  if(regions.length<2)throw Error('Missing player regions: '+regions.length);
  const [a,b]=regions.map(r=>r.adminBinding);
  const read=id=>api.inspect(GM,id);
  const count=id=>read(id).holders.length;
  const initial=count(a);
  const start=read(a).quota;
  const cap=Math.max(start,initial+read(a).anonymous)+1;
  map.openRegionDossier(regions[0]);
  document.querySelector('.region-panel.show [data-local-office]').click();
  const dialog=document.querySelector('#local-staffing');
  const number=dialog.querySelector('input[type=number]');
  number.value=cap;
  const select=dialog.querySelector('select');
  const skip=new Set([a,b].flatMap(id=>read(id).holders.map(h=>h.characterId)));
  const [one,two,three]=Array.from(select.options).map(o=>o.value).filter(id=>id && !skip.has(id));
  select.value=one;
  select.dispatchEvent(new Event('change'));
  const confirm=dialog.querySelector('.approve');
  confirm.click();
  checks.preview=count(a)===initial && read(a).quota===start;
  if(!dialog.querySelector('section').hidden)throw Error(dialog.querySelector('p').textContent);
  confirm.click();
  checks.appoint=count(a)===initial+1 && read(a).quota===cap;
  const apply=(id,quota,candidate='',remove=[],from='')=>api.preview(GM,{id,quota,candidate,remove,from}).confirm();
  function rejected(fn){
    try{fn();return false;}catch{return true;}
  }
  const filled=initial+1+read(a).anonymous;
  if(filled!==cap)apply(a,filled);
  checks.full=rejected(()=>apply(a,filled,two));
  checks.shrinkBlocked=rejected(()=>apply(a,filled-1)) && count(a)===initial+1;
  apply(a,filled,two,[one]);
  const holds=(id,person)=>read(id).holders.some(h=>h.characterId===person);
  checks.replace=holds(a,two) && !holds(a,one);
  const limit=Math.max(read(b).quota,count(b)+read(b).anonymous)+1;
  apply(b,limit,two);
  checks.concurrent=holds(a,two)&&holds(b,two);
  apply(b,limit,'',[two]);
  apply(b,limit,two,[],a);
  checks.transfer=!holds(a,two)&&holds(b,two);
  const person=GM.chars.find(c=>c.id===three);
  const pending=api.preview(GM,{id:a,quota:filled,candidate:three});
  const wasDead=person.dead;
  person.dead=true;
  checks.dead=rejected(()=>pending.confirm())&&!holds(a,three);
  person.dead=wasDead;
  apply(a,filled,one);
  const shrink=api.preview(GM,{id:a,quota:filled-1,remove:[one]});
  checks.plan=shrink.lines.length>1 && holds(a,one);
  shrink.confirm();
  checks.shrink=!holds(a,one)&&read(a).quota===filled-1;
  checks.repeat=rejected(()=>shrink.confirm());
  const assigned=read(b).position;
  api.open(assigned.mapRegionId,assigned);
  const roster=document.querySelector('dialog#local-staffing[open]');
  checks.roster=!!roster && roster.querySelector('input[type=number]').valueAsNumber===limit;
  roster.close();
  if(extended){
    apply(b,limit+2,one);
    const position=read(b).position;
    position.unrecordedCount=read(b).anonymous+1;
    position.actualCount++;
    position.vacancyCount--;
    const occupied=position.actualCount;
    checks.anonymous=rejected(()=>apply(b,occupied-1));
    const stats=_offTreeStats(GM.officeTree);
    const old=P.officeConfig;
    try{
      P.officeConfig={costVariables:[{variable:'testPayroll',perDept:2,perOfficial:3}]};
      GM.vars.testPayroll={value:1e7,min:0,max:1e7};
      _settleOfficePayroll();
      checks.payroll=GM.vars.testPayroll.value===1e7-stats.depts*2-stats.actualCount*3 &&
        _offPositionStats(position).actualCount===occupied;
    }finally{
      delete GM.vars.testPayroll;
      P.officeConfig=old;
    }
    checks.memory=GM.chars.find(ch=>ch.id===two)._memory?.some(m=>m.sourceRefs?.includes(b)&&m.event.includes('就任'));
  }
  const stale=api.preview(GM,{id:a,quota:filled});
  const saved=JSON.parse(JSON.stringify(_buildSaveState({detach:true})));
  await fullLoadGame({gameState:saved},{source:'w11-reload'});
  checks.reload=holds(b,two)&&!holds(a,two)&&read(a).quota===filled-1;
  checks.stale=rejected(()=>stale.confirm());
  const serving=GM.chars.find(ch=>ch.id===two);
  const prior=read(b);
  const vacancies=prior.position.vacancyCount;
  const actual=prior.position.actualCount;
  serving.alive=false;
  checks.deceasedVacancy=!holds(b,two) && rejected(()=>apply(a,filled,two));
  if(extended){
    const remaining=read(b);
    checks.multiReload=holds(b,one)&&remaining.anonymous>=1 && remaining.quota===limit+2;
    checks.deathLedger=remaining.position.vacancyCount===vacancies+1 && remaining.position.actualCount===actual-1 && !remaining.position.actualHolders.some(h=>h.characterId===two);
    checks.memoryReload=serving._memory?.some(m=>m.sourceRefs?.includes(a)&&m.event.includes('卸任'));
  }
  return {sid:GM.sid,regions:regions.length,checks};
};
