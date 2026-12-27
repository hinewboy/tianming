// The bundled Wllama module resolves its loader against document.baseURI.
globalThis.document = { baseURI: self.location.href };

function boundedText(value, limit) {
  return String(value == null ? '' : value).replace(/[<>\r\n]/g, ' ').trim().slice(0, limit);
}

self.onmessage = async function (event) {
  try {
    const { Wllama } = await import('./vendor/wllama/wllama.js');
    const wasm = new URL('./vendor/wllama/wllama.wasm', self.location.href).href;
    const runtime = new Wllama({ 'single-thread/wllama.wasm': wasm }, { suppressNativeLog: true });
    const response = await fetch('./vendor/models/qwen2.5-0.5b-instruct-q4_k_m.gguf');
    if (!response.ok) throw new Error('Model asset unavailable');

    await runtime.loadModel([await response.blob()], {
      n_threads: 1, n_ctx: 384, n_batch: 32
    });

    const { name, message } = event.data;
    const prompt = '<|im_start|>system\n你是古代朝臣' + boundedText(name, 16) +
      '。向皇帝简短回话，只说一句。' +
      '<|im_end|>\n<|im_start|>user\n' + boundedText(message, 96) +
      '<|im_end|>\n<|im_start|>assistant\n';
    const answer = await runtime.createCompletion(prompt, {
      nPredict: 16,
      onNewToken: function (_token, _piece, text, control) {
        if (/[。！？]/.test(text)) control.abortSignal();
      },
      sampling: { temp: 0.3 }
    });
    const reply = boundedText(answer.split('<|')[0], 96);
    self.postMessage({ reply: /[\u3400-\u9fff]/.test(reply) ? reply : '' });
  } catch (_) {
    self.postMessage({ reply: '' });
  }
};
