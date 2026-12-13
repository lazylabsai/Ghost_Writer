import { ipcMain } from 'electron';
import { GPUHelper } from '../utils/GPUHelper';
import axios from 'axios';
import { getErrorMessage } from '../../shared/errorUtils';

let systemHandlersInitialized = false;

export function setupSystemHandlers() {
    if (systemHandlersInitialized) return;
    systemHandlersInitialized = true;

    // 1. GPU Information
    ipcMain.handle('get-gpu-info', async () => {
        try {
            const gpu = await GPUHelper.detectGPU();
            return {
                success: true,
                info: gpu
            };
        } catch (error: unknown) {
            return {
                success: false,
                error: getErrorMessage(error)
            };
        }
    });

    // 2. Ollama Status
    ipcMain.handle('check-ollama-status', async () => {
        try {
            // Check if Ollama is responding on default port
            const response = await axios.get('http://127.0.0.1:11434/api/tags', { timeout: 2000 });
            return {
                success: true,
                running: true,
                models: response.data.models || []
            };
        } catch {
            return {
                success: true,
                running: false,
                error: 'Ollama not found on http://localhost:11434'
            };
        }
    });

    ipcMain.handle('native-audio-status', async () => {
        return { connected: true };
    });
}
