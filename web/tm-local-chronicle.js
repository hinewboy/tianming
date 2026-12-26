(function (root) {
  'use strict';

  var running = false;
  var fields = {
    军务: ['army_changes'],
    钱粮: ['fiscal_adjustments', 'currency_adjustments'],
    人事: ['personnel_changes', 'office_changes', 'office_assignments'],
    民生: ['population_adjustments', 'environment_actions'],
    地政: ['province_changes', 'admin_changes']
  };

  function title(ledger) {
    var memory = root.navigator && root.navigator.deviceMemory;
    if (running || (memory && memory < 4) || typeof root.Worker !== 'function') {
      return Promise.resolve('');
    }
    var choices = Object.keys(fields).filter(function (category) {
      return fields[category].some(function (key) {
        return Array.isArray(ledger[key]) && ledger[key].length;
      });
    });
    if (choices.length < 2) return Promise.resolve('');
    var evidence = String(ledger.turn_summary || ledger.shizhengji_basis || ledger.shizhengji || '')
      .replace(/[<>]/g, '').slice(0, 250);
    if (!evidence.trim()) return Promise.resolve('');

    var worker;
    try { worker = new root.Worker('./tm-local-chronicle-worker.js', { type: 'module' }); }
    catch (_) { return Promise.resolve(''); }
    running = true;
    return new Promise(function (resolve) {
      var finished = false;
      function finish(category) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        worker.terminate();
        running = false;
        resolve(choices.includes(category) ? category + '纪事' : '');
      }
      var timer = setTimeout(function () { finish(''); }, 4000);
      worker.onmessage = function (event) { finish(event.data && event.data.category); };
      worker.onerror = function () { finish(''); };
      try { worker.postMessage({ choices: choices, evidence: evidence }); }
      catch (_) { finish(''); }
    });
  }

  root.TM = root.TM || {};
  root.TM.localChronicle = { title: title };
})(window);
