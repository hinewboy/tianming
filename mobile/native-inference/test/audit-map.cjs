// Runs inside the actual game's page after selecting the prefecture scale.
module.exports=function auditMap(){
  const api=TMPhase8FormalBridge.map;
  api.renderFormalMap();
  const map=api.getMapData();
  const paths=new Map(Array.from(document.querySelectorAll('.tmf-region[data-region-id]'),
    p=>[p.dataset.regionId,p]));
  const divisions=[], offices=[];
  function visit(nodes,parent,faction,kind){
    for(const node of nodes || []){
      const key=node.id || [parent,node.name].join('/');
      if(kind==='division'){
        divisions.push([faction,node.id,node.name,parent,node.mapRegionId,node.officialPosition,node.parentDivisionId,node.level]);
        visit(node.children,key,faction,kind);
      }else{
        offices.push([faction,node.id,node.name,parent,'','',key,'department']);
        for(const pos of node.positions || []){
          offices.push([faction,node.id,node.name,parent,pos.id,pos.name,pos.id || key+'/'+pos.name,'position']);
        }
        visit(node.subs,key,faction,kind);
      }
    }
  }
  for(const [key,tree] of Object.entries(GM.adminHierarchy || {})){
    visit(tree.divisions,'',key,'division');
  }
  visit(GM.officeTree,'','player','office');
  const regions=map.regions.map(r=>{
    const path=paths.get(String(r.id));
    const division=api.__findLiveAdminDivision(r);
    let hit=false,opened=false,error='';
    if(path){
      const box=path.getBBox();
      const point=path.ownerSVGElement.createSVGPoint();
      for(const n of [1,5,19,61]){
        for(let i=0;i<n*n && !hit;i++){
          const x=box.x+((i%n)+.5)*box.width/n;
          const y=box.y+(Math.floor(i/n)+.5)*box.height/n;
          point.x=x;
          point.y=y;
          hit=path.isPointInFill(point);
        }
        if(hit)break;
      }
      try{
        path.dispatchEvent(new MouseEvent('click',{bubbles:true}));
        const panel=document.querySelector('.region-panel.show');
        opened=panel?.dataset.regionId===String(r.id) && !!panel.textContent.trim();
      }catch(e){error=e.message;}
    }
    let reachable=opened;
    if(!opened){
      try{
        api.openRegionDossier(api.findRegion(r.id));
        const book=document.querySelector('.region-panel.show');
        reachable=book?.dataset.regionId===String(r.id) && !!book.textContent.trim();
      }catch(e){error=e.message;}
    }
    return [r.id,r.name,r.parentId,r.adminBinding,division?.id,division?.name,division?.mapRegionId,
      division?.officialPosition,!!path,hit,opened,!!r.coarse,error,reachable,r.mapRegionId,r.level];
  });
  return {id:GM.sid,band:TMPhase8FormalBridge._state.mapScale,regions,divisions,offices};
};
