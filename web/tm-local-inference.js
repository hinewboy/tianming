(function (root) {
  'use strict';

  var TM = root.TM || (root.TM = {});
  var busy = false;

  function available() {
    var cap = root.Capacitor;
    return !!(cap && cap.getPlatform() === 'android' && cap.isPluginAvailable('LocalInference'));
  }

  function canUseCloud(settings) {
    return root.navigator.onLine !== false && !!String(settings && settings.ai && settings.ai.key || '').trim();
  }

  function useForDialogue(message, settings) {
    if (!root.Capacitor || root.Capacitor.getPlatform() !== 'android') return false;
    if (!canUseCloud(settings)) return true;
    return available() && message.length <= 120 &&
      !/谋划|战略|推演|全局|正式诏书|详细分析|多方|外交条约/.test(message);
  }

  function snippet(value, limit) {
    return String(value == null ? '' : value).replace(/[<>\r\n]/g, ' ').slice(0, limit).trim();
  }

  async function complete(system, question, limit, timeout, mode) {
    if (!available() || busy) return '';
    busy = true;
    var timer;
    var result = Promise.resolve().then(function () {
      return root.Capacitor.Plugins.LocalInference.complete({
        prompt: '<|im_start|>system\n' + system + '<|im_end|>\n<|im_start|>user\n' +
          question + '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
        limit: limit,
        budgetMs: Math.min(timeout, 25000),
        mode: mode
      });
    }).then(function (response) {
      if (response.mode !== mode) return '';
      return snippet(String(response.text || '').split('<|')[0], 240);
    }).catch(function () {
      return '';
    }).finally(function () {
      busy = false;
    });
    try {
      return await Promise.race([result, new Promise(function (resolve) {
        timer = setTimeout(function () { resolve(''); }, timeout);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function reply(request) {
    var person = request.character;
    var history = request.history.slice(-3).map(function (entry) {
      return (entry.role === 'player' ? '帝：' : '臣：') + snippet(entry.content, 34);
    }).join('；');
    var title = snippet(person.officialTitle || person.title, 24);
    var location = snippet(person.location, 20);
    var facts = [
      '官职：' + (title || '未载'),
      '所在：' + (location || '未载'),
      '性情：' + snippet(person.personality || '未载', 22)
    ];
    ['国库', '民心', '军心'].forEach(function (key) {
      var value = request.variables && request.variables[key] && request.variables[key].value;
      if (typeof value === 'number' && Number.isFinite(value)) facts.push(key + '：' + value);
    });
    var answer = await complete(
      '扮演朝臣' + snippet(person.name, 16) +
      '。按身份和性情回应，可陈见解或建议。格式：语气编号|台词。0平常、1嘉许、2责斥、3宽慰。',
      facts.join('；') + '。史记：' + snippet(request.chronicle, 44) +
      '。前情：' + history + '。皇帝问：' + snippet(request.message, 100),
      64, 40000, 1);
    var match = /^([0-3])\|(.+)$/.exec(answer);
    if (!match || !/[\u3400-\u9fff]/.test(match[2])) return null;
    var effects = [[0, 0], [1, 0], [-1, 1], [0, -1]];
    var text = match[2].trim();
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
    return { reply: text, loyaltyDelta: effects[match[1]][0],
      stressDelta: effects[match[1]][1] };
  }

  async function council(world, playerName) {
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
      2, 21000, 2);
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

  TM.localInference = { available: available, canUseCloud: canUseCloud,
    reply: reply, useForDialogue: useForDialogue, council: council };
})(window);
