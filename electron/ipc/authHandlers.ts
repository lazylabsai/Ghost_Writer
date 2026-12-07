import { ipcMain } from 'electron';
import type { AppState } from '../main';
import { AuthManager } from '../services/AuthManager';
import { DatabaseManager } from '../db/DatabaseManager';
import { getErrorMessage } from '../../shared/errorUtils';

let authHandlersInitialized = false;

export function registerAuthHandlers(_appState: AppState): void {
    if (authHandlersInitialized) return;
    authHandlersInitialized = true;

    ipcMain.handle('get-email-auth-status', async () => {
        try {
            const profile = DatabaseManager.getInstance().getUserProfile();
            return AuthManager.getInstance().getStatus(profile?.email || profile?.normalizedEmail || '');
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

    ipcMain.handle('send-email-verification-otp', async (_, email: string) => {
        try {
            return await AuthManager.getInstance().sendEmailVerificationOtp(email);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('verify-email-verification-otp', async (_, email: string, token: string) => {
        try {
            return await AuthManager.getInstance().verifyEmailVerificationOtp(email, token);
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });

    ipcMain.handle('clear-email-auth-session', async () => {
        try {
            AuthManager.getInstance().clearVerifiedSession();
            return { success: true };
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    });
}
