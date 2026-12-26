'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const web = path.resolve(__dirname, '../../web');
const model = 'vendor/models/Xenova/bge-small-zh-v1.5/';
// The quantized model and tokenizer are pinned by their contents.
const modelBase = 'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/';
const assets = [
  ['config.json', 'd4193ead3a810fd694fa8a31d7fc72fbaebc0668b603e398734bf2f6538ff42f'],
  ['special_tokens_map.json', 'b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3'],
  ['tokenizer.json', '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26'],
  ['tokenizer_config.json', 'e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a'],
  ['vocab.txt', '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'],
  ['onnx/model_quantized.onnx', '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc'],
].map(([file, digest]) => [model + file, modelBase + file, digest]);
assets.push([
  'vendor/transformers/ort-wasm.wasm',
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.14.0/dist/ort-wasm.wasm',
  'bbdcb6b3c7d294577d806077630460be4e13ca35a345acb5e81188e9649fa74a',
]);

const wllama = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@2.4.0/esm/';
const miniMind = 'https://huggingface.co/jingyaogong/MiniMind2-gguf/resolve/97d25a81aa75a75c74f13ef419307afc63c9e7e9/';
assets.push(
  ['vendor/wllama/wllama.js', wllama + 'index.js', '08e0fad5c9efdf4414ca2e27d0d8d5bdfa54d91a8054b40d9d9c90c9ce870b9d'],
  ['vendor/wllama/wllama.wasm', wllama + 'single-thread/wllama.wasm', 'aced0c759f668e17d618114b8688bf55b32289dbdbd08b6e3254b0bc75838ad5'],
  ['vendor/models/MiniMind2/small-q4.gguf', miniMind + 'Q4-MiniMind2-Small.gguf', '175aee237f69f00f9f70c56985cd7356d5e81e60df8151e9ae7d542414a02746']
);

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function main() {
  for (const [relativePath, url, digest] of assets) {
    const file = path.join(web, relativePath);
    const cached = await fs.readFile(file).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (cached && hash(cached) === digest) continue;
    if (process.argv.includes('--check')) throw new Error('Missing or invalid ' + relativePath);
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(relativePath + ' returned HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (hash(bytes) !== digest) throw new Error('Checksum mismatch for ' + relativePath);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = file + '.tmp-' + process.pid;
    try {
      await fs.writeFile(temporary, bytes);
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }
  console.log('Android offline model and WASM verified');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
