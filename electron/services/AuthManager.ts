import { BrowserWindow } from 'electron';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { launchConfig } from '../config/launchConfig';
import { createSupabaseClientForDesktop, resolveSupabaseConfiguration } from './SupabaseClientFactory';
import { CredentialsManager } from './CredentialsManager';
import { DatabaseManager } from '../db/DatabaseManager';
import { isValidEmail, normalizeEmail } from '../utils/userIdentity';
import type { AuthActionResult, AuthState, EmailAuthStatus } from '../../shared/ipcTypes';
import { getErrorMessage } from '../../shared/errorUtils';
import { logger } from '../utils/logger';

const log = logger.createChild('AuthManager');

const AUTH_OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_MARGIN_SECONDS = 300;

export class AuthManager {
    private static instance: AuthManager | null = null;
    private authClient: SupabaseClient | null;
    private restorePromise: Promise<AuthState> | null = null;
    private currentState: AuthState | null = null;

    private constructor() {
        this.authClient = createSupabaseClientForDesktop('AuthManager');
    }

    public static getInstance(): AuthManager {
        if (!AuthManager.instance) {
            AuthManager.instance = new AuthManager();
        }
        return AuthManager.instance;
    }

    public isAuthRequired(): boolean {
        if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
            return false;
        }
        if (process.env.GHOST_WRITER_BYPASS_AUTH === '1' && process.env.NODE_ENV === 'test') {
            return false;
        }
        return (launchConfig.remoteServices?.auth?.requireAuth ?? true)
            && resolveSupabaseConfiguration().enabled;
    }

    public isEmailVerificationEnabled(): boolean {
        return Boolean(launchConfig.remoteServices?.auth?.emailVerificationEnabled)
            && resolveSupabaseConfiguration().enabled;
    }

    public getCachedAuthState(): AuthState {
        if (this.currentState) {
            return this.currentState;
        }

        const creds = CredentialsManager.getInstance();
        const session = creds.getAuthSession();
        const userId = creds.getAuthUserId() || null;
        const email = creds.getAuthVerifiedEmail() || null;
        const fullName = creds.getAuthFullName() || null;
        const sessionVerifiedAt = creds.getAuthVerifiedAt() || null;

        return {
            required: this.isAuthRequired(),
            authenticated: Boolean(session && userId && email),
            userId,
            email,
            fullName,
            sessionVerifiedAt,
            offlineGrace: false,
        };
    }

    public getStatus(profileEmail?: string | null): EmailAuthStatus {
        const creds = CredentialsManager.getInstance();
        const verifiedEmail = creds.getAuthVerifiedEmail() || null;
        const normalizedProfileEmail = normalizeEmail(profileEmail || '');

        if (!this.isEmailVerificationEnabled()) {
            return {
                enabled: false,
                verified: Boolean(verifiedEmail),
                verifiedEmail,
                profileEmail: normalizedProfileEmail || null,
                matchesProfile: !normalizedProfileEmail || verifiedEmail === normalizedProfileEmail,
            };
        }

        return {
            enabled: true,
            verified: Boolean(verifiedEmail),
            verifiedEmail,
            profileEmail: normalizedProfileEmail || null,
            matchesProfile: Boolean(
                verifiedEmail &&
                normalizedProfileEmail &&
                verifiedEmail === normalizedProfileEmail
            ),
        };
    }

    public async restoreSession(): Promise<AuthState> {
        if (this.restorePromise) {
            return this.restorePromise;
        }

        this.restorePromise = this.performRestoreSession().finally(() => {
            this.restorePromise = null;
        });
        return this.restorePromise;
    }

    private async performRestoreSession(): Promise<AuthState> {
        const required = this.isAuthRequired();
        const creds = CredentialsManager.getInstance();
        const storedSession = creds.getAuthSession();

        if (!storedSession) {
            return this.updateState({
                required,
                authenticated: false,
                userId: null,
                email: null,
                fullName: null,
                sessionVerifiedAt: null,
                offlineGrace: false,
            });
        }

        const client = this.authClient;
        if (!client) {
            return this.evaluateOfflineSession(required);
        }

        try {
            const setResult = await client.auth.setSession({
                access_token: storedSession.accessToken,
                refresh_token: storedSession.refreshToken,
            });

            if (setResult.error) {
                return this.handleSessionValidationError(setResult.error.message, required);
            }

            let activeSession = setResult.data.session;
            const nowSeconds = Math.floor(Date.now() / 1000);
            const expiresAt = activeSession?.expires_at ?? storedSession.expiresAt;

            if (!activeSession || (expiresAt && expiresAt - nowSeconds < REFRESH_MARGIN_SECONDS)) {
                const refreshResult = await client.auth.refreshSession({
                    refresh_token: storedSession.refreshToken,
                });
                if (refreshResult.error || !refreshResult.data.session) {
                    return this.handleSessionValidationError(
                        refreshResult.error?.message || 'Session refresh failed.',
                        required
                    );
                }
                activeSession = refreshResult.data.session;
            }

            const userResult = await client.auth.getUser(activeSession.access_token);
            if (userResult.error || !userResult.data.user) {
                return this.handleSessionValidationError(
                    userResult.error?.message || 'User account is no longer active.',
                    required
                );
            }

            return this.persistAuthenticatedSession(activeSession, userResult.data.user, false);
        } catch (error: unknown) {
            const message = getErrorMessage(error);
            if (this.isConnectivityError(message)) {
                return this.evaluateOfflineSession(required, message);
            }
            log.warn('Session restoration failed:', message);
            creds.clearAuthSession();
            return this.updateState({
                required,
                authenticated: false,
                userId: null,
                email: null,
                fullName: null,
                sessionVerifiedAt: null,
                offlineGrace: false,
                error: message,
            });
        }
    }

    public async getAuthenticatedClient(): Promise<SupabaseClient | null> {
        if (!this.authClient) {
            return null;
        }
        const state = await this.restoreSession();
        if (!state.authenticated || state.offlineGrace) {
            return null;
        }
        return this.authClient;
    }

    public getAnonClient(): SupabaseClient | null {
        return this.authClient;
    }

    public async signUpWithPassword(
        email: string,
        password: string,
        fullName: string
    ): Promise<AuthActionResult> {
        const normalizedEmail = normalizeEmail(email);
        const trimmedName = (fullName || '').trim();

        if (!trimmedName) {
            return { success: false, error: 'Full name is required.' };
        }
        if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
            return { success: false, error: 'Enter a valid email address.' };
        }
        if (!password || password.length < 8) {
            return { success: false, error: 'Password must be at least 8 characters.' };
        }

        const client = this.requireAuthClient();
        const { data, error } = await client.auth.signUp({
            email: normalizedEmail,
            password,
            options: {
                data: {
                    full_name: trimmedName,
                },
            },
        });

        if (error) {
            return { success: false, error: this.formatAuthError(error.message) };
        }

        this.ensureLocalUserProfile(normalizedEmail, trimmedName);

        if (!data.session || !data.user) {
            return {
                success: true,
                needsEmailConfirmation: true,
                authState: this.getCachedAuthState(),
            };
        }

        const authState = this.persistAuthenticatedSession(data.session, data.user, true, trimmedName);
        this.broadcastAuthState(authState);
        await this.syncLicenseAfterAuth('sign_up');

        return {
            success: true,
            authState,
        };
    }

    public async signInWithPassword(email: string, password: string): Promise<AuthActionResult> {
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
            return { success: false, error: 'Enter a valid email address.' };
        }
        if (!password) {
            return { success: false, error: 'Password is required.' };
        }

        const client = this.requireAuthClient();
        const { data, error } = await client.auth.signInWithPassword({
            email: normalizedEmail,
            password,
        });

        if (error || !data.session || !data.user) {
            return {
                success: false,
                error: this.formatAuthError(error?.message || 'Sign in failed. Check your email and password.'),
            };
        }

        const authState = this.persistAuthenticatedSession(data.session, data.user, true);
        this.broadcastAuthState(authState);
        await this.syncLicenseAfterAuth('sign_in');

        return {
            success: true,
            authState,
        };
    }

    public async resendSignupConfirmation(email: string): Promise<AuthActionResult> {
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
            return { success: false, error: 'Enter a valid email address.' };
        }

        const client = this.requireAuthClient();
        const { error } = await client.auth.resend({
            type: 'signup',
            email: normalizedEmail,
        });

        if (error) {
            return { success: false, error: this.formatAuthError(error.message) };
        }

        return { success: true };
    }

    public async sendEmailVerificationOtp(email: string): Promise<{ success: boolean; error?: string }> {
        if (!this.isEmailVerificationEnabled()) {
            return { success: false, error: 'Email verification is disabled for this build.' };
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
            return { success: false, error: 'A valid email address is required.' };
        }

        const client = this.requireAuthClient();
        const { error } = await client.auth.signInWithOtp({
            email: normalizedEmail,
            options: {
                shouldCreateUser: true,
            },
        });

        if (error) {
            return { success: false, error: this.formatAuthError(error.message) };
        }

        return { success: true };
    }

    public async verifyEmailVerificationOtp(
        email: string,
        token: string,
        type: 'email' | 'signup' = 'email'
    ): Promise<{ success: boolean; error?: string; status?: EmailAuthStatus; authState?: AuthState }> {
        if (!this.isEmailVerificationEnabled()) {
            return { success: false, error: 'Email verification is disabled for this build.' };
        }

        const normalizedEmail = normalizeEmail(email);
        const trimmedToken = token.trim();
        if (!normalizedEmail || !/^\d{6,8}$/.test(trimmedToken)) {
            return { success: false, error: 'Enter the 6-digit verification code from your email.' };
        }

        const client = this.requireAuthClient();
        const { data, error } = await client.auth.verifyOtp({
            email: normalizedEmail,
            token: trimmedToken,
            type,
        });

        if (error || !data.session || !data.user) {
            return { success: false, error: this.formatAuthError(error?.message || 'Verification failed.') };
        }

        const authState = this.persistAuthenticatedSession(data.session, data.user, true);
        this.broadcastAuthState(authState);
        await this.syncLicenseAfterAuth('sign_in');

        return {
            success: true,
            status: this.getStatus(normalizedEmail),
            authState,
        };
    }

    public async signOut(): Promise<AuthActionResult> {
        const creds = CredentialsManager.getInstance();
        try {
            if (this.authClient && creds.getAuthSession()) {
                try {
                    const { LicenseManager } = require('./LicenseManager') as typeof import('./LicenseManager');
                    await LicenseManager.getInstance().checkAccess('sign_out');
                } catch {
                    // Best effort sign_out audit event
                }
                try {
                    await this.authClient.auth.signOut();
                } catch {
                    // Best effort sign out
                }
            }
        } finally {
            creds.clearAuthSession();
            const unauthenticated: AuthState = {
                required: this.isAuthRequired(),
                authenticated: false,
                userId: null,
                email: null,
                fullName: null,
                sessionVerifiedAt: null,
                offlineGrace: false,
            };
            this.updateState(unauthenticated);
            this.broadcastAuthState(unauthenticated);

            try {
                const { LicenseManager } = require('./LicenseManager') as typeof import('./LicenseManager');
                await LicenseManager.getInstance().checkAccess('refresh');
            } catch {
                // Ignore if unavailable during shutdown
            }
        }

        return {
            success: true,
            authState: this.getCachedAuthState(),
        };
    }

    public clearVerifiedSession(): void {
        CredentialsManager.getInstance().clearAuthSession();
        const nextState: AuthState = {
            required: this.isAuthRequired(),
            authenticated: false,
            userId: null,
            email: null,
            fullName: null,
            sessionVerifiedAt: null,
            offlineGrace: false,
        };
        this.updateState(nextState);
        this.broadcastAuthState(nextState);
    }

    private persistAuthenticatedSession(
        session: Session,
        user: User,
        ensureProfile: boolean,
        explicitFullName?: string
    ): AuthState {
        const creds = CredentialsManager.getInstance();
        const email = normalizeEmail(user.email || session.user?.email || '');
        const metadataFullName = typeof user.user_metadata?.full_name === 'string'
            ? user.user_metadata.full_name.trim()
            : '';
        const existingProfile = DatabaseManager.getInstance().getUserProfile();
        const resolvedFullName = (
            explicitFullName ||
            metadataFullName ||
            existingProfile?.fullName ||
            creds.getAuthFullName() ||
            ''
        ).trim();
        const verifiedAt = new Date().toISOString();

        creds.setAuthUserId(user.id);
        creds.setAuthVerifiedEmail(email);
        if (resolvedFullName) {
            creds.setAuthFullName(resolvedFullName);
        }
        creds.setAuthVerifiedAt(verifiedAt);
        creds.setAuthSession({
            accessToken: session.access_token,
            refreshToken: session.refresh_token,
            expiresAt: session.expires_at ?? null,
        });

        if (ensureProfile || !existingProfile?.email) {
            this.ensureLocalUserProfile(email, resolvedFullName);
        }

        return this.updateState({
            required: this.isAuthRequired(),
            authenticated: Boolean(user.id && email),
            userId: user.id,
            email: email || null,
            fullName: resolvedFullName || null,
            sessionVerifiedAt: verifiedAt,
            offlineGrace: false,
        });
    }

    private ensureLocalUserProfile(email: string, fullName: string): void {
        try {
            const db = DatabaseManager.getInstance();
            const existing = db.getUserProfile();
            const fallbackName = fullName || existing?.fullName || email.split('@')[0] || 'Ghost Writer User';
            db.saveUserProfile({
                fullName: fallbackName,
                preferredName: existing?.preferredName || '',
                email,
                currentRole: existing?.currentRole || '',
                company: existing?.company || '',
                targetRole: existing?.targetRole || '',
            });
        } catch (error: unknown) {
            log.warn('Failed to update local user profile after auth:', getErrorMessage(error));
        }
    }

    private handleSessionValidationError(message: string, required: boolean): AuthState {
        if (this.isConnectivityError(message)) {
            return this.evaluateOfflineSession(required, message);
        }

        log.warn('Clearing invalid or expired auth session:', message);
        CredentialsManager.getInstance().clearAuthSession();
        const unauthenticated = this.updateState({
            required,
            authenticated: false,
            userId: null,
            email: null,
            fullName: null,
            sessionVerifiedAt: null,
            offlineGrace: false,
            error: this.formatAuthError(message),
        });
        this.broadcastAuthState(unauthenticated);
        return unauthenticated;
    }

    private evaluateOfflineSession(required: boolean, reason?: string): AuthState {
        const creds = CredentialsManager.getInstance();
        const userId = creds.getAuthUserId() || null;
        const email = creds.getAuthVerifiedEmail() || null;
        const fullName = creds.getAuthFullName() || null;
        const verifiedAt = creds.getAuthVerifiedAt() || null;
        const verifiedAtMs = verifiedAt ? Date.parse(verifiedAt) : NaN;
        const withinGrace = Boolean(
            userId &&
            email &&
            Number.isFinite(verifiedAtMs) &&
            Date.now() - verifiedAtMs <= AUTH_OFFLINE_GRACE_MS
        );

        if (withinGrace) {
            return this.updateState({
                required,
                authenticated: true,
                userId,
                email,
                fullName,
                sessionVerifiedAt: verifiedAt,
                offlineGrace: true,
            });
        }

        return this.updateState({
            required,
            authenticated: false,
            userId: null,
            email: null,
            fullName: null,
            sessionVerifiedAt: verifiedAt,
            offlineGrace: false,
            error: reason || 'Connect to the internet to sign in.',
        });
    }

    private isConnectivityError(message: string): boolean {
        const lower = message.toLowerCase();
        return (
            lower.includes('fetch failed') ||
            lower.includes('network') ||
            lower.includes('enotfound') ||
            lower.includes('etimedout') ||
            lower.includes('econnrefused') ||
            lower.includes('econnreset') ||
            lower.includes('socket') ||
            lower.includes('timeout')
        );
    }

    private formatAuthError(message: string): string {
        const lower = message.toLowerCase();
        if (lower.includes('invalid login credentials')) {
            return 'Incorrect email or password.';
        }
        if (lower.includes('email not confirmed')) {
            return 'Please confirm your email address first before signing in.';
        }
        if (lower.includes('user already registered')) {
            return 'An account with this email already exists. Switch to Sign In.';
        }
        return message;
    }

    private async syncLicenseAfterAuth(eventType: 'sign_up' | 'sign_in'): Promise<void> {
        try {
            const { LicenseManager } = require('./LicenseManager') as typeof import('./LicenseManager');
            await LicenseManager.getInstance().checkAccess(eventType);
        } catch (error: unknown) {
            log.warn('Post-auth access sync failed:', getErrorMessage(error));
        }
    }

    private updateState(state: AuthState): AuthState {
        this.currentState = state;
        return state;
    }

    private broadcastAuthState(state: AuthState): void {
        try {
            for (const win of BrowserWindow.getAllWindows()) {
                if (!win.isDestroyed()) {
                    win.webContents.send('auth-state-changed', state);
                }
            }
        } catch {
            // BrowserWindow may not be initialized in standalone scripts
        }
    }

    private requireAuthClient(): SupabaseClient {
        if (!this.authClient) {
            throw new Error('Supabase Auth is unavailable because public configuration is missing or unsafe.');
        }
        return this.authClient;
    }
}
