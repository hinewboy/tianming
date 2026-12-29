// Court dossiers. Private notes never go to the public event log or model context.
(function(root){
  'use strict';
  const {state,live,places,ready,log,register,requireValid:check}=TM.Campaign;
  const chief=/吏部|中书|内阁|尚书|参知政事/;
  const censor=/御史|给事中|谏议|谏官/;
  const scholar=/礼部|翰林|学士/;
  function court(g){
    const s=state(g);
    return s.court||(s.court={serial:0,cases:[],notes:[],exams:[],edges:[]});
  }
  function person(g,id){
    const people=g.chars.filter(c=>c.id===id);
    return people.length===1?people[0]:null;
  }
  const ruler=g=>g.chars.find(c=>c.isPlayer)?.id;
  const serving=(g,c)=>live(g,c)&&c.officialTitle&&!/已罢|致仕|告归|在籍|免职|罢归/.test(c.officialTitle);
  const palace=(g,c)=>live(g,c)&&!!(root._wdIsPlayerConsort?.(c)||
    c.royalRelation==='emperor_family'&&/皇后|贵妃|妃|嫔/.test(c.officialTitle));
  const civil=(g,c)=>serving(g,c)&&!c.isRoyal&&!palace(g,c)&&
    !/太监|宦官|夫人|内侍|厂公|选侍|女官|宫人|禁锢|在野/.test(c.officialTitle);
  function link(g,a,b){
    const rel=g.chars.filter(c=>c.name===b.name).length===1?a.relations?.[b.name]:null;
    const region=c=>String(c.birthplace||'').split(/[·（(]/)[0].trim();
    const affinity=rel?.affinity??0;
    const reason=[];
    if(region(a)&&region(a)===region(b))reason.push('同乡 · '+region(a));
    if(a.party&&a.party===b.party)reason.push('同派 · '+a.party);
    if(affinity>=60)reason.push('旧交 · 亲近 '+affinity);
    if((rel?.hostility||0)>=50)reason.push('嫌隙 · 敌意 '+rel.hostility);
    return {from:a.id,to:b.id,turn:g.turn,source:'人物籍贯、派属及关系记录',reason,affinity,
      factions:[a.party||'',b.party||''],trust:rel?.trust??null,hostility:rel?.hostility??0};
  }
  function leave(g,type,ids,body,ref,ttl){
    const c=court(g);
    const n={id:++c.serial,type,turn:g.turn,ref,participants:[...new Set(ids)],body,
      path:ids.slice(),confidence:type==='传闻'?35:100,expires:ttl?g.turn+ttl:null};
    c.notes.push(n);
    return n;
  }
  function read(g,id){
    const ch=person(g,id);
    if(!ch||!(id===ruler(g)||live(g,ch)))return [];
    return court(g).notes.filter(n=>n.participants.includes(id)&&(!n.expires||g.turn<n.expires))
      .map(n=>({...n,path:n.path.slice(),participants:n.participants.slice()}));
  }
  function nominate(g){
    const c=court(g);
    const pool=g.chars.filter(x=>civil(g,x));
    const sponsors=pool.filter(x=>chief.test(x.officialTitle));
    if(!sponsors.length)return;
    const a=sponsors[Math.floor(g.turn/6)%sponsors.length];
    const candidates=pool.filter(x=>x!==a&&!c.cases.some(y=>y.target===x.id&&g.turn-y.turn<18))
      .map(x=>({x,l:link(g,a,x)}))
      .filter(({l})=>l.reason.length&&l.hostility<50)
      .sort((u,v)=>v.l.reason.length-u.l.reason.length||(v.x.administration||0)-(u.x.administration||0));
    if(!candidates.length)return;
    const {x:b,l}=candidates[0];
    const other=pool.filter(x=>x!==a&&x!==b);
    const critic=other.find(x=>censor.test(x.officialTitle)&&x.party&&x.party!==a.party)||other.find(x=>censor.test(x.officialTitle));
    const ally=other.find(x=>x!==critic&&x.party&&x.party===a.party);
    const ref='nomination:'+g.turn+':'+b.id;
    const entry={ref,turn:g.turn,sponsor:a.id,target:b.id,critic:critic?.id,ally:ally?.id,
      names:{sponsor:a.name,target:b.name,critic:critic?.name,ally:ally?.name},
      evidence:l,status:'待复核',office:b.officialTitle};
    c.cases.push(entry);
    c.edges.push({...l,ref,interest:'举荐'});
    if(critic){
      const facts=l.reason.filter(x=>/同乡|同派/.test(x));
      if(facts.length)entry.charge={by:critic.id,target:a.id,turn:g.turn,ref,
        facts,claim:'请核举荐人应否回避',status:'待查'};
      c.edges.push({...link(g,critic,a),ref,interest:'监察'});
      leave(g,'传闻',[critic.id,ruler(g)],'有人疑举荐有私，尚无定论。',ref,4);
    }
    log(g,a.name+'举荐'+b.name+'，交付复核。');
  }
  function review(g,ref){
    ready(g);
    const row=court(g).cases.find(x=>x.ref===ref);
    check(row?.status==='待复核','此案已处理');
    const a=person(g,row.sponsor),b=person(g,row.target);
    check(serving(g,a)&&serving(g,b),'当事人已不在任');
    const now=link(g,a,b);
    const files=state(g).events.filter(e=>e.review?.actor===b.id).map(e=>e.id);
    return {ref,turn:g.turn,now,files,office:b.officialTitle,
      text:'核对'+b.name+'现职 '+b.officialTitle+'。当前关系：'+(now.reason.join('，')||'未见关联')+
        '。关联催办记录 '+files.length+' 条。只登记复核结果，不据此定罪或授官。'};
  }
  function decide(g,plan){
    check(JSON.stringify(review(g,plan.ref))===JSON.stringify(plan),'人事或证据变化');
    const row=court(g).cases.find(x=>x.ref===plan.ref);
    row.status=plan.files.length?'转查原案':'已核履历';row.checked=plan;
    if(row.charge)row.charge.status=plan.files.length?'移审':'证据不足，存查';
    log(g,row.names.target+'举荐案 · '+row.status);
  }
  function examPlan(g){
    ready(g);
    const exam=[root.P?.keju?.currentExam,root.P?.keju?.currentEnke].find(x=>x?.dianshiResults?.length);
    const active=exam?.dianshiResults?.length>0;
    const examiner=active?person(g,exam.chiefExaminerId):g.chars.find(x=>serving(g,x)&&scholar.test(x.officialTitle));
    check(serving(g,examiner),'暂缺可核实的主考');
    check(!active||exam.id,'缺科举场次编号');
    const ref=active?'exam:'+exam.id:'trial:'+Math.floor(g.turn/6);
    check(!court(g).exams.some(x=>x.ref===ref),'本轮已评');
    const papers=active?exam.dianshiResults.slice(0,3).map((x,i)=>({name:x.name,score:x.score,rank:x.rank??i+1})):
      g.chars.filter(x=>civil(g,x)&&x!==examiner&&Number.isFinite(x.intelligence)&&Number.isFinite(x.administration))
        .slice(0,3).map(x=>({name:x.name,score:Math.round(.6*x.intelligence+.4*x.administration)}))
        .sort((a,b)=>b.score-a.score);
    check(papers.length&&papers.every(x=>x.name&&Number.isFinite(x.score)),'尚无可核实分数');
    return {ref,turn:g.turn,id:examiner.id,office:examiner.officialTitle,party:examiner.party||'',papers,
      text:examiner.name+'主评 · '+(active?'本届殿试 · 沿用原卷成绩':'馆阁试评 · 智识六成、行政四成，不入正式榜')+'。只作评议，不改分。'};
  }
  function examine(g,q){
    check(JSON.stringify(examPlan(g))===JSON.stringify(q),'试卷或考官已变');
    const c=court(g),examiner=person(g,q.id);
    c.exams.push(q);
    const top=q.papers.reduce((best,p)=>p.score>best.score?p:best);
    leave(g,'考官私评',[q.id,ruler(g)],examiner.name+'评：'+top.name+'卷分最高，'+
      (top.score>=80?'可再问治事之务。':'尚须复试，不宜遽授实职。'),q.ref);
    log(g,q.text);
  }
  function audience(g,id,topic){
    ready(g);
    const c=court(g),ch=person(g,id);
    check(palace(g,ch),'已不能召见');
    check(!c.notes.some(x=>x.type==='内廷密谈'&&x.turn===g.turn),'本回合已密谈');
    const reply={节用:'内廷可先核用度，以身作则。',家学:'愿先择师，再考所学。'};
    check(Object.hasOwn(reply,topic),'无此议题');
    leave(g,'内廷密谈',[ruler(g),id],topic+' · '+ch.name+'：'+reply[topic],'audience:'+g.turn);
  }
  function tick(g,s,enabled){
    const c=court(g);
    for(const row of c.cases.filter(x=>x.status==='待复核')){
      if(!serving(g,person(g,row.sponsor))||!serving(g,person(g,row.target)))row.status='当事人离任';
      else if(g.turn-row.turn>=12)row.status='存查';
    }
    if(enabled&&g.turn%6===2)nominate(g);
    c.notes=c.notes.filter(n=>!n.expires||n.expires>g.turn);
  }
  function render(g,s,ui){
    const c=court(g);
    ui.note('公议 · 举荐与弹劾');
    if(!c.cases.length)ui.note('尚无举荐。每六回合择一案，无据不发。');
    for(const row of c.cases.slice(-4).reverse()){
      const n=row.names;
      ui.note('第'+row.turn+'回合 · '+n.sponsor+'荐'+n.target+'（'+row.office+'）'+(n.ally?'，'+n.ally+'附议':'')+' · '+row.status);
      ui.note('原始依据：'+row.evidence.source+' · '+row.evidence.reason.join('，'));
      if(row.charge)ui.note(n.critic+'弹劾 · '+row.charge.claim+'。据 '+row.charge.facts.join('，')+' · '+row.charge.status);
      else if(row.critic)ui.note(n.critic+'请查举荐回避。异议不作定罪依据。');
      if(row.checked)ui.note(row.checked.text+' '+row.checked.files.join('、'));
      if(row.status==='待复核')ui.action('复核证据',()=>review(g,row.ref),q=>decide(g,q));
      if(row.status==='已核履历'&&civil(g,person(g,row.target))){
        const select=ui.el('select','');select.style.cssText='max-width:100%;min-height:44px';
        for(const {d} of places(g))select.add(new Option(d.name,d.mapRegionId));
        ui.button('转任免预览',()=>{
          ready(g);check(serving(g,person(g,row.target)),'人选已变化');
          TM.LocalOffices.open(select.value,null,row.target);
        });
      }
    }
    ui.note('评卷 · 已有殿试结果优先，否则开馆阁试评。');
    ui.action('请考官评卷',()=>examPlan(g),q=>examine(g,q));
    for(const x of c.exams.slice(-2))ui.note(x.text+' '+x.papers.map(p=>p.name+' '+p.score).join('，'));
    const inner=g.chars.filter(x=>palace(g,x));
    if(inner.length){
      ui.note('内廷 · 每回合一次，只在双方私录中留存。');
      const select=ui.el('select','');select.style.minHeight='44px';
      for(const x of inner)select.add(new Option(x.name,x.id));
      for(const topic of ['节用','家学'])ui.button(topic,()=>{audience(g,select.value,topic);ui.refresh();});
    }
    const records=ui.el('details','');ui.el('summary','御览私录',records);
    records.ontoggle=()=>{
      if(!records.open||!ui.current()||records.childElementCount>1)return;
      for(const n of read(g,ruler(g)).slice(-8).reverse())
        ui.el('p','第'+n.turn+'回合 · '+n.type+' · '+n.body+' 来源 '+n.ref+' · 可信度 '+n.confidence+(n.expires?' · 第'+n.expires+'回合失效':''),records);
    };
  }
  TM.CourtRecords={read,review,decide,examine,examPlan,audience,link};
  register({id:'court',name:'人事与内廷',tick,render});
})(window);
