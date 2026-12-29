// One theatre. Intelligence is a dated observation, never a live enemy roster.
(function(root){
  'use strict';
  const {state,own,log,debit,ready,clamp,requireValid:check,register}=TM.Campaign;
  const routeIds=['ming-28-p01','ming-28-p02','ming-28-p06','ming-28-p05','ming-28-p04','ming-28-p03'];
  const actions={guard:'守备',scout:'侦察',march:'调兵'};
  const regionOf=a=>a.regionId||a.mapRegionId;
  function front(g){
    const s=state(g);
    return s.front||(s.front={orders:[],intel:[],treaties:[],used:{},proposals:[]});
  }
  function scene(g){
    const regions=g.mapData?.regions||[];
    const route=routeIds.map(id=>regions.find(r=>r.id===id));
    const p=TM.TaxPolicy.player(g);
    const foe=g.facs.find(f=>f.name==='后金');
    const target=regions.find(r=>r.id==='ming-27-p08');
    if(g.sid!=='sc-tianqi7-1627'||!foe||!p||p.id===foe.id||route.some(r=>!r)||!target)return null;
    const troops=g.armies.filter(a=>a.id&&own(g,a)&&!a.destroyed&&routeIds.includes(regionOf(a)));
    return {route,p,foe,target,troops};
  }
  function facts(g){
    const sc=scene(g);
    if(!sc)return null;
    const f=front(g);
    const report=f.intel.filter(x=>x.turn<=g.turn&&g.turn<x.expires).at(-1);
    return {turn:g.turn,stock:g.guoku?.ledgers?.grain?.stock??g.guoku?.grain,
      forces:sc.troops.map(a=>({id:a.id,name:a.name,soldiers:a.soldiers,region:regionOf(a),state:a.state})),
      terrain:sc.route.map(r=>({id:r.id,name:r.name,terrain:r.terrain})),
      estimate:report?{...report}:null};
  }
  // Model output selects a recommendation only. Render numbers from the dated snapshot.
  function advice(snapshot,pick){
    const orders=['核实哨报','加固守备','核对军粮','召集边臣会商'];
    check(Number.isInteger(pick)&&pick>=0&&pick<orders.length,'拟议无效');
    const count=snapshot.forces.reduce((n,x)=>n+(Number.isSafeInteger(x.soldiers)?x.soldiers:0),0);
    return '第'+snapshot.turn+'回合军册 · 沿线共 '+count+' 人。'+
      (snapshot.estimate?snapshot.estimate.label+'（第'+snapshot.estimate.turn+'回合哨报）':'敌兵未知。')+
      ' 建议：'+orders[pick];
  }
  function forecast(g,id,kind,to){
    ready(g);
    const sc=scene(g),f=front(g);
    check(sc&&Object.hasOwn(actions,kind),'当前无此军令');
    const a=sc.troops.find(x=>x.id===id);
    check(a&&Number.isSafeInteger(a.soldiers)&&a.soldiers>0,'无可用兵源');
    check(a.state==='garrison'&&!a.destination&&!a._frontOrder&&f.used[id]!==g.turn&&
      !(g.marchOrders||[]).some(o=>o.armyId===id&&o.status==='marching'),'该军已奉令或在途');
    check(a.commandChain?.mode!=='receipt','须经原军令回执办理');
    const start=routeIds.indexOf(regionOf(a));
    const end=kind==='march'?routeIds.indexOf(to):start;
    check(end>=0&&(kind!=='march'||start!==end),'目的地不在防线或已驻此处');
    const path=sc.route.slice(Math.min(start,end),Math.max(start,end)+1);
    if(start>end)path.reverse();
    check(path.every((r,i)=>own(g,r)&&!r.blockaded&&(!i||path[i-1].neighbors.includes(r.id))),'道路中断或非本方辖区');
    if(kind==='scout'){
      check([sc.foe.id,sc.foe.name].includes(sc.target.currentOwnerKey||sc.target.factionId)&&
        path[0].neighbors.includes(sc.target.id),'须由与小凌河东相邻的据点派哨');
      check(!root.WarWeightSystem.hasTruce(sc.p,sc.foe,g),'停战期内不得越界侦察');
    }
    const turns=Math.max(1,path.length-1);
    const grain=Math.ceil(a.soldiers*(kind==='march'?.03:kind==='guard'?.01:.002)*turns);
    const key=['front',a.id,g.turn].join(':');
    const names=path.map(r=>r.name).join(' → ');
    return {id,kind,to:routeIds[end],path:path.map(r=>r.id),turn:g.turn,turns,grain,key,soldiers:a.soldiers,
      text:a.name+' '+a.soldiers+' 人 · '+actions[kind]+' · '+names+'，用粮 '+grain+' 石。'+
        (kind==='march'?'每回合一段，第 '+(g.turn+turns)+' 回合抵达。':'下回合复报。')};
  }
  function command(g,q){
    check(JSON.stringify(forecast(g,q.id,q.kind,q.to))===JSON.stringify(q),'军情变化，请重新核对');
    const a=scene(g).troops.find(x=>x.id===q.id),f=front(g);
    debit(g,q.key,0,q.grain,actions[q.kind]+' · '+a.name);
    f.used[a.id]=g.turn;
    a._frontOrder=q.key;
    if(q.kind==='march')a.state='marching';
    f.orders.push({...q,index:0,started:g.turn});
    log(g,q.text);
  }
  function finish(g,f,o,a,line){
    if(a?._frontOrder===o.key){
      delete a._frontOrder;
      if(a.state==='marching'&&!a.destination)a.state='garrison';
    }
    const receipt=state(g).ledger.find(x=>x.key===o.key);
    if(receipt)receipt.receipt=line;
    o.done=true;log(g,line);
  }
  function advance(g,sc,f,o){
    if(o.started>=g.turn||o.done)return;
    const a=g.armies.find(x=>x.id===o.id);
    const cancel=()=>finish(g,f,o,a,'军令中止 · '+o.key+'，已发军粮留军。');
    if(!sc||!a||a._frontOrder!==o.key||!own(g,a)||a.destroyed||!(a.soldiers>0)||a.destination||
       regionOf(a)!==o.path[o.index]||a.state!==(o.kind==='march'?'marching':'garrison'))return cancel();
    const here=sc.route.find(r=>r.id===regionOf(a));
    if(!here||!own(g,here))return cancel();
    if(o.kind==='march'){
      const next=sc.route.find(r=>r.id===o.path[o.index+1]);
      if(!next||!own(g,next)||next.blockaded||!here.neighbors.includes(next.id))return cancel();
      a.location=a.garrison=a.garrisonRegionName=next.name;
      a.regionId=a.mapRegionId=a.garrisonRegionId=next.id;
      o.index++;
      if(next.id===o.to){
        a._arrivedTurn=g.turn;
        finish(g,f,o,a,a.name+'抵达'+next.name);
      }else log(g,a.name+'行至'+next.name);
    }else if(o.kind==='guard'){
      a.morale=clamp((a.morale??50)+3);a._morale=a.morale;
      finish(g,f,o,a,a.name+'修缮营垒，军心 '+a.morale);
    }else{
      if(root.WarWeightSystem.hasTruce(sc.p,sc.foe,g)||!here.neighbors.includes(sc.target.id)||
         ![sc.foe.id,sc.foe.name].includes(sc.target.currentOwnerKey||sc.target.factionId))return cancel();
      const seen=g.armies.filter(x=>regionOf(x)===sc.target.id&&x.factionId===sc.foe.id&&
        !x.hidden&&!x.secret&&!x.private&&!x.destroyed&&x.visible!==false&&
        !['hidden','secret','private'].includes(x.visibility)&&Number.isSafeInteger(x.soldiers)&&x.soldiers>0);
      const count=seen.reduce((n,x)=>n+x.soldiers,0);
      const label=count?'可见部伍约 '+Math.max(100,Math.round(count/100)*100)+' 人':'未辨明兵数';
      f.intel.push({label,region:sc.target.id,turn:g.turn,expires:g.turn+3,source:a.name+'哨探'});
      finish(g,f,o,a,sc.target.name+' · '+label+'，三回合内有效。');
    }
  }
  function diplomacy(g,kind){
    ready(g);
    const sc=scene(g),f=front(g);
    check(sc,'非本防区');
    const {p,foe}=sc;
    const truce=f.treaties.find(x=>x.active);
    const pending=f.proposals.find(x=>x.status==='候复');
    const relation=g.factionRelations.find(r=>r.from===p.name&&r.to===foe.name);
    check(relation,'两国关系不明');
    const active=root.WarWeightSystem.hasTruce(p,foe,g);
    if(kind==='break'){
      check(active&&truce,'无可解除的约定');
      return {kind,turn:g.turn,id:truce.id,text:'撕毁停战约定，双方关系下降 20，恢复交战。'};
    }
    check(!active&&!pending&&!f.proposals.some(x=>x.status==='允议')&&!truce&&f.lastTalk!==g.turn&&relation.type==='war','须处于交战状态且无在途国书');
    check(kind==='offer'||kind==='trade','未知条件');
    const money=kind==='trade'?3000:0;
    return {kind,money,turn:g.turn,foe:foe.id,text:'遣使向'+foe.name+'提出停战六回合，'+
      (money?'若议成付互市礼银 3000 两。':'不付银。')+'下回合答复，成交须另行确认。'};
  }
  function relations(g,sc,type,delta,desc){
    if(root.setFactionRelation)root.setFactionRelation(sc.p.name,sc.foe.name,{type,delta,desc});
    else for(const r of g.factionRelations){
      if(r.from===sc.p.name&&r.to===sc.foe.name){r.type=type;r.value=clamp(r.value+delta,-100,100);r.desc=desc;}
    }
  }
  function propose(g,q){
    check(JSON.stringify(diplomacy(g,q.kind))===JSON.stringify(q),'国书条件有变');
    const sc=scene(g),f=front(g);
    f.lastTalk=g.turn;
    if(q.kind==='break'){
      const t=f.treaties.find(x=>x.id===q.id);
      const system=root.WarWeightSystem;
      const keys=system._pairKeys(sc.p,sc.foe,g);
      const truces=system._state(g).truces;
      check(truces[keys.primary]===t.until,'另有停战约定，请核实');
      delete truces[keys.primary];delete truces[keys.legacy];
      t.active=false;t.broken=g.turn;
      const mirror=g.treaties.find(x=>x.id===t.id);
      if(mirror)mirror.active=false;
      relations(g,sc,'war',-20,'毁约复战');
    }else f.proposals.push({...q,status:'候复',id:'peace:'+g.turn});
    log(g,q.text);
  }
  function terms(g,id){
    ready(g);
    const sc=scene(g),f=front(g),q=f.proposals.find(x=>x.id===id);
    check(sc&&q?.status==='允议'&&q.foe===sc.foe.id&&q.expires>g.turn&&!root.WarWeightSystem.hasTruce(sc.p,sc.foe,g)&&
      g.factionRelations.some(r=>r.from===sc.p.name&&r.to===sc.foe.name&&r.type==='war'),'国书过期或形势已变');
    return {id,turn:g.turn,money:q.money,until:g.turn+6,text:'缔约至第 '+(g.turn+6)+' 回合开始，支付 '+q.money+' 两。期满不自动开战。'};
  }
  function sign(g,q){
    check(JSON.stringify(terms(g,q.id))===JSON.stringify(q),'条款已变化');
    const sc=scene(g),f=front(g),{p,foe}=sc;
    const entry=debit(g,q.id,q.money,0,'停战议定');
    root.WarWeightSystem.addTruce(p,foe,6,g);
    g.activeWars=(g.activeWars||[]).filter(w=>!([p.name,foe.name].includes(w.attacker)&&[p.name,foe.name].includes(w.defender)));
    (g.treaties||=[]).push({id:q.id,type:'truce',typeName:'停战',parties:[p.name,foe.name],
      startTurn:g.turn,durationTurns:6,expiryTurn:q.until,active:true,terms:{money:q.money}});
    f.treaties.push({...q,active:true});
    f.proposals.find(x=>x.id===q.id).status='议定';
    relations(g,sc,'truce',10,'两国停战');
    entry.receipt='国书交换完毕';log(g,q.text);
  }
  function tick(g,s){
    if(!s.front)return;
    const sc=scene(g),f=front(g);
    for(const o of f.orders)advance(g,sc,f,o);
    f.orders=f.orders.filter(o=>!o.done);
    if(!sc)return;
    for(const q of f.proposals){
      if(q.status==='候复'&&g.turn>q.turn){
        const relation=g.factionRelations.find(r=>r.from===sc.p.name&&r.to===sc.foe.name);
        const agree=q.money>0||relation?.value>=-50;
        q.status=agree?'允议':'拒绝';q.expires=g.turn+2;
        log(g,sc.foe.name+(agree?'使臣愿暂罢兵，候御准。':'使臣认为边市无利，拒绝停战。'));
      }
      if(q.status==='允议'&&g.turn>=q.expires)q.status='过期';
    }
    for(const t of f.treaties.filter(t=>t.active)){
      if(g.turn<t.until&&root.WarWeightSystem.hasTruce(sc.p,sc.foe,g))continue;
      t.active=false;
      const mirror=g.treaties?.find(x=>x.id===t.id);
      if(mirror)mirror.active=false;
      if(g.factionRelations.some(r=>r.from===sc.p.name&&r.to===sc.foe.name&&r.type==='truce'))
        relations(g,sc,'neutral',0,'停战期满');
      log(g,'两国停战结束，请复核边情。');
    }
  }
  function render(g,s,ui){
    const sc=scene(g);
    if(!sc){ui.note('本次边防推演限天启七年关宁防线。');return;}
    const f=front(g),snapshot=facts(g);
    ui.note('关宁防线 · 第'+g.turn+'回合 · 库粮 '+Math.floor(snapshot.stock||0)+' 石');
    ui.note(snapshot.terrain.map(x=>x.name+'（'+x.terrain+'）').join(' → '));
    const intel=snapshot.estimate;
    ui.note('小凌河东 · '+(intel?intel.label+' · '+intel.source+' 第'+intel.turn+'回合':'敌兵未知，须派哨'));
    for(const o of f.orders)ui.note(o.text+' 进度 '+o.index+'/'+o.turns);
    if(!s.disabled.front){
      ui.button('请兵部拟议',async()=>{
        const current=()=>ui.current()&&JSON.stringify(facts(g))===JSON.stringify(snapshot);
        const result=await TM.localInference?.advise({current,evidence:'关宁防线：'+JSON.stringify(snapshot)});
        if(current())ui.note((result?'本地拟议 · ':'规则建议 · ')+advice(snapshot,result?.choice??0));
      });
      for(const a of sc.troops){
        const r=sc.route.find(x=>x.id===regionOf(a));
        ui.note(a.name+' · '+a.soldiers+' 人 · '+r.name);
        if(a._frontOrder||a.state!=='garrison')continue;
        const order=(label,k,to)=>ui.action(label,()=>forecast(g,a.id,k,to),q=>command(g,q));
        order('守备','guard');
        if(r.neighbors.includes(sc.target.id))order('侦察','scout');
        const select=ui.el('select','');select.style.minHeight='44px';
        for(const d of sc.route.filter(x=>x.id!==r.id))select.add(new Option(d.name,d.id));
        ui.action('调兵',()=>forecast(g,a.id,'march',select.value),q=>command(g,q));
      }
      ui.note('对后金国书 · '+(f.proposals.at(-1)?.status||'未遣使'));
      const treaty=f.treaties.find(t=>t.active);
      if(treaty)ui.note('停战至第 '+treaty.until+' 回合');
      for(const [k,label] of treaty?[['break','毁约']]:[['offer','议和'],['trade','以互市议和']])
        ui.action(label,()=>diplomacy(g,k),q=>propose(g,q));
      for(const q of f.proposals.filter(x=>x.status==='允议'))ui.action('核准国书',()=>terms(g,q.id),p=>sign(g,p));
    }
    for(const line of s.history.slice(-4))ui.note(line);
  }
  TM.Frontier={facts,advice,forecast,command,diplomacy,propose,terms,sign};
  register({id:'front',name:'关宁军务',tick,render});
})(window);
