(function(root){
  'use strict';
  const {state,random,places,live,own,log,debit,ready,clamp,requireValid:check,register}=TM.Campaign;
  const kinds={drought:'旱灾',arrears:'欠饷'};
  const closed=e=>['结案','撤销'].includes(e.phase);
  function actor(g,d){
    const persons=g.chars.filter(c=>live(g,c)&&c.officialTitle);
    return persons.find(c=>c.id===d.governorId)||
      persons.find(c=>/户部尚书|度支尚书|三司使|大司农/.test(c.officialTitle))||
      persons.find(c=>/户部|度支|财赋|尚书|知府/.test(c.officialTitle));
  }
  function army(g,e){
    return (g.armies||[]).find(a=>a.id===e.armyId&&own(g,a)&&a.soldiers>0);
  }
  function issue(g,s,kind,p,a){
    const d=p.d,key=kind+':'+d.id;
    if(s.cooldown[key]>g.turn||s.events.some(e=>!closed(e)&&e.key===key))return;
    const seed=s.seed;
    const e={key,id:key+':'+g.turn,kind,seed,start:g.turn,region:d.id,area:d.name,
      source:a?'军册 '+a.name+' 欠饷 '+a.payArrearsMonths+' 月':'地方旱情抽样 · '+p.province,
      armyId:a?.id,phase:'待核',price:100,displaced:0,rumour:random(s)<.25,level:1};
    s.events.push(e);
    log(g,d.name+'有司初报'+kinds[kind]+'，尚未核实。');
    return e;
  }
  function spawn(g,s,all){
    if(!all.length||s.events.filter(e=>!closed(e)).length>=2)return;
    if(g.turn%9===2){
      const shaanxi=all.filter(p=>/陕西/.test(p.province));
      const pool=shaanxi.length?shaanxi:all;
      issue(g,s,'drought',pool[Math.floor(random(s)*pool.length)]);
    }else if(g.turn%9===5){
      const pool=(g.armies||[]).filter(a=>a.id&&own(g,a)&&a.soldiers>0&&a.payArrearsMonths>=1&&
        all.some(p=>p.d.mapRegionId===(a.regionId||a.mapRegionId)));
      if(!pool.length)return;
      const a=pool[Math.floor(random(s)*pool.length)];
      issue(g,s,'arrears',all.find(p=>p.d.mapRegionId===(a.regionId||a.mapRegionId)),a);
    }
  }
  function plan(g,id){
    ready(g);
    const s=state(g),e=s.events.find(x=>x.id===id);
    check(e&&e.defer!==g.turn&&!closed(e)&&e.phase!=='待核'&&!e.shipment,'事件已变更或尚未核实');
    const d=places(g).find(p=>p.d.id===e.region)?.d;
    check(d,'辖区已变更');
    const c=actor(g,d),a=army(g,e);
    check(c,'暂无可承办官员');
    const relief=e.kind==='drought';
    check(relief||a?.payArrearsMonths>=1,'原军已撤或欠饷已清');
    const days=/山|高原|荒漠/.test(d.terrain)?2:1;
    check(!d.blockaded&&!d.underSiege,'运输受阻');
    const grain=relief?e.level*800:0;
    const principal=relief?e.level*300:Math.ceil(a.soldiers*.5);
    const freight=days*Math.ceil((grain+principal)*.05);
    const money=principal+freight,due=g.turn+days;
    return {id,turn:g.turn,cid:c.id,office:c.officialTitle,due,money,grain,principal,freight,
      text:d.name+' · '+c.name+'承办。拨银'+principal+'两、粮'+grain+'石，另付运费'+freight+
        '两。第'+due+'回合抵达。'+(relief?'平抑粮价，安置流民。':'补发一月军饷。')};
  }
  function send(g,quote){
    check(JSON.stringify(plan(g,quote.id))===JSON.stringify(quote),'方案已过期');
    const s=state(g),e=s.events.find(x=>x.id===quote.id);
    debit(g,e.id,quote.money,quote.grain,e.area+kinds[e.kind]);
    e.shipment=quote;e.phase='在途';log(g,quote.text);
  }
  function settle(g,s,e,d){
    const q=e.shipment,a=army(g,e);
    const receipt=s.ledger.find(l=>l.key===e.id);
    if(receipt.receipt)return;
    const officer=g.chars.find(c=>c.id===q.cid&&live(g,c)&&c.officialTitle===q.office);
    if(!officer||!d||d.blockaded||d.underSiege||(e.kind==='arrears'&&!(a?.payArrearsMonths>=1))){
      const staged={...g,guoku:JSON.parse(JSON.stringify(g.guoku))};
      const refund=root.FiscalEngine.tryAddToGuoku({gameRef:staged,amounts:{money:q.principal,grain:q.grain},sourceTag:'退运'});
      check(refund.ok,'退运未完成');
      g.guoku=staged.guoku;
      receipt.receipt='退运银'+q.principal+'两、粮'+q.grain+'石，运费已耗。承办及路况待核。';
      receipt.refund={money:q.principal,grain:q.grain};
      e.phase='撤销';
    }else{
      if(e.kind==='arrears'){
        a.payArrearsMonths=Math.max(0,a.payArrearsMonths-1);
        a.morale=clamp((a.morale??50)+5);
      }
      e.price=Math.max(100,e.price-20);e.displaced=Math.max(0,e.displaced-q.grain);
      receipt.receipt=officer.name+'签收银'+q.principal+'两、粮'+q.grain+'石，已发放。';
      e.phase='缓和';e.paid=g.turn;
    }
    receipt.arrival=g.turn;
    log(g,e.area+receipt.receipt);
  }
  function tick(g,s,enabled){
    const all=places(g);
    for(const e of s.events.filter(x=>!closed(x))){
      const d=all.find(p=>p.d.id===e.region)?.d;
      const age=g.turn-e.start;
      let change=0;
      if(e.phase==='在途'){
        if(g.turn<e.shipment.due)continue;
        settle(g,s,e,d);
        if(e.paid)change=4;
      }else if(!d){e.phase='撤销';}
      else if(e.phase==='待核'){
        e.phase=e.rumour?'结案':'核实';
        log(g,e.area+(e.rumour?'复核更正：原报失实，不予拨付。':'复核属实。'+e.source));
      }else if(e.paid||age>=7||e.phase==='缓和'){
        e.phase='结案';
      }else if(e.kind==='arrears'&&!(army(g,e)?.payArrearsMonths>=1)){
        e.phase='结案';
      }else if(age>=5||random(s)<.25){
        e.phase='缓和';e.price=Math.max(100,e.price-8);change=1;
      }else{
        if(random(s)<.55)e.level=Math.min(3,e.level+1);
        e.phase=e.level>1?'升级':'持续';
        change=-e.level;
        if(e.kind==='drought'){
          e.price+=e.level*5;
          e.displaced+=Math.min(Math.floor((d.population||0)*.001),e.level*90);
        }
        if(e.level===3&&!e.review){
          e.review={turn:g.turn,actor:d.governorId||null};
          log(g,e.area+'催办未果，移交查核。未据传言定罪。');
        }
      }
      if(d&&change){
        const before=d.minxinLocal??d.minxin??50;
        d.minxinLocal=d.minxin=clamp(before+change);
        const feedback=change<0?'百姓请急救':'民情稍定';
        const author=g.chars.find(c=>c.id===d.governorId&&live(g,c))?.name||'地方有司';
        log(g,author+'报：'+e.area+feedback+'，民心 '+before+' → '+d.minxinLocal+'。粮价指数 '+e.price+'，本案流民 '+e.displaced+'。');
      }
      if(closed(e)){
        s.cooldown[e.key]=g.turn+9;
        log(g,e.area+kinds[e.kind]+e.phase);
      }
    }
    s.events=s.events.filter(e=>!closed(e)||g.turn-e.start<30);
    if(enabled)spawn(g,s,all);
  }
  function render(g,s,ui){
    const active=s.events.filter(e=>!closed(e));
    if(!active.length)ui.note('暂无待办。旱情与军册欠饷由地方呈报，停办新案不影响在途拨款。');
    for(const e of active){
      const pending=e.phase==='待核';
      const line=e.area+' · '+kinds[e.kind]+' · '+e.phase+' · '+(pending?'仅为初报，待下回合复核':e.source+
        '，等级 '+e.level+'，粮价指数 '+e.price+'，流民 '+e.displaced);
      ui.note(line);
      if(e.shipment){ui.note(e.shipment.text);continue;}
      if(e.defer===g.turn){ui.note('已暂缓，下一回合复议。');continue;}
      if(pending)continue;
      ui.action(e.kind==='drought'?'开仓赈济':'补发军饷',()=>plan(g,e.id),p=>send(g,p));
      ui.button('暂缓一回合',()=>{ready(g);if(e.defer!==g.turn){e.defer=g.turn;log(g,e.area+'暂缓办理');}ui.refresh();});
      ui.button('请户部拟议',async()=>{
        const current=()=>ui.current()&&s.events.includes(e)&&!e.shipment;
        const response=await TM.localInference?.advise({evidence:line,current});
        if(current())ui.note(response?'本地拟议 · '+['复核','急办','调拨钱粮','会商'][response.choice]+(response.suggestion||''):'规则建议 · 核实库存与运输风险后再定。');
      });
    }
    for(const h of s.history.slice(-5))ui.note(h);
  }
  TM.Relief={issue,plan,send};
  register({id:'relief',name:'灾赈与军饷',tick,render});
})(window);
