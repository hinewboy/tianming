// Wllama resolves its bundled WASM against document.baseURI.
globalThis.document = { baseURI: self.location.href };

self.onmessage = async function ({ data }) {
  var runtime;
  try {
    const { Wllama } = await import('./vendor/wllama/wllama.js');
    const wasmUrl = new URL('./vendor/wllama/wllama.wasm', self.location.href).href;
    runtime = new Wllama({ 'single-thread/wllama.wasm': wasmUrl }, { suppressNativeLog: true });
    const response = await fetch('./vendor/models/MiniMind2/small-q4.gguf');
    if (!response.ok) throw new Error('MiniMind model asset unavailable');
    await runtime.loadModel([await response.blob()], {
      n_threads: 1, n_ctx: 512, n_batch: 32
    });
    const choices = data.choices;
    const grammar = 'root ::= ' + choices.map((_, index) => JSON.stringify(String(index + 1))).join(' | ');
    const numbered = choices.map((choice, index) => (index + 1) + '.' + choice).join(' ');
    const prompt = '<|im_start|>system\n你是史官。只输出最符合纪事的类别编号。<|im_end|>\n'
      + '<|im_start|>user\n候选：' + numbered + '\n纪事：'
      + data.evidence + '<|im_end|>\n<|im_start|>assistant\n';
    const selected = (await runtime.createCompletion(prompt, {
      nPredict: 1,
      sampling: { temp: 0, grammar }
    })).trim();
    const index = /^[1-9]$/.test(selected) ? Number(selected) - 1 : -1;
    self.postMessage({ category: choices[index] || '' });
  } catch (error) {
    self.postMessage({ category: '', error: String(error && error.message || error) });
  } finally {
    if (runtime) {
      try { await runtime.exit(); } catch (_) {}
    }
    self.close();
  }
};
