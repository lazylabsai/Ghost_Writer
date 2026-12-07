const assert = require('node:assert/strict');

const {
    clearOnboardingComplete,
    isProfileComplete,
    markOnboardingComplete,
    reconcileOnboardingFlag,
    shouldRequireAuthGate,
    shouldShowSetupWizard,
} = require('../src/lib/onboardingSetup.ts');

const storage = new Map<string, string>();

global.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => { storage.set(key, String(value)); },
    removeItem: (key) => { storage.delete(key); },
    clear: () => { storage.clear(); },
    key: () => null,
    length: 0,
};

storage.clear();

assert.equal(isProfileComplete(null), false);
assert.equal(isProfileComplete({ fullName: 'Ada Lovelace' }), false);
assert.equal(isProfileComplete({ fullName: 'Ada Lovelace', email: 'ada@example.com' }), true);

assert.equal(shouldShowSetupWizard(null, null), true);
assert.equal(shouldShowSetupWizard(null, 'true'), false);
assert.equal(shouldShowSetupWizard({ fullName: 'Ada Lovelace', email: 'ada@example.com' }, null), true);
assert.equal(shouldShowSetupWizard({ fullName: 'Ada Lovelace', email: 'ada@example.com' }, 'true'), false);

assert.equal(shouldRequireAuthGate(null), false);
assert.equal(shouldRequireAuthGate({ required: true, authenticated: false }), true);
assert.equal(shouldRequireAuthGate({ required: true, authenticated: true }), false);
assert.equal(shouldRequireAuthGate({ required: false, authenticated: false }), false);

markOnboardingComplete();
assert.equal(storage.get('setupComplete'), 'true');
reconcileOnboardingFlag({ fullName: '', email: '' });
assert.equal(storage.get('setupComplete'), 'true');
clearOnboardingComplete();
assert.equal(storage.get('setupComplete'), undefined);

markOnboardingComplete();
reconcileOnboardingFlag({ fullName: 'Ada Lovelace', email: 'ada@example.com' });
assert.equal(storage.get('setupComplete'), 'true');

console.log('onboarding_setup.test.ts: all assertions passed');
