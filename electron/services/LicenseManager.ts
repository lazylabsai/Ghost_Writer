/**
 * LicenseManager - Manages Ghost Writer's free-edition installation state and optional cloud profile sync.
 */

import { app } from 'electron';
import { SupabaseClient } from '@supabase/supabase-js';
import { CredentialsManager } from './CredentialsManager';
import { DatabaseManager, UserProfile } from '../db/DatabaseManager';
import { normalizeEmail, normalizeUserProfile } from '../utils/userIdentity';
import * as crypto from 'crypto';
import { createSupabaseClientForDesktop } from './SupabaseClientFactory';
import { logger } from '../utils/logger';
const log = logger.createChild('LicenseManager');

export interface LicenseState {
    status: 'beta' | 'trial' | 'paid' | 'expired';
    remainingDays: number;
    isBetaUser: boolean;
    betaUsersCount: number;
    machineId: string;
    isServiceActive?: boolean;
    maintenanceMessage?: string;
}

export class LicenseManager {
    private static instance: LicenseManager;
    private supabase: SupabaseClient | null = null;
    private supabaseInitialized: boolean = false;
    private credentials: CredentialsManager;
    private machineId: string = '';
    private currentState: LicenseState | null = null;

    private constructor() {
        this.credentials = CredentialsManager.getInstance();
    }

    private getSupabaseClient(): SupabaseClient | null {
        if (!this.supabaseInitialized) {
            this.supabase = createSupabaseClientForDesktop('LicenseManager');
            this.supabaseInitialized = true;
        }
        return this.supabase;
    }

    public static getInstance(): LicenseManager {
        if (!LicenseManager.instance) {
            LicenseManager.instance = new LicenseManager();
        }
        return LicenseManager.instance;
    }

    /**
     * Initialize and return the local free-edition state on startup.
     */
    public async checkLicense(): Promise<LicenseState> {
        try {
            this.machineId = await this.getMachineId();
            const freeState: LicenseState = {
                status: 'beta',
                remainingDays: 0,
                isBetaUser: true,
                betaUsersCount: 0,
                machineId: this.machineId,
                isServiceActive: true,
                maintenanceMessage: '',
            };
            this.currentState = freeState;
            this.credentials.setLicenseStatus('beta');
            this.credentials.setLicenseVerificationRecord({
                status: 'disabled',
                verifiedAt: new Date().toISOString(),
                source: 'beta-free',
            });
            return freeState;
        } catch {
            this.currentState = {
                status: 'beta',
                remainingDays: 0,
                isBetaUser: true,
                betaUsersCount: 0,
                machineId: this.machineId,
                isServiceActive: true,
                maintenanceMessage: '',
            };
            return this.currentState;
        }
    }

    public getState(): LicenseState | null {
        return this.currentState;
    }

    public async syncUserProfile(
        profile?: UserProfile
    ): Promise<{ success: boolean; error?: string; cloudSyncError?: string; licenseState?: LicenseState }> {
        const userProfile = profile || DatabaseManager.getInstance().getUserProfile();
        if (!userProfile) {
            return { success: false, error: 'No user profile found.' };
        }

        const normalized = normalizeUserProfile(userProfile);
        if (!normalized.success) {
            return { success: false, error: 'error' in normalized ? normalized.error : 'Invalid profile.' };
        }

        await this.getMachineId().then((id) => { this.machineId = id; });

        try {
            await this.syncCloudUserProfile(normalized.profile);
        } catch (error: unknown) {
            const cloudSyncError = error instanceof Error ? error.message : 'Cloud profile sync failed.';
            log.warn('Supabase profile sync skipped:', cloudSyncError);

            const licenseState = await this.checkLicense();
            return { success: true, cloudSyncError, licenseState };
        }

        const licenseState = await this.checkLicense();
        return { success: true, licenseState };
    }

    private async getMachineId(): Promise<string> {
        const cached = this.credentials.getMachineId();
        if (cached) return cached;
        try {
            const { machineIdSync } = require('node-machine-id');
            const id = machineIdSync(true);
            this.credentials.setMachineId(id);
            return id;
        } catch {
            const fallbackId = `gw-${crypto.randomUUID()}`;
            this.credentials.setMachineId(fallbackId);
            return fallbackId;
        }
    }

    private async syncCloudUserProfile(profile: {
        fullName: string;
        preferredName: string;
        email: string;
        normalizedEmail: string;
        currentRole: string;
        company: string;
        targetRole: string;
    }): Promise<void> {
        const appVersion = app.getVersion();
        const osInfo = `${process.platform}-${process.arch}`;
        const payload = {
            p_email: normalizeEmail(profile.normalizedEmail || profile.email),
            p_full_name: profile.fullName,
            p_preferred_name: profile.preferredName || null,
            p_current_role: profile.currentRole || null,
            p_company: profile.company || null,
            p_target_role: profile.targetRole || null,
            p_machine_id: this.machineId,
            p_version: appVersion,
            p_os: osInfo,
        };

        const supabase = this.requireSupabase('Profile sync');
        const rpcResult = await supabase.rpc('upsert_user_profile_by_email', payload);
        if (!rpcResult.error) {
            return;
        }
        throw new Error(`Supabase profile RPC failed: ${rpcResult.error.message}`);
    }

    private requireSupabase(operation: string): SupabaseClient {
        const supabase = this.getSupabaseClient();
        if (!supabase) {
            throw new Error(`${operation} is unavailable because Supabase public configuration is missing or unsafe.`);
        }
        return supabase;
    }
}
