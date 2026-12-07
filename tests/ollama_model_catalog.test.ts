const assert = require('node:assert/strict');

const {
    buildOllamaModelCatalog,
    isOllamaCloudModel,
    isOllamaCloudModelName,
    parseParameterCount,
} = require('../electron/llm/ollamaModelCatalog.ts');

const gib = 1024 ** 3;

const catalog = buildOllamaModelCatalog([
    {
        name: 'gemma4:31b',
        size: 18 * gib,
        details: {
            family: 'gemma4',
            parameter_size: '31B',
            quantization_level: 'Q4_K_M',
        },
    },
    {
        name: 'minimax-m2:cloud',
        size: 0,
        details: {
            family: 'minimax',
            parameter_size: '200B',
        },
    },
], [
    {
        name: 'gemma4:31b',
        size: 19 * gib,
        size_vram: 12 * gib,
        context_length: 4096,
    },
]);

const local = catalog.find((model) => model.name === 'gemma4:31b');
const cloud = catalog.find((model) => model.name === 'minimax-m2:cloud');

assert(local && local.memory, 'expected gemma4:31b with memory estimate');
assert(cloud, 'expected minimax-m2:cloud in catalog');
assert.equal(local.runtime, 'local');
assert.equal(local.memory.actualVramGiB, 12);
assert((local.memory.minimumGiB ?? 0) > 18, 'A 31B model with an 18 GiB artifact must not be reported as a fixed 9 GiB model.');
assert((local.memory.recommendedGiB ?? 0) > (local.memory.minimumGiB ?? 0));
assert.equal(local.contextLength, 4096);

assert.equal(cloud.runtime, 'cloud');
assert.equal(cloud.memory, null);
assert.equal(isOllamaCloudModelName('qwen3-vl:235b-cloud'), true);
assert.equal(isOllamaCloudModel({ name: 'remote-model', remote_host: 'https://ollama.com' }), true);
assert.equal(parseParameterCount('31B'), 31e9);

console.log('ollama_model_catalog.test.ts: all assertions passed');
