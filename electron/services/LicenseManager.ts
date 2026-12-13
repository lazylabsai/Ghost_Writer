/**
 * LicenseManager - Manages Ghost Writer remote app control, user login tracking,
 * kill switch, minimum version enforcement, and future paywall entitlements via Supabase.
 */

import { app, BrowserWindow, shell } from 'electron';
import * as crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppAccessState, IpcActionResult } from '../../shared/ipcTypes';
import { getErrorMessage } from '../../shared/errorUtils';
import { launchConfig } from '../config/launchConfig';
import { DatabaseManager, UserProfile } from '../db/DatabaseManager';
import { normalizeUserProfile } from '../utils/userIdentity';
import { logger } from '../utils/logger';
import { CredentialsManager } from './CredentialsManager';
import { AuthManager } from './AuthManager';
import { createSupabaseClientForDesktop } from './SupabaseClientFactory';
import {
    canUseOfflineGrace,
    evaluateAppAccessState,
    type RemoteAppControlPayload,
} from './accessPolicy';

const log = logger.createChild('LicenseManager');

const PERIODIC_ACCESS_CHECK_MS = 5 * 60 * 1000;

export type AccessSyncEventType =
    | 'app_launch'
    | 'sign_up'
    | 'sign_in'
    | 'heartbeat'
    | 'refresh'
    | 'sign_out';

export type LicenseState = AppAccessState;

export class LicenseManager {
    private static instance: LicenseManager;
    private publicClient: SupabaseClient | null = null;
    private publicClientInitialized: boolean = false;
    private credentials: CredentialsManager;
    private machineId: string = '';
    private currentState: AppAccessState | null = null;
    private checkInFlight: Promise<AppAccessState> | null = null;
    private pollTimer: NodeJS.Timeout | null = null;

    private constructor() {
        this.credentials = CredentialsManager.getInstance();
    }

    public static getInstance(): LicenseManager {
        if (!LicenseManager.instance) {
            LicenseManager.instance = new LicenseManager();
        }
        return LicenseManager.instance;
    }

    private getPublicClient(): SupabaseClient | null {
        if (!this.publicClientInitialized) {
            this.publicClient = createSupabaseClientForDesktop('LicenseManager');
            this.publicClientInitialized = true;
        }
        return this.publicClient;
    }

    public startPeriodicChecks(): void {
        if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
            return;
        }
        if (this.pollTimer) {
            return;
        }

        this.pollTimer = setInterval(() => {
            const authState = AuthManager.getInstance().getCachedAuthState();
            const eventType: AccessSyncEventType = authState.authenticated ? 'heartbeat' : 'refresh';
            void this.checkAccess(eventType).catch((error: unknown) => {
                log.warn('Periodic access check failed:', getErrorMessage(error));
            });
        }, PERIODIC_ACCESS_CHECK_MS);
        this.pollTimer.unref();
    }

    public stopPeriodicChecks(): void {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    public async checkLicense(): Promise<AppAccessState> {
        return this.checkAccess('app_launch');
    }

    public async checkAccess(eventType: AccessSyncEventType = 'app_launch'): Promise<AppAccessState> {
        if (this.checkInFlight && eventType === 'app_launch') {
            return this.checkInFlight;
        }

        const runner = this.performCheckAccess(eventType).finally(() => {
            if (this.checkInFlight === runner) {
                this.checkInFlight = null;
            }
        });

        if (eventType === 'app_launch') {
            this.checkInFlight = runner;
        }
        return runner;
    }

    private async performCheckAccess(eventType: AccessSyncEventType): Promise<AppAccessState> {
        this.machineId = await this.getMachineId();
        const appVersion = this.getAppVersionSafe();

        if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
            const smokeState = evaluateAppAccessState({
                remote: {
                    is_service_active: true,
                    require_auth: false,
                    paywall_enabled: false,
                    min_supported_version: appVersion,
                },
                appVersion,
                machineId: this.machineId,
                defaultRequireAuth: false,
                source: 'fallback',
            });
            this.currentState = smokeState;
            return smokeState;
        }

        const defaultRequireAuth = launchConfig.remoteServices?.auth?.requireAuth ?? true;
        const authManager = AuthManager.getInstance();

        try {
            const authenticatedClient = await authManager.getAuthenticatedClient();
            if (authenticatedClient) {
                const localProfile = this.getLocalProfileSafe();
                const { data, error } = await authenticatedClient.rpc('sync_user_access_state', {
                    p_machine_id: this.machineId,
                    p_app_version: appVersion,
                    p_os: `${process.platform}-${process.arch}`,
                    p_event_type: eventType === 'refresh' ? 'app_launch' : eventType,
                    p_full_name: localProfile?.fullName || null,
                    p_preferred_name: localProfile?.preferredName || null,
                    p_current_role: localProfile?.currentRole || null,
                    p_company: localProfile?.company || null,
                    p_target_role: localProfile?.targetRole || null,
                });

                if (error) {
                    throw new Error(error.message);
                }

                const remote = (data || {}) as RemoteAppControlPayload;
                const evaluated = evaluateAppAccessState({
                    remote,
                    appVersion,
                    machineId: this.machineId,
                    defaultRequireAuth,
                    source: 'supabase',
                });

                this.persistAndBroadcast(evaluated);
                return evaluated;
            }

            const anonClient = this.getPublicClient();
            if (anonClient) {
                const { data, error } = await anonClient.rpc('get_public_app_control');
                if (error) {
                    throw new Error(error.message);
                }

                const remote = (data || {}) as RemoteAppControlPayload;
                const evaluated = evaluateAppAccessState({
                    remote,
                    appVersion,
                    machineId: this.machineId,
                    defaultRequireAuth,
                    source: 'supabase',
                });

                if (!authManager.isAuthRequired()) {
                    this.persistAndBroadcast(evaluated);
                } else {
                    this.currentState = evaluated;
                    this.broadcastAccessState(evaluated);
                }
                return evaluated;
            }
        } catch (error: unknown) {
            log.warn('Remote access check unavailable, falling back to cache policy:', getErrorMessage(error));
        }

        const cached = this.credentials.getCachedAccessState();
        const graceResult = canUseOfflineGrace(cached, appVersion);
        if (graceResult.state) {
            this.currentState = graceResult.state;
            this.broadcastAccessState(graceResult.state);
            return graceResult.state;
        }

        const fallbackState = evaluateAppAccessState({
            remote: {
                is_service_active: true,
                require_auth: defaultRequireAuth,
                paywall_enabled: false,
                min_supported_version: '1.0.0',
            },
            appVersion,
            machineId: this.machineId,
            defaultRequireAuth,
            source: 'fallback',
        });
        this.currentState = fallbackState;
        return fallbackState;
    }

    public getState(): AppAccessState | null {
        return this.currentState;
    }

    public isAccessCurrentlyAllowed(): { allowed: boolean; reason?: string } {
        const authManager = AuthManager.getInstance();
        const authState = authManager.getCachedAuthState();
        const access = this.currentState || this.credentials.getCachedAccessState() || null;

        if (access && !access.isServiceActive) {
            return {
                allowed: false,
                reason: access.maintenanceMessage || 'Ghost Writer is temporarily paused for maintenance.',
            };
        }

        if (access && access.updateRequired) {
            return {
                allowed: false,
                reason: access.forceUpdateMessage || `Update to v${access.minSupportedVersion} or newer to continue.`,
            };
        }

        if (authManager.isAuthRequired() && !authState.authenticated) {
            return {
                allowed: false,
                reason: 'Please sign in to your Ghost Writer account before starting a session.',
            };
        }

        if (access && access.isUserDisabled) {
            return {
                allowed: false,
                reason: access.userDisabledReason || 'Your account access has been disabled by an administrator.',
            };
        }

        if (access && access.paywallEnabled && !access.hasActiveAccess) {
            return {
                allowed: false,
                reason: 'An active Ghost Writer plan is required to start a session.',
            };
        }

        return { allowed: true };
    }

    public async openCheckoutUrl(): Promise<IpcActionResult> {
        const state = this.currentState || (await this.checkAccess('refresh'));
        const rawUrl = (state.checkoutUrl || '').trim();
        if (!rawUrl) {
            return { success: false, error: 'Checkout link is not configured yet.' };
        }

        let targetUrl: URL;
        try {
            targetUrl = new URL(rawUrl);
        } catch {
            return { success: false, error: 'Configured checkout URL is invalid.' };
        }

        if (targetUrl.protocol !== 'https:') {
            return { success: false, error: 'Checkout URL must use HTTPS.' };
        }

        const authState = AuthManager.getInstance().getCachedAuthState();
        if (authState.email && !targetUrl.searchParams.has('email')) {
            targetUrl.searchParams.set('email', authState.email);
        }
        if (authState.userId && !targetUrl.searchParams.has('user_id')) {
            targetUrl.searchParams.set('user_id', authState.userId);
        }

        await shell.openExternal(targetUrl.toString());
        return { success: true };
    }

    public async redeemLicenseCode(code: string): Promise<{ success: boolean; error?: string; accessState?: AppAccessState }> {
        const trimmedCode = (code || '').trim();
        if (!trimmedCode) {
            return { success: false, error: 'Enter an access or license code.' };
        }

        const authenticatedClient = await AuthManager.getInstance().getAuthenticatedClient();
        if (!authenticatedClient) {
            return { success: false, error: 'Sign in while connected to the internet to redeem a code.' };
        }

        const { data, error } = await authenticatedClient.rpc('redeem_license_code', {
            p_code: trimmedCode,
        });

        if (error) {
            return { success: false, error: error.message };
        }

        const result = (data || {}) as { success?: boolean; error?: string };
        if (!result.success) {
            return { success: false, error: result.error || 'Invalid or already redeemed access code.' };
        }

        const updatedState = await this.checkAccess('refresh');
        return {
            success: true,
            accessState: updatedState,
        };
    }

    public async syncUserProfile(
        profile?: UserProfile
    ): Promise<{ success: boolean; error?: string; cloudSyncError?: string; licenseState?: AppAccessState }> {
        const userProfile = profile || this.getLocalProfileSafe();
        if (!userProfile) {
            return { success: false, error: 'No user profile found.' };
        }

        const normalized = normalizeUserProfile(userProfile);
        if (!normalized.success) {
            return { success: false, error: 'error' in normalized ? normalized.error : 'Invalid profile.' };
        }

        this.machineId = await this.getMachineId();

        try {
            const accessState = await this.checkAccess('refresh');
            return { success: true, licenseState: accessState };
        } catch (error: unknown) {
            const cloudSyncError = getErrorMessage(error);
            log.warn('Cloud profile sync skipped:', cloudSyncError);
            return { success: true, cloudSyncError, licenseState: this.currentState || undefined };
        }
    }

    private persistAndBroadcast(state: AppAccessState): void {
        this.currentState = state;
        this.credentials.setCachedAccessState(state);

        if (state.planStatus === 'beta' || state.planStatus === 'free') {
            this.credentials.setLicenseStatus('beta');
        } else if (state.planStatus === 'pro') {
            this.credentials.setLicenseStatus('paid');
        } else if (state.planStatus === 'trial') {
            this.credentials.setLicenseStatus('trial');
        } else {
            this.credentials.setLicenseStatus('expired');
        }

        this.credentials.setLicenseVerificationRecord({
            status: state.hasActiveAccess ? 'verified' : 'failed',
            verifiedAt: state.checkedAt,
            source: state.source === 'offline-grace' ? 'cache' : 'supabase',
        });

        this.broadcastAccessState(state);
    }

    private broadcastAccessState(state: AppAccessState): void {
        try {
            for (const win of BrowserWindow.getAllWindows()) {
                if (!win.isDestroyed()) {
                    win.webContents.send('access-state-changed', state);
                }
            }
        } catch {
            // BrowserWindow may not be initialized in standalone scripts
        }
    }

    private getLocalProfileSafe(): UserProfile | null {
        try {
            return DatabaseManager.getInstance().getUserProfile();
        } catch {
            return null;
        }
    }

    private getAppVersionSafe(): string {
        try {
            return app.getVersion();
        } catch {
            return launchConfig.version || '1.0.0';
        }
    }

    private async getMachineId(): Promise<string> {
        const cached = this.credentials.getMachineId();
        if (cached) return cached;
        try {
            const { machineIdSync } = require('node-machine-id') as { machineIdSync: (original: boolean) => string };
            const id = machineIdSync(true);
            this.credentials.setMachineId(id);
            return id;
        } catch {
            const fallbackId = `gw-${crypto.randomUUID()}`;
            this.credentials.setMachineId(fallbackId);
            return fallbackId;
        }
    }
}
