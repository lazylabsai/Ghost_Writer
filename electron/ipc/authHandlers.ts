import { ipcMain } from 'electron';
import type { AppState } from '../main';
import { AuthManager } from '../services/AuthManager';
import { DatabaseManager } from '../db/DatabaseManager';
import { getErrorMessage } from '../../shared/errorUtils';

let authHandlersInitialized = false;

export function registerAuthHandlers(_appState: AppState): void {
    if (authHandlersInitialized) return;
    authHandlersInitialized = true;

    const auth = AuthManager.getInstance();

    ipcMain.handle('auth-get-state', async () => {
        try {
            return await auth.restoreSession();
        } catch (error: unknown) {
            return {
                required: auth.isAuthRequired(),
                authenticated: false,
                userId: null,
                email: null,
                fullName: null,
                sessionVerifiedAt: null,
                offlineGrace: false,
                error: getErrorMessage(error),
            };
        }
    });

    ipcMain.handle('auth-sign-up', async (_event, email: string, password: string, fullName: string) => {
        try {
            return await auth.signUpWithPassword(email, password, fullName);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('auth-sign-in', async (_event, email: string, password: string) => {
        try {
            return await auth.signInWithPassword(email, password);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('auth-resend-confirmation', async (_event, email: string) => {
        try {
            return await auth.resendSignupConfirmation(email);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('auth-send-otp', async (_event, email: string) => {
        try {
            return await auth.sendEmailVerificationOtp(email);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle(
        'auth-verify-otp',
        async (_event, email: string, token: string, type: 'email' | 'signup' = 'email') => {
            try {
                return await auth.verifyEmailVerificationOtp(email, token, type);
            } catch (error: unknown) {
                return { success: false, error: getErrorMessage(error) };
            }
        }
    );

    ipcMain.handle('auth-sign-out', async () => {
        try {
            return await auth.signOut();
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    // Legacy email OTP compatibility handlers
    ipcMain.handle('get-email-auth-status', async () => {
        try {
            const profile = DatabaseManager.getInstance().getUserProfile();
            return auth.getStatus(profile?.email || profile?.normalizedEmail || '');
        } catch (error: unknown) {
            return {
                enabled: false,
                verified: false,
                verifiedEmail: null,
                profileEmail: null,
                matchesProfile: false,
                error: getErrorMessage(error),
            };
        }
    });

    ipcMain.handle('send-email-verification-otp', async (_event, email: string) => {
        try {
            return await auth.sendEmailVerificationOtp(email);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('verify-email-verification-otp', async (_event, email: string, token: string) => {
        try {
            return await auth.verifyEmailVerificationOtp(email, token, 'email');
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('clear-email-auth-session', async () => {
        try {
            auth.clearVerifiedSession();
            return { success: true };
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });
}
