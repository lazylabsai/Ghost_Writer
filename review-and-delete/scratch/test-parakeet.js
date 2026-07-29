const fs = require('fs');
const path = require('path');

const userDataPath = 'C:\\Users\\yepur\\AppData\\Roaming\\Ghost Writer';
const parakeetDir = path.join(userDataPath, 'parakeet');
const binDir = path.join(parakeetDir, 'bin');
const modelsDir = path.join(parakeetDir, 'models');

const PARAKEET_MODELS = {
    'small': {
        url: 'https://huggingface.co/mudler/parakeet-cpp-gguf/resolve/main/rnnt-0.6b-q8_0.gguf',
        size: '640MB',
    },
    'small-v2': {
        url: 'https://huggingface.co/mudler/parakeet-cpp-gguf/resolve/main/tdt-0.6b-v2-q8_0.gguf',
        size: '776MB',
    },
    'small-v3': {
        url: 'https://huggingface.co/mudler/parakeet-cpp-gguf/resolve/main/tdt-0.6b-v3-q8_0.gguf',
        size: '813MB',
    },
    'large': {
        url: 'https://huggingface.co/mudler/parakeet-cpp-gguf/resolve/main/tdt-1.1b-q8_0.gguf',
        size: '1.5GB',
    }
};

const getInstalledModels = () => {
    const result = {};
    for (const [modelKey, config] of Object.entries(PARAKEET_MODELS)) {
        const modelName = config.url.split('/').pop() || 'parakeet-rnnt-0.6b-q8_0.gguf';
        const fileExists = fs.existsSync(path.join(modelsDir, modelName));
        result[modelKey] = fileExists;
        console.log(`Checking: ${path.join(modelsDir, modelName)} -> ${fileExists}`);
    }
    return result;
};

const hasBinary = () => {
    const defaultName = 'parakeet-cli.exe';
    const binaryPath = path.join(binDir, defaultName);
    const binaryExists = fs.existsSync(binaryPath);
    console.log(`Checking binary: ${binaryPath} -> ${binaryExists}`);
    return binaryExists;
};

console.log('Installed models:', getInstalledModels());
console.log('Has binary:', hasBinary());
