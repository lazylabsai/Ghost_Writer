import type { SupabaseClient } from '@supabase/supabase-js';
import { launchConfig } from '../config/launchConfig';
import { createSupabaseClientForDesktop, resolveSupabaseConfiguration } from './SupabaseClientFactory';
import { CredentialsManager } from './CredentialsManager';
import { normalizeEmail } from '../utils/userIdentity';

export interface EmailAuthStatus {
    enabled: boolean;
    verified: boolean;
    verifiedEmail: string | null;
    profileEmail: string | null;
    matchesProfile: boolean;
    error?: string;
}

export class AuthManager {
    private static instance: AuthManager | null = null;
    private authClient: SupabaseClient | null;

    private constructor() {
        this.authClient = createSupabaseClientForDesktop('AuthManager');
    }

    public static getInstance(): AuthManager {
        if (!AuthManager.instance) {
            AuthManager.instance = new AuthManager();
        }
        return AuthManager.instance;
    }

    public isEmailVerificationEnabled(): boolean {
        return Boolean(launchConfig.remoteServices?.auth?.emailVerificationEnabled)
            && resolveSupabaseConfiguration().enabled;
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

    public async sendEmailVerificationOtp(email: string): Promise<{ success: boolean; error?: string }> {
        if (!this.isEmailVerificationEnabled()) {
            return { success: false, error: 'Email verification is disabled for this build.' };
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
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
            return { success: false, error: error.message };
        }

        return { success: true };
    }

    public async verifyEmailVerificationOtp(
        email: string,
        token: string
    ): Promise<{ success: boolean; error?: string; status?: EmailAuthStatus }> {
        if (!this.isEmailVerificationEnabled()) {
            return { success: false, error: 'Email verification is disabled for this build.' };
        }

        const normalizedEmail = normalizeEmail(email);
        const trimmedToken = token.trim();
        if (!normalizedEmail || !/^\d{6,8}$/.test(trimmedToken)) {
            return { success: false, error: 'Enter the verification code from your email.' };
        }

        const client = this.requireAuthClient();
        const { data, error } = await client.auth.verifyOtp({
            email: normalizedEmail,
            token: trimmedToken,
            type: 'email',
        });

        if (error || !data.session) {
            return { success: false, error: error?.message || 'Verification failed.' };
        }

        const creds = CredentialsManager.getInstance();
        creds.setAuthVerifiedEmail(normalizedEmail);
        creds.setAuthSession({
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token,
            expiresAt: data.session.expires_at ?? null,
        });

        return {
            success: true,
            status: this.getStatus(normalizedEmail),
        };
    }

    public clearVerifiedSession(): void {
        const creds = CredentialsManager.getInstance();
        creds.setAuthVerifiedEmail('');
        creds.clearAuthSession();
    }

    private requireAuthClient(): SupabaseClient {
        if (!this.authClient) {
            throw new Error('Supabase Auth is unavailable because public configuration is missing or unsafe.');
        }
        return this.authClient;
    }
}
