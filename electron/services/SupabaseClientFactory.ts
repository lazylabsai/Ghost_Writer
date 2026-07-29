import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { launchConfig } from '../config/launchConfig';
import { logger } from '../utils/logger';

const log = logger.createChild('SupabaseClientFactory');

export interface SupabaseConfiguration {
    enabled: boolean;
    url?: string;
    key?: string;
    keyType?: 'publishable' | 'legacy-anon';
    error?: string;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
        const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
        return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    } catch {
        return null;
    }
}

export function validateSupabaseConfiguration(urlValue?: string, keyValue?: string): SupabaseConfiguration {
    const url = (urlValue || '').trim();
    const key = (keyValue || '').trim();

    if (!url || !key || /your[_-].*here|example\.com/i.test(`${url} ${key}`)) {
        return { enabled: false, error: 'Supabase public configuration is not set.' };
    }

    let parsedUrl: URL;
    try {
        parsedUrl = new URL(url);
    } catch {
        return { enabled: false, error: 'Supabase URL is invalid.' };
    }

    const isLocalDevelopment = ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname);
    if (parsedUrl.protocol !== 'https:' && !(isLocalDevelopment && parsedUrl.protocol === 'http:')) {
        return { enabled: false, error: 'Supabase URL must use HTTPS outside local development.' };
    }

    if (key.startsWith('sb_secret_')) {
        return { enabled: false, error: 'A Supabase secret key must never be bundled in a desktop application.' };
    }

    if (key.startsWith('sb_publishable_')) {
        return { enabled: true, url: parsedUrl.toString().replace(/\/$/, ''), key, keyType: 'publishable' };
    }

    const payload = decodeJwtPayload(key);
    if (payload?.role === 'service_role') {
        return { enabled: false, error: 'A Supabase service_role key must never be bundled in a desktop application.' };
    }
    if (payload?.role === 'anon') {
        return { enabled: true, url: parsedUrl.toString().replace(/\/$/, ''), key, keyType: 'legacy-anon' };
    }

    return {
        enabled: false,
        error: 'Supabase key must be a publishable key or legacy anon key.',
    };
}

export function resolveSupabaseConfiguration(): SupabaseConfiguration {
    const url =
        process.env.SUPABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        launchConfig.remoteServices.supabaseUrl;
    const key =
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        launchConfig.remoteServices.supabasePublishableKey ||
        launchConfig.remoteServices.supabaseAnonKey;
    return validateSupabaseConfiguration(url, key);
}

export function createSupabaseClientForDesktop(consumer: string): SupabaseClient | null {
    const configuration = resolveSupabaseConfiguration();
    if (!configuration.enabled || !configuration.url || !configuration.key) {
        log.warn(`${consumer} disabled: ${configuration.error || 'Supabase configuration unavailable.'}`);
        return null;
    }

    if (configuration.keyType === 'legacy-anon') {
        log.warn(`${consumer} is using a legacy Supabase anon key. Migrate to an sb_publishable_ key before legacy keys are retired.`);
    }

    return createClient(configuration.url, configuration.key, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
        },
        global: {
            headers: {
                'X-Client-Info': 'ghost-writer-desktop',
            },
        },
    });
}
