// A jurisdiction is identified by its live player division, never by a display name.
(function(root){
  'use strict';
  const TM=root.TM=root.TM || {};
  function requireState(condition,message){
    if(!condition)throw new Error(message);
  }
  function divisions(g){
    const result=[];
    function visit(nodes){
      for(const node of nodes || []){
        if(node.id)result.push(node);
        visit(node.children);
      }
    }
    visit(g.adminHierarchy?.player?.divisions);
    return result;
  }
  function eligible(g,ch){
    const faction=TM.TaxPolicy.player(g);
    const owner=ch?.factionId || ch?.faction;
    return ch && ch.id && ch.name && owner && (owner===faction.id || owner===faction.name) &&
      !ch.isPlayer && ch.alive!==false && !ch.dead && !ch.retired && !ch._retired &&
      !ch._imprisoned && !ch.imprisoned && !ch._missing && !ch._exiled;
  }
  function inspect(g,id){
    const found=divisions(g).filter(d=>d.id===id);
    requireState(found.length===1,'本朝辖区编号缺失或存在歧义');
    const division=found[0];
    const matches=[];
    TM.OfficeHolderState.walk(g.officeTree,(pos,dept)=>{
      if(pos.regionId===id && (pos.localGovernor || pos.name===division.officialPosition) ||
         division.governorOffice && (division.governorOffice===pos.id ||
          division.governorOffice===dept.name+'/'+pos.name))matches.push(pos);
    });
    requireState(matches.length<=1,'主官职位存在多重绑定，请先核对官册');
    const existing=matches[0];
    const position=existing || {
      id:'local-governor:'+id,regionId:id,localGovernor:true,
      mapRegionId:division.mapRegionId || g.mapData?.regions?.find(r=>r.adminBinding===id)?.id,
      name:division.officialPosition || division.name+'主官',
      holder:division.governor || '',holderId:division.governorId || '',
      establishedCount:1,treasuryBinding:{role:'none'}
    };
    requireState(!position.regionId || position.regionId===id,'职位属于另一辖区');
    requireState(!TM.NativeWorld || TM.NativeWorld.officePermission(g,position),'无该职位任免权');
    const state=TM.OfficeHolderState.read(g,position);
    requireState(!existing || !division.governorId || state.holders.some(h=>h.characterId===division.governorId),
      '辖区与官册主官不一致，请先核实');
    const holders=state.holders.filter(h=>!h.char || h.char.alive!==false && !h.char.dead);
    return {division,position,existing,holders,quota:state.establishedCount,
      anonymous:state.actualCount-state.holders.length};
  }
  function plan(g,request){
    requireState(g===root.GM && g.running && !g.busy && !g._endTurnCommitPending,'请在当前回合空闲时操作');
    const target=inspect(g,request.id);
    const {quota,remove=[],candidate,from}=request;
    requireState(!from || candidate,'请先选择调任人选');
    requireState(Number.isSafeInteger(quota) && quota>=0,'员额须为非负整数');
    const changes=[target];
    const lines=[target.division.name+' · '+target.position.name+'，员额 '+target.quota+' → '+quota];
    const outgoing=target.holders.filter(h=>h.characterId && remove.includes(h.characterId));
    requireState(outgoing.length===remove.length && outgoing.every(h=>h.char),'卸任对象已变化或身份不明');
    target.next=target.holders.filter(h=>!outgoing.includes(h));
    target.limit=quota;
    for(const holder of outgoing)lines.push(holder.name+' 卸去本职，保留其他任职，待另行安置');
    if(candidate){
      const person=TM.OfficeHolderState.identity(g,candidate).char;
      requireState(eligible(g,person),'候选人已无法任职');
      requireState(!target.holders.some(h=>h.char===person),'此人已在任');
      if(from){
        requireState(from!==request.id,'调出与调入辖区相同');
        const source=inspect(g,from);
        requireState(source.holders.some(h=>h.char===person),'调出职位已变更');
        source.next=source.holders.filter(h=>h.char!==person);
        source.limit=source.quota;
        changes.push(source);
        lines.push(person.name+' 从'+source.division.name+'调入，原席出缺');
      }else{
        lines.push(person.name+' 就任，保留已有职务');
      }
      target.next.push({char:person,characterId:String(person.id),name:person.name,
        row:{characterId:String(person.id),name:person.name,generated:true,appointedTurn:g.turn}});
    }
    const excess=target.next.length+target.anonymous-quota;
    requireState(excess<=0,'尚需安置 '+excess+' 人。请勾选卸任人员或先调出，未具名占员须保留。');
    requireState(candidate || remove.length || quota!==target.quota,'请选择任免人员或调整员额');
    const stamp=JSON.stringify([g.turn,root._tmLoadGen,lines,changes.map(c=>[
      c.division.id,c.position.id,c.quota,c.anonymous,c.holders.map(h=>[h.characterId,h.name])
    ])]);
    return {changes,lines,stamp};
  }
  function preview(g,request){
    const input=JSON.parse(JSON.stringify(request));
    const initial=plan(g,input);
    let done=false;
    return {lines:initial.lines,confirm(){
      requireState(!done,'此项任免已执行');
      const current=plan(g,input);
      requireState(current.stamp===initial.stamp,'官册已变化，请重新核对');
      const prepared=current.changes.map(change=>{
        const {division,position,next,limit,anonymous}=change;
        const rows=next.map(h=>({...h.row,name:h.name,characterId:h.characterId || undefined}));
        const count=rows.length+anonymous;
        const updated={...position,regionId:division.id,localStaffing:true,actualHolders:rows,establishedCount:limit,headCount:limit,
          unrecordedCount:anonymous,vacancyCount:Math.max(0,limit-count),
          occupancyStatus:count?'occupied':'vacant'};
        root._offSyncLegacyHolderFields(updated,g);
        return {division,updated,change};
      });
      for(const {division,updated,change} of prepared){
        if(change.existing)Object.assign(change.existing,updated);
        else g.officeTree.push({id:'local-dept:'+division.id,name:division.name,positions:[updated],subs:[]});
        division.governor=updated.holder;
        division.governorId=updated.holderId;
        if(updated.id)division.governorOffice=updated.id;
        division.officialPosition=updated.name;
      }
      done=true;
      for(const {change,updated} of prepared){
        for(const holder of change.holders){
          if(holder.char && !change.next.includes(holder) && holder.char.officialTitle===updated.name){
            holder.char.officialTitle=TM.OfficeHolderState.assignments(g,holder.char)[0]?.pos.name || '';
          }
        }
        for(const holder of change.next){
          if(holder.char && !holder.char.officialTitle)holder.char.officialTitle=updated.name;
        }
      }
      if(root.addEB)root.addEB('任免',current.lines.join('。'));
    }};
  }

  function open(regionId,office){
    const g=root.GM;
    const map=root.TMPhase8FormalBridge.map;
    const region=office && office.regionId
      ? map.getMapData().regions.find(r=>r.adminBinding===office.regionId)
      : regionId && map.findRegion(regionId);
    const id=region?.adminBinding;
    let current;
    try{
      requireState(id && map.__findLiveAdminDivision(region)?.id===id,'辖区绑定待核，暂不能任免');
      current=inspect(g,id);
      requireState(!office || current.existing===office,'官册与辖区不匹配');
    }catch(error){root.toast(error.message);return;}
    const dialog=document.createElement('dialog');
    dialog.id='local-staffing';
    dialog.style.cssText='width:min(92vw,30rem);max-height:85vh;overflow:auto;padding:1.2rem;background:var(--bg-1,#201b17);color:var(--txt,#efdfbf);border:1px solid var(--gold-400,#b89a53)';
    dialog.innerHTML=`
      <h3></h3><section>
      <label>核定员额 <input type="number" min="0" step="1" style="width:6em"></label>
      <fieldset style="margin:1em 0"><legend>在任人员 · 勾选卸任</legend></fieldset>
      <label>任命人选<select style="display:block;width:100%;margin:.5em 0 1em"></select></label>
      <label>任职方式<select style="display:block;width:100%;margin:.5em 0"></select></label>
      </section><p style="white-space:pre-line" role="status"></p>
      <div class="mem-actions"><button class="mem-btn">取消</button><button class="mem-btn approve">预览安置方案</button></div>`;
    const find=selector=>dialog.querySelector(selector);
    find('h3').textContent=current.division.name+' · '+current.position.name;
    const field=find('fieldset');
    if(!current.holders.length && !current.anonymous)field.append('出缺');
    if(current.anonymous)field.append('未具名占员 '+current.anonymous+' 人');
    for(const h of current.holders){
      const label=document.createElement('label');
      label.style.display='block';
      const check=document.createElement('input');
      check.type='checkbox';
      check.value=h.characterId;
      check.disabled=!h.char || !h.characterId;
      label.append(check,h.name || '身份待核');
      field.append(label);
    }
    const quota=find('input[type=number]');
    quota.value=current.quota;
    const [candidate,from]=dialog.querySelectorAll('select');
    candidate.add(new Option('只调整员额或卸任',''));
    for(const ch of g.chars.filter(c=>eligible(g,c))){
      candidate.add(new Option(ch.name+' · '+(ch.officialTitle || '待任')+' · '+ch.id,ch.id));
    }
    candidate.onchange=()=>{
      from.replaceChildren(new Option('保留原职，可兼任',''));
      if(!candidate.value)return;
      const ch=TM.OfficeHolderState.identity(g,candidate.value).char;
      if(!ch)return;
      const assigned=new Set(TM.OfficeHolderState.assignments(g,ch).map(a=>a.pos.regionId));
      for(const d of divisions(g)){
        if(d.id===id)continue;
        if(d.governorId===candidate.value || d.governor===ch?.name ||
           assigned.has(d.id)){
          from.add(new Option('从'+d.name+'调入',d.id));
        }
      }
    };
    candidate.onchange();
    const [cancel,submit]=dialog.querySelectorAll('button');
    let pending;
    function edit(){
      pending=null;
      find('section').hidden=false;
      find('p').textContent='';
      cancel.textContent='取消';
      submit.textContent='预览安置方案';
    }
    cancel.onclick=()=>pending?edit():dialog.close();
    submit.onclick=()=>{
      try{
        if(pending){
          pending.confirm();
          dialog.close();
          map.openRegionDossier(region);
          root.toast('任免编制已更新');
          return;
        }
        pending=preview(g,{id,quota:quota.valueAsNumber,candidate:candidate.value,from:from.value,
          remove:Array.from(field.querySelectorAll(':checked'),el=>el.value)});
        find('section').hidden=true;
        find('p').textContent=pending.lines.join('\n');
        cancel.textContent='返回修改';
        submit.textContent='确认执行';
      }catch(error){edit();find('p').textContent=error.message;}
    };
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  TM.LocalOffices={inspect,preview,open};
})(window);
