import type { NativeAudioDeviceInfo, NativeAudioModuleBindings } from './nativeAudioTypes';
import { logger } from '../utils/logger';
const log = logger.createChild('AudioDevices');

let NativeModule: NativeAudioModuleBindings | null = null;

try {
    NativeModule = require('ghost-writer-audio') as NativeAudioModuleBindings;
} catch (e) {
    log.error('Failed to load native module:', e);
}

const { getInputDevices, getOutputDevices } = NativeModule || {};

export type AudioDevice = NativeAudioDeviceInfo;

export class AudioDevices {
    public static getInputDevices(): AudioDevice[] {
        if (!getInputDevices) {
            log.warn('Native functionality not available');
            return [];
        }
        try {
            return getInputDevices();
        } catch (e) {
            log.error('Failed to get input devices:', e);
            return [];
        }
    }

    public static getOutputDevices(): AudioDevice[] {
        if (!getOutputDevices) {
            log.warn('Native functionality not available');
            return [];
        }
        try {
            return getOutputDevices();
        } catch (e) {
            log.error('Failed to get output devices:', e);
            return [];
        }
    }
}
