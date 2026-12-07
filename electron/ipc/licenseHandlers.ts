/**
 * License IPC Handlers — Bridge between React UI and LicenseManager
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { LicenseManager } from '../services/LicenseManager';
import { logger } from '../utils/logger';
const log = logger.createChild('licenseHandlers');

export function registerLicenseHandlers(): void {
    const safeHandle = (
        channel: string,
        handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
    ) => {
        try {
            ipcMain.handle(channel, handler);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            if (message.includes('Attempted to register a second handler')) {
                log.info(`[IPC] Handler for '${channel}' already registered, skipping`);
            }
        }
    };

    const license = LicenseManager.getInstance();

    safeHandle('get-license-status', async () => {
        return await license.checkAccess('app_launch');
    });

    safeHandle('refresh-license', async () => {
        return await license.checkAccess('refresh');
    });

    safeHandle('open-checkout-url', async () => {
        return await license.openCheckoutUrl();
    });

    safeHandle('redeem-license-code', async (_event, code: unknown) => {
        return await license.redeemLicenseCode(typeof code === 'string' ? code : '');
    });
}
