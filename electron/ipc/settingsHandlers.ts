import { BrowserWindow, ipcMain } from 'electron';
import type { AppSettingsPatch } from '../../shared/appSettings';
import type { AppState } from '../main';

let settingsHandlersInitialized = false;

function broadcastSettingsChanged(settings: ReturnType<AppState['settingsStore']['get']>): void {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
            window.webContents.send('app-settings-changed', settings);
        }
    }
}

export function registerSettingsHandlers(appState: AppState): void {
    if (settingsHandlersInitialized) {
        return;
    }
    settingsHandlersInitialized = true;

    ipcMain.handle('get-app-settings', () => appState.settingsStore.get());
    ipcMain.handle('update-app-settings', (_event, patch: AppSettingsPatch) => {
        const settings = appState.settingsStore.update(patch);
        broadcastSettingsChanged(settings);
        return settings;
    });
    ipcMain.handle('migrate-renderer-settings', (_event, patch: AppSettingsPatch) => {
        const settings = appState.settingsStore.migrateRendererPreferences(patch);
        broadcastSettingsChanged(settings);
        return settings;
    });
}
