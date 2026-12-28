(function (root) {
  'use strict';

  var TM = root.TM || (root.TM = {});
  var active = null, waiting = null, sequence = 0;

  var profiles = [
    {id:'max', name:'极致', context:4096, thinking:256, limit:384, budget:120000, history:5, hint:'复杂推演，等待和耗电最高'},
    {id:'high', name:'高级', context:3072, thinking:128, limit:256, budget:90000, history:5, hint:'适合比较多种方案'},
    {id:'medium', name:'中等', context:2048, thinking:64, limit:160, budget:60000, history:3, hint:'推荐，日常直接回答，需要时深思'},
    {id:'low', name:'低档', context:1024, thinking:0, limit:96, budget:40000, history:2, hint:'简短回复，关闭深思'},
    {id:'safe', name:'保守', context:768, thinking:0, limit:64, budget:30000, history:1, hint:'只做主动问对，关闭深思与后台召勉'}
  ];
  profiles.forEach(Object.freeze);
  var pref = 'tm.android.inference.v1';
  function profile() {
    try {
      var selected = root.localStorage.getItem(pref);
      return profiles.find(function (p) {return p.id === selected;}) || profiles[2];
    } catch (_) {return profiles[2];}
  }
  function select(id) {
    var next = profiles.find(function (p) {return p.id === id;});
    if (!next) throw new RangeError('未知推理档位');
    root.localStorage.setItem(pref, id);
    if (profile() !== next) throw new Error('未能保存档位');
    if (next.id === 'safe' && active && active.mode === 2) active.stop();
  }
  if (root.document && root.Capacitor && root.Capacitor.getPlatform() === 'android') {
    root.document.addEventListener('DOMContentLoaded', function () {
      var button = root.document.getElementById('tm-profile');
      if (!button) return;
      var panel = root.document.getElementById('tm-profile-panel');
      var options = panel.querySelector('fieldset');
      profiles.forEach(function (p) {
        var label = document.createElement('label');
        var radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'strength';
        radio.value = p.id;
        label.append(radio, p.name + ' · ' + p.hint);
        var detail = document.createElement('small');
        detail.textContent = '上下文 ' + p.context + '　深思 ' + p.thinking + '　回复 ' + p.limit;
        label.appendChild(detail);
        options.appendChild(label);
      });
      function refresh() {button.textContent = '推理 · ' + profile().name;}
      refresh();
      button.hidden = false;
      button.onclick = function () {
        panel.querySelector('input[value="' + profile().id + '"]').checked = true;
        panel.showModal();
      };
      panel.querySelector('[data-apply]').onclick = function () {
        try {
          select(options.querySelector(':checked').value);
          refresh();
          panel.close();
        } catch (_) {root.alert('无法保存，请检查本机存储。');}
      };
      panel.querySelector('[data-close]').onclick = function () {panel.close();};
    });
  }

  function cancel(dialogueOnly) {
    if (waiting) waiting.stop();
    if (active && (!dialogueOnly || active.mode !== 2)) active.stop();
  }
  function cancelAll() { cancel(false); }
  if (root.addEventListener) root.addEventListener('pagehide', cancelAll);

  function available() {
    var cap = root.Capacitor;
    return !!(cap && cap.getPlatform() === 'android' && cap.isPluginAvailable('LocalInference'));
  }

  function canUseCloud(settings) {
    return !(root.TMNetwork && root.TMNetwork.blocked()) && root.navigator.onLine !== false && !!String(settings && settings.ai && settings.ai.key || '').trim();
  }

  function wantsDepth(message) {
    return /深思|详陈|细说|深度分析|详细分析|权衡利弊|详细推演/.test(message);
  }

  function useForDialogue(message, settings) {
    if (!root.Capacitor || root.Capacitor.getPlatform() !== 'android') return false;
    if (wantsDepth(message) && available()) return true;
    if (!canUseCloud(settings)) return true;
    return available() && message.length <= 120 &&
      !/谋划|战略|推演|全局|正式诏书|详细分析|多方|外交条约/.test(message);
  }

  function snippet(value, limit) {
    return String(value == null ? '' : value).replace(/[<>\r\n]/g, ' ').slice(0, limit).trim();
  }

  function spoken(value, preview, courtier) {
    // A new sentence can repeat the action prefix. Only the first code is authoritative.
    var clean = value.replace(/^\s*[0-3](?:[.、:：]\s*|\s+)(?=[\u3400-\u9fff])/, '')
      .replace(/(^|[。！？!?，,；;\s])\s*[0-3]\s*[|｜]\s*/g, '$1')
      .trim();
    if (courtier) {
      // A generated emperor's turn must never become the minister's speech or memory.
      var switchAt = clean.search(/(?:^|[。！？!?\n])\s*(?:皇帝[：:]|朕|寡人|孤王)/);
      if (switchAt >= 0) clean = clean.slice(0, switchAt ? switchAt + 1 : 0).trim();
    }
    return preview ? clean.replace(/(?:^|[\s])[0-3]$/, '') : clean;
  }

  async function complete(system, question, limit, timeout, mode, onText, courtier, config) {
    if (!available()) return '';
    var world = root.GM, turn = world && world.turn, generation = root._tmLoadGen;
    function current() {
      return root.GM === world && (!world || world.turn === turn) && root._tmLoadGen === generation;
    }
    // One worker, one bounded foreground waiter. Never queue background work.
    if (active || waiting) {
      if (mode === 2 || waiting) return '';
      var ready = await new Promise(function (resolve) {
        var deadline = setTimeout(function () { next.stop(); }, 4500);
        function finish(ok) {
          if (waiting !== next) return;
          clearTimeout(deadline);
          waiting = null;
          resolve(ok);
        }
        var next = waiting = {stop:function () {finish(false);}, start:function () {finish(true);}};
      });
      if (!ready || !current() || active) return '';
    }
    var timer, poll, reading = false, closed = false;
    var id = Date.now() + '-' + (++sequence);
    var plugin = root.Capacitor.Plugins.LocalInference;
    var stopped = new Promise(function (resolve) {
      function stop() {
        if (closed) return;
        closed = true;
        resolve('');
        try {
          if (typeof plugin.cancel === 'function') Promise.resolve(plugin.cancel({id:id})).catch(function () {});
        } catch (_) {}
      }
      active = {mode:mode, stop:stop};
      timer = setTimeout(stop, timeout);
    });
    if (onText && typeof plugin.progress === 'function') {
      poll = setInterval(async function () {
        if (reading || closed) return;
        reading = true;
        try {
          var update = await plugin.progress({id: id});
          var partial = /^[0-3]\|([^<>]+)/.exec(update.text || '');
          if (!closed && current() && partial) onText(spoken(partial[1], true, courtier));
        } catch (_) { /* Final completion is independent of preview support. */ }
        finally { reading = false; }
      }, 240);
    }
    var result = Promise.resolve().then(function () {
      if (closed || !current()) return {};
      return plugin.complete({
        id: id,
        prompt: '<|im_start|>system\n' + system + '<|im_end|>\n<|im_start|>user\n' +
          question + '<|im_end|>\n<|im_start|>assistant\n<think>\n' + (mode === 3 ? '' : '\n</think>\n\n'),
        limit: limit, context:config.context, thinking:mode === 3 ? config.thinking : 0,
        budgetMs: mode === 2 ? 3500 : config.budget,
        mode: mode
      });
    }).then(function (response) {
      if (response.mode !== mode) return '';
      return snippet(String(response.text || '').split('<|')[0], 1200);
    }).catch(function () {
      return '';
    });
    try {
      var text = await Promise.race([result, stopped]);
      return !closed && current() ? text : '';
    } finally {
      closed = true;
      clearInterval(poll);
      clearTimeout(timer);
      active = null;
      if (waiting) waiting.start();
    }
  }

  async function reply(request) {
    var config = profile();
    var person = request.character;
    var current = snippet(request.message, 400);
    // Keep context for follow-ups, omit unrelated speeches on a subject change.
    var deep = config.thinking > 0 && wantsDepth(current);
    var recent = request.history.slice(-config.history);
    var followUp = /刚才|方才|接着|继续|还有|再说|此事|那么|怎么做|为何|为什么|上次|刚刚|那|呢|他|她|它|详细|具体/.test(current);
    var related = recent.some(function (entry) {
      var prior = snippet(entry.content, 200);
      for (var i = 1; i < current.length; i++) {
        if (prior.includes(current.slice(i - 1, i + 1))) return true;
      }
      return false;
    });
    var history = (followUp || related ? recent : []).map(function (entry) {
      return (entry.role === 'player' ? '帝：' : '臣：') + snippet(entry.content, config.context <= 1024 ? 28 : deep ? 80 : 48);
    }).join('；');
    var title = snippet(person.officialTitle || person.title, 24);
    var location = snippet(person.location, 20);
    var facts = location ? [location] : [];
    ['国库', '民心', '军心'].forEach(function (key) {
      var value = request.variables && request.variables[key] && request.variables[key].value;
      if (typeof value === 'number' && Number.isFinite(value)) facts.push(key + '：' + value);
    });
    var policy = deep || /军|兵|战|守|粮|饷|税|赈|灾|民|国库|朝政|政务|后金|后清|山海关|策|谋|治|贪|官|城|敌/.test(current + history);
    var identity = [title, snippet(person.name, 16), snippet(person.personality, 22)].filter(Boolean).join('，');
    var context = policy ? facts.join('；') + ' ' + snippet(request.chronicle, deep ? 120 : 32) : location;
    var style = deep ? '权衡利弊，讲清对策与代价，可说一两百字。' :
      policy ? '用两句短话说主张和做法，不编军情。' : '闲聊只说一句家常话，二十字左右，不谈公事。';
    var courtier = !person._envoy && !person.isEnvoy && !person.isSovereign;
    var answer = await complete(
      '你是' + identity + (courtier ? '，向陛下回话，自称臣。只提建议，不代君下令。' : '，与皇帝面谈。') + style +
      '免套话旁白。编号|台词，0常1赏2责3慰。' +
      context + (history ? ' 前情：' + history : ''), current,
      policy || deep ? config.limit : Math.min(96, config.limit), config.budget + 15000, deep ? 3 : 1,
      /何职|官职|在哪里|何处|多少|几何/.test(current) ? null : request.onText, courtier, config);
    var match = /^([0-3])\|(.+)$/.exec(answer);
    if (!match || !/[\u3400-\u9fff]/.test(match[2])) return null;
    var effects = [[0, 0], [1, 0], [-1, 1], [0, -1]];
    var text = spoken(match[2], false, courtier);
    if (!/[\u3400-\u9fff]/.test(text)) return null;
    if (!/[。？！!?…」”]$/.test(text)) text += '。';
    var question = request.message;
    // Report facts owned by the current save rather than trusting generated names or amounts.
    if (title && /何职|官居何|官职.{0,4}(什么|为何)|担任什么/.test(question)) {
      text = '据现任官册，' + snippet(person.name, 16) + '现任' + title + '。';
    } else if (location && /你.{0,4}(在何处|在哪里|身在何处)/.test(question)) {
      text = '据当前行止，' + snippet(person.name, 16) + '在' + location + '。';
    } else {
      var metric = /^(?:请问|朕问[，, ]*)?(国库|民心|军心)(?:余额|数值)?(?:有)?(?:是)?(?:多少|几何)[？?。]?$/.exec(question.trim());
      var value = metric && request.variables && request.variables[metric[1]] && request.variables[metric[1]].value;
      if (metric && Number.isFinite(value)) text = '据本期账册，' + metric[1] + '为' + value + '。';
    }
    // A neutral question cannot grant a reward or reprimand on a misclassified token.
    var cues = [null, /赏|赐|赞|嘉奖|辛苦|做得好|有功|好样|甚好|干得好/,
      /罚|责|斥|失职|混账|大胆|废物|无能|问罪/, /宽心|莫怕|无妨|放心|别怕|免礼|不必担心|不怪/];
    var tag = Number(match[1]);
    var delta = cues[tag] && cues[tag].test(current) ? effects[tag] : effects[0];
    return { profile:config.name, reply: text, loyaltyDelta: delta[0], stressDelta: delta[1] };
  }

  async function council(world, playerName) {
    var config = profile();
    if (config.id === 'safe') return null;
    var turn = world.turn;
    var eligible = (world.chars || []).filter(function (ch) {
      return ch && ch.name && ch.name !== playerName && !ch.isPlayer && ch.alive !== false &&
        !ch.dead && !ch._envoy && !ch.isEnvoy && !ch.fromFaction &&
        !ch._imprisoned && !ch.imprisoned && !ch._exiled && ch.officialTitle &&
        typeof root._tmIsPlayerFactionCharLoose === 'function' && root._tmIsPlayerFactionCharLoose(ch);
    });
    var candidates = eligible.filter(function (ch) {
      return Number.isFinite(ch.loyalty) && ch.loyalty >= 15 && ch.loyalty <= 85;
    }).sort(function (a, b) { return a.loyalty - b.loyalty; }).slice(0, 2);
    if (!candidates.length) return null;

    var options = candidates.map(function (ch, i) {
      return (i + 1) + '召勉' + snippet(ch.name, 12) + '（' +
        snippet(ch.officialTitle, 18) + '，忠' + Math.round(ch.loyalty) + '）';
    });
    var choice = await complete('选一名最需勉励的大臣，只答编号。', options.join('；'),
      2, 4500, 2, null, false, config);
    if (!/^[12]$/.test(choice)) return null;
    var selected = candidates[Number(choice) - 1];
    if (root.GM !== world || world.turn !== turn || !selected || selected.dead || selected.alive === false || !world.chars.includes(selected) ||
        typeof root.adjustCharacterLoyalty !== 'function') return null;
    var reason = '本地推演·朝廷例行召勉';
    var result = root.adjustCharacterLoyalty(selected, 1, reason, {
      source: 'local-council', maxAbs: 1, ai: true, oncePerTurn: true
    });
    return result.ok && !result.skipped ? { name: selected.name, delta: result.delta } : null;
  }

  TM.localInference = { profile:profile, select:select, available: available, canUseCloud: canUseCloud,
    cancelAll:cancelAll, cancelDialogue:function () {cancel(true);},
    reply: reply, useForDialogue: useForDialogue, council: council };
})(window);
