const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(projectRoot, ...parts), 'utf8');

const authManager = read('electron', 'services', 'AuthManager.ts');
const authHandlers = read('electron', 'ipc', 'authHandlers.ts');
const ipcHandlers = read('electron', 'ipcHandlers.ts');
const preload = read('electron', 'preload.ts');
const setupWizard = read('src', 'components', 'SetupWizard.tsx');
const launchConfig = JSON.parse(read('config', 'launch-config.json'));

assert.equal(
    launchConfig.remoteServices.auth?.emailVerificationEnabled,
    false,
    'Email verification should default to disabled in launch config.'
);

assert.match(authManager, /emailVerificationEnabled/);
assert.match(authManager, /signInWithOtp/);
assert.match(authManager, /verifyOtp/);
assert.match(authManager, /setAuthVerifiedEmail/);

assert.match(authHandlers, /get-email-auth-status/);
assert.match(authHandlers, /send-email-verification-otp/);
assert.match(authHandlers, /verify-email-verification-otp/);

assert.match(ipcHandlers, /registerAuthHandlers/);
assert.match(preload, /getEmailAuthStatus/);
assert.match(setupWizard, /sendEmailVerificationOtp/);
assert.match(setupWizard, /verifyEmailVerificationOtp/);

console.log('auth_handlers_regression.test.js: all assertions passed');
