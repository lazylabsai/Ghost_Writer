const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(projectRoot, ...parts), 'utf8');

const authManager = read('electron', 'services', 'AuthManager.ts');
const licenseManager = read('electron', 'services', 'LicenseManager.ts');
const authHandlers = read('electron', 'ipc', 'authHandlers.ts');
const licenseHandlers = read('electron', 'ipc', 'licenseHandlers.ts');
const ipcHandlers = read('electron', 'ipcHandlers.ts');
const preload = read('electron', 'preload.ts');
const setupWizard = read('src', 'components', 'SetupWizard.tsx');
const launchConfig = JSON.parse(read('config', 'launch-config.json'));

assert.equal(
    launchConfig.remoteServices.auth?.requireAuth,
    true,
    'Mandatory authentication should be enabled in launch config.'
);
assert.equal(
    launchConfig.remoteServices.auth?.emailVerificationEnabled,
    true,
    'Email verification / OTP should be enabled in launch config.'
);
assert.ok(
    launchConfig.remoteServices.supabasePublishableKey?.startsWith('sb_publishable_'),
    'Publishable Supabase key should be configured in launch config.'
);

assert.match(authManager, /signInWithPassword/);
assert.match(authManager, /signUp/);
assert.match(authManager, /signInWithOtp/);
assert.match(authManager, /verifyOtp/);
assert.match(authManager, /restoreSession/);
assert.match(authManager, /setAuthVerifiedEmail/);

assert.match(licenseManager, /sync_user_access_state/);
assert.match(licenseManager, /get_public_app_control/);
assert.match(licenseManager, /redeem_license_code/);
assert.match(licenseManager, /isAccessCurrentlyAllowed/);

assert.match(authHandlers, /auth-get-state/);
assert.match(authHandlers, /auth-sign-up/);
assert.match(authHandlers, /auth-sign-in/);
assert.match(authHandlers, /auth-sign-out/);
assert.match(authHandlers, /get-email-auth-status/);
assert.match(authHandlers, /send-email-verification-otp/);
assert.match(authHandlers, /verify-email-verification-otp/);

assert.match(licenseHandlers, /get-license-status/);
assert.match(licenseHandlers, /refresh-license/);
assert.match(licenseHandlers, /open-checkout-url/);
assert.match(licenseHandlers, /redeem-license-code/);

assert.match(ipcHandlers, /registerAuthHandlers/);
assert.match(ipcHandlers, /isAccessCurrentlyAllowed/);
assert.match(preload, /getAuthState/);
assert.match(preload, /getAccessState/);
assert.match(setupWizard, /AuthForm/);
assert.doesNotMatch(setupWizard, /Skip for now/);

console.log('auth_handlers_regression.test.js: all assertions passed');
