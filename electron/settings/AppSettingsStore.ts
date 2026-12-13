import {
    mergeAppSettings,
    normalizeAppSettings,
    type AppSettings,
    type AppSettingsPatch,
} from '../../shared/appSettings';
import type { CredentialsManager } from '../services/CredentialsManager';

export class AppSettingsStore {
    constructor(private readonly credentialsManager: CredentialsManager) {
        // Reading once performs the encrypted-store schema migration for older installs.
        this.credentialsManager.readAppSettingsSnapshot();
    }

    get(): AppSettings {
        return this.credentialsManager.readAppSettingsSnapshot();
    }

    update(patch: AppSettingsPatch): AppSettings {
        const next = mergeAppSettings(this.get(), patch);
        this.credentialsManager.writeAppSettingsSnapshot(next);
        return next;
    }

    migrateRendererPreferences(patch: AppSettingsPatch): AppSettings {
        if (this.credentialsManager.hasMigratedRendererSettings()) {
            return this.get();
        }

        const next = normalizeAppSettings({ ...this.get(), ...patch });
        this.credentialsManager.writeAppSettingsSnapshot(next, true);
        return next;
    }
}
