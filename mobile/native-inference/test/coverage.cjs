module.exports=async function coverage(isolated){
  const api=TM.LocalOffices,map=TMPhase8FormalBridge.map;
  const original=!isolated && JSON.parse(JSON.stringify(_buildSaveState({detach:true})));
  const regions=map.getMapData().regions;
  const owner=new Map();
  function walk(nodes,key){
    for(const d of nodes || []){
      owner.set(d.id,key);
      walk(d.children,key);
    }
  }
  for(const [key,t] of Object.entries(GM.adminHierarchy))walk(t.divisions,key);
  const rows=[],pending=[];
  const apply=request=>api.preview(GM,request).confirm();
  let candidate,transfer,previous;
  for(const r of regions){
    const id=r.adminBinding;
    const row={region:r.id,name:r.name,id,owner:owner.get(id)};
    rows.push(row);
    try{
      if(map.__findLiveAdminDivision(r)?.id!==id)throw Error('辖区错配');
      if(!row.owner)throw Error('未找到所属行政树');
      if(row.owner!=='player'){
        try{api.inspect(GM,id);}catch{row.status='外辖';continue;}
        throw Error('外辖可任命');
      }

      const state=api.inspect(GM,id);
      if(!candidate){
        map.openRegionDossier(r);
        document.querySelector('.region-panel.show [data-local-office]').click();
        const dialog=document.querySelector('#local-staffing[open]');
        [candidate,transfer]=Array.from(dialog.querySelector('select').options).map(o=>o.value).filter(Boolean);
        dialog.close();
        dialog.remove();
      }
      const quota=Math.max(state.quota,state.holders.length+state.anonymous);
      apply({id,quota:quota+1,candidate});
      apply({id,quota:quota+2,candidate:transfer,from:previous});
      if(previous){
        const source=api.inspect(GM,previous);
        if(source.holders.some(h=>h.characterId===transfer))throw Error('调出失败');
        apply({id:previous,quota:source.quota-1});
      }
      previous=id;
      const updated=api.inspect(GM,id);
      if(!updated.holders.some(h=>h.characterId===candidate))throw Error('任命未落册');
      map.openRegionDossier(r);
      const panel=document.querySelector('.region-panel.show');
      const path=document.querySelector('.tmf-region[data-region-id="'+CSS.escape(r.id)+'"]');
      if(!path?.getAttribute('aria-label')?.includes(updated.division.localStaffLabel))throw Error('地图标注不符');
      if(!panel.querySelector('[data-local-office]'))throw Error('任免入口缺失');
      if(!panel.textContent.includes(updated.division.localStaffLabel))throw Error('方志不符');
      pending.push({id,quota,row});
    }catch(e){row.status=e.message;}
  }
  if(previous)apply({id:previous,quota:api.inspect(GM,previous).quota-1,remove:[transfer]});
  const reload=gameState=>fullLoadGame({gameState},{source:'w12-coverage'});
  await reload(JSON.parse(JSON.stringify(_buildSaveState({detach:true}))));
  for(const {id,quota,row} of pending){
    try{
      const state=api.inspect(GM,id);
      if(state.quota!==quota+1 || !state.holders.some(h=>h.characterId===candidate))throw Error('读档不符');
      apply({id,quota,remove:[candidate]});
      if(api.inspect(GM,id).quota!==quota)throw Error('缩编失败');
      row.status='通过';
    }catch(e){row.status=e.message;}
  }
  if(original)await reload(original);
  return rows;
};
