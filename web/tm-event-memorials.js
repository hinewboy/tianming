// Source-bound reports. Only settled game records supply facts. Model prose is
// advisory and never becomes an edict, a balance change or a new event.
(function (root) {
  'use strict';
  const TM = root.TM || (root.TM = {});
  const jobs = new WeakMap();
  const list = x => Array.isArray(x) ? x : [];
  const text = x => typeof x === 'string' || typeof x === 'number' ? String(x).trim() : '';
  const visible = x => x && !x.secret && !x.hidden && !x.private && x.visible !== false &&
    !x.secretOrigin && !['secret','private','hidden'].includes(x.visibility);
  const plans = {
    battle:['复核战报与伤亡名册','急呈兵部核议边防','请核查兵粮接济','请兵户两部会商'],
    disaster:['核实灾区受损情况','急请地方先报救急所需','请核查仓储与转运','请地方与户部会商'],
    issue:['查明原委再议','提请优先审议','请核对可用人力钱粮','请相关衙门会商']
  };

  function sources(g) {
    const found = new Map();
    function add(kind,id,title,detail,raw,turn) {
      if (!id || !title || !detail) return;
      const key = JSON.stringify([kind,id]);
      const urgent = /urgent|critical|severe|极重|紧急|加急/.test(raw.priority || raw.urgency || raw.severity || '');
      found.set(key,{key,kind,title,detail,turn,urgent,author:text(raw.proposer || raw.from)});
    }
    for (const x of list(g.battleHistory).slice(-100)) {
      if (!visible(x) || !Number.isInteger(x.turn) || x.turn>g.turn || g.turn-x.turn>3) continue;
      const place = text(x.location);
      const facts = [];
      if (x.winner && x.loser) facts.push('胜方'+text(x.winner)+'，负方'+text(x.loser));
      else if (x.verdict && x.verdict!=='structured') facts.push('战果'+text(x.verdict));
      if (!x.structured) for (const [prop,label] of [['attackerLoss','攻方损失'],['defenderLoss','守方损失']]) {
        if (Number.isFinite(x[prop]) && x[prop]>=0) facts.push(label+x[prop]);
      }
      add('battle',text(x.battleId || x.id),place+'战报',facts.join('，') || text(x.report),x,x.turn);
    }
    for (const x of list(g.activeDisasters)) {
      if (!visible(x) || x.resolved || ['resolved','ended'].includes(x.status)) continue;
      const turn = x.startedTurn, area = text(x.region), type = text(x.type || x.category || x.name);
      if (!Number.isInteger(turn) || turn>g.turn || !area || !type ||
          (Number.isFinite(x.duration) && g.turn-turn>=x.duration)) continue;
      const loss = Number.isFinite(x.casualties) && x.casualties>0 ? '，伤亡'+x.casualties : '';
      add('disaster',text(x.id) || [turn,area,type],area+'灾情',area+'发生'+type+loss+(x.reason?'。'+text(x.reason):''),x,turn);
    }
    for (const x of list(g.currentIssues)) {
      if (!visible(x) || x.status!=='pending' || x.allocatedTo==='tinyi' || x.raisedTurn>g.turn) continue;
      const title = text(x.title || x.topic);
      add('issue',text(x.id),title,text(x.description || x.summary || x.detail || x.brief || x.narrative || x.text) || title,x,x.raisedTurn);
    }
    return found;
  }

  function author(g,src) {
    const title = src.kind==='battle' ? /兵部|总兵|都督/ : src.kind==='disaster' ? /户部|巡抚|布政使/ : /通政使|内阁/;
    const eligible = c=>c && c.name && c.officialTitle && !c.isPlayer && !c.dead && c.alive!==false &&
      !c._imprisoned && !c._exiled && !c.retired && !c._retired &&
      typeof root._memCanPresent==='function' && root._memCanPresent(c);
    const person = list(g.chars).find(c=>c && c.name===src.author && eligible(c)) ||
      list(g.chars).find(c=>c && title.test(c.officialTitle) && eligible(c));
    return person ? person.name : '有司';
  }

  function merge(g,base) {
    const old = new Map(list(g.memorials).filter(m=>m && m.eventKey).map(m=>[m.eventKey,m]));
    const index = new Map(list(g._eventMemorialIndex).map(e=>[e.key,e]));
    const entries = [];
    for (const src of sources(g).values()) {
      let link = index.get(src.key);
      const previous = old.get(src.key);
      if (!link) {
        g._eventMemorialSeq = (Number(g._eventMemorialSeq)||0)+1;
        link = {key:src.key,id:previous ? previous.id : 'event_mem_'+g._eventMemorialSeq,turn:src.turn ?? g.turn};
      }
      entries.push(link);
      if (previous && previous.status!=='pending' && previous.status!=='pending_review') link.closed=true;
      if (link.closed) {
        if (previous && (!previous._commitApplied || previous.turn===g.turn)) base.push(previous);
        continue;
      }
      const evidence = src.title+'。'+src.detail;
      const from = author(g,src);
      const same = previous && previous.evidence===evidence && previous.from===from;
      const m = same ? previous : {id:link.id,eventKey:src.key,eventKind:src.kind,sourceTurn:link.turn,
        title:src.title,type:'奏报',from,turn:g.turn,evidence,content:evidence,
        status:previous?.status==='pending_review'?'pending_review':'pending',
        request:plans[src.kind][0],priority:src.urgent?'urgent':'normal'};
      if (src.urgent) m.priority='urgent';
      base.push(m);
    }
    g._eventMemorialIndex = entries;
    return base;
  }

  function note(m) {
    return '第'+m.sourceTurn+'回合 · '+(m.adviceSource==='local-model'?'本地拟议':'原报待核')+' · '+m.request+
      (m.suggestion?'。'+m.suggestion:'');
  }

  async function prepare(g) {
    const ai=TM.localInference;
    if (!ai || !ai.available() || ai.profile().id==='safe' || !g.running) return;
    const turn=g.turn, generation=root._tmLoadGen;
    const old=jobs.get(g);
    if (old && old.turn===turn && old.generation===generation) return old.promise;
    const candidates=list(g.memorials).filter(m=>m && m.eventKey && m.status==='pending' && !m.adviceSource)
      .sort((a,b)=>Number(b.priority==='urgent')-Number(a.priority==='urgent') || a.sourceTurn-b.sourceTurn);
    if (!candidates.length) return;
    const session={turn,generation};
    jobs.set(g,session);
    const count=({max:3,high:2,medium:1,low:1})[ai.profile().id] || 0;
    session.promise=(async()=>{
      for (const m of candidates.slice(0,count)) {
        const current=()=>root.GM===g && g.running && g.turn===turn && root._tmLoadGen===generation &&
          jobs.get(g)===session && list(g.memorials).includes(m) && m.status==='pending' && !m._commitApplied;
        if (!current()) return;
        const answer=await ai.advise({evidence:m.evidence,current});
        if (!current() || !answer || !Number.isInteger(answer.choice) || !plans[m.eventKind][answer.choice]) return;
        const now=sources(g).get(m.eventKey);
        if (!now || now.title+'。'+now.detail!==m.evidence || author(g,now)!==m.from) continue;
        m.adviceChoice=answer.choice;
        m.request=plans[m.eventKind][answer.choice];
        m.suggestion=answer.suggestion;
        m.adviceSource='local-model';
        if (answer.choice===1) m.priority='urgent';
        // Do not replace the panel or erase a reply the player is typing.
        const el=root.document && root.document.getElementById('tm-advice-'+m.id);
        if (el) el.textContent=note(m);
      }
    })().catch(error=>{ if (TM.errors) TM.errors.captureSilent(error,'event-memorial'); });
    return session.promise;
  }
  // Only structured event choices reach the order and fiscal ledgers.
  const actions = [
    {id:'verify', title:'复核原报', cost:0, deadline:1},
    {id:'expedite', title:'加急核办', cost:0, deadline:1},
    {id:'fundraising', title:'筹饷调度', cost:1000, deadline:2},
    {id:'consult', title:'会商拟办', cost:0, deadline:2}
  ];
  const transactionKey = m => JSON.stringify(['event-order',m.eventKey,m.sourceTurn]);
  const execution = (g,m) => list(g._eventExecutions).find(r=>r.key===transactionKey(m));
  const failure = reason => ({ok:false,reason});

  function availableOfficer(c) {
    return c && c.id && c.name && c.officialTitle && !c._imprisoned && !c._exiled &&
      !c.retired && !c._retired && root._memCanPresent(c);
  }

  function candidate(g,m) {
    if (root.GM!==g || !g.running || g.busy || g._endTurnCommitPending || g._partyClassPreSubmitBusy ||
        !list(g.memorials).includes(m) || !['pending','pending_review','approved','annotated','rejected','referred','court_debate'].includes(m.status) ||
        m._commitApplied) return failure('奏疏已变化，请返回重批');
    if (execution(g,m)) return failure('此奏疏已交办');
    const faction = TM.TaxPolicy?.player(g);
    const player=TM.Player?.getCharacter(g) || list(g.chars).find(c=>c?.isPlayer);
    if (!faction?.id || !player || player.dead || player.alive===false || root._memIsIllegalPresenterName(m.from)) {
      return failure('当前无权批复此奏疏');
    }
    const src=sources(g).get(m.eventKey);
    if (!src || src.kind!==m.eventKind || src.title+'。'+src.detail!==m.evidence) {
      return failure('原报已变化，请待奏疏更新后重批');
    }
    const choice=m.adviceSource==='local-model' ? (m.adviceChoice ?? plans[src.kind].indexOf(m.request)) : 0;
    const action=actions[choice] || actions[0];
    const officers=list(g.chars).filter(c=>availableOfficer(c) && (c.factionId===faction.id ||
      (!c.factionId && (c.faction===faction.name || c.faction===faction.id || c.faction?.startsWith(faction.name+'·')))));
    const responsible=action.id==='fundraising'
      ? officers.find(c=>/户部尚书|度支尚书|三司使|大司农/.test(c.officialTitle)) ||
        officers.find(c=>/户部|度支|财赋/.test(c.officialTitle))
      : officers.find(c=>c.name===m.from) || officers.find(c=>/内阁|通政使|中书|尚书令/.test(c.officialTitle));
    if (!responsible) return failure(action.id==='fundraising'?'暂无可领命的财赋官员':'暂无可领命官员');
    return {ok:true,key:transactionKey(m),id:m.id,action,responsible:responsible.name,
      actorId:responsible.id,office:responsible.officialTitle,turn:g.turn,dueTurn:g.turn+action.deadline,
      eventKey:m.eventKey,sourceTurn:m.sourceTurn,title:src.title,evidence:m.evidence,status:m.status,
      playerId:player.id || player.name,factionId:faction.id,generation:root._tmLoadGen};
  }

  function execute(g,m,preview,reply) {
    if (root.GM!==g) return failure('存档已切换，请在当前存档重批');
    const prior=execution(g,m);
    if (prior) return {ok:true,duplicate:true,record:prior};
    const current=candidate(g,m);
    if (!current.ok) return current;
    if (JSON.stringify(current)!==JSON.stringify(preview)) return failure('批复条件已变化，请重新核对后批复');

    const {action}=current;
    const fiscal=root.FiscalEngine;
    const orders=TM.ImperialOrders;
    if (!orders?.create || (action.cost && !fiscal?.trySpendFromGuoku)) return failure('交办系统尚未就绪');
    // Prepare the debit on a copy. A refused order never publishes the debit.
    let staged;
    if (action.cost) {
      staged={...g,guoku:JSON.parse(JSON.stringify(g.guoku || {}))};
      const debit=fiscal.trySpendFromGuoku({gameRef:staged,amounts:{money:action.cost},
        sinkTag:'筹饷调度 '+current.key});
      if (!debit.ok) return failure(debit.resource==='money'?'国库余额不足，未扣款':'国库结算未完成，请重批');
    }
    const taskText=current.title+'：'+(action.cost
      ? '筹措钱粮、核对可调拨饷源并呈报明细。国库已支付办理经费'+action.cost+'两。'
      : plans[m.eventKind][actions.indexOf(action)]+'，具奏回报。');
    const result=orders.create(g,current.actorId,taskText,{
      deadline:action.deadline,sourceId:current.key,sourceType:'event-memorial',
      category:action.cost?'finance':'query'
    });
    if (!result.ok) return failure(result.reason || '交办失败，请重批');
    const record={key:current.key,eventKey:m.eventKey,sourceTurn:m.sourceTurn,memorialId:m.id,
      title:current.title,action:action.id,actionTitle:action.title,taskId:result.task.id,
      actorId:current.actorId,factionId:current.factionId,responsible:current.responsible,office:current.office,
      cost:action.cost,turn:g.turn,dueTurn:current.dueTurn,status:'assigned'};
    if (action.cost) g.guoku=staged.guoku;
    root._stageMemorialDecision(m,'approved',reply);
    g._eventExecutions=list(g._eventExecutions).concat(record);
    return {ok:true,record};
  }

  function confirm(g,m,reply) {
    const preview=candidate(g,m);
    if (!preview.ok) { root.toast(preview.reason); return; }
    const document=root.document;
    const existing=document.getElementById('tm-event-order');
    if (existing) return;
    const dialog=document.createElement('dialog');
    dialog.id='tm-event-order';
    dialog.className='mem-card';
    dialog.style.cssText='width:min(90vw,32rem);max-height:80vh;margin:auto;color:var(--txt);background:var(--bg-1);';
    dialog.setAttribute('aria-labelledby','tm-event-order-title');
    dialog.innerHTML='<h2 id="tm-event-order-title"></h2><p></p><p></p><p></p><div class="mem-actions">'+
      '<button class="mem-btn" type="button">取消</button><button class="mem-btn approve" type="button">确认交办</button></div>';
    dialog.querySelector('h2').textContent=preview.action.title+' · '+preview.title;
    const fields=dialog.querySelectorAll('p');
    fields[0].textContent='承办人 '+preview.responsible+'（'+preview.office+'）';
    fields[1].textContent='国库支出 '+preview.action.cost.toLocaleString('zh-CN')+' 两';
    fields[2].textContent='限第 '+preview.dueTurn+' 回合复命';
    const [cancel,submit]=dialog.querySelectorAll('button');
    cancel.onclick=()=>dialog.close();
    submit.onclick=()=>{
      if (!dialog.open) return;
      submit.disabled=true;
      const result=execute(g,m,preview,reply);
      dialog.close();
      if (result.ok) root.renderMemorials(true);
      root.toast(result.ok?'已准奏并交办':result.reason);
    };
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  }

  TM.eventMemorials={sources,merge,prepare,note,execution,candidate,execute,confirm};
})(window);
