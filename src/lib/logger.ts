export interface RendererLogger {
  debug: (message: string, ...args: unknown[]) => void;
  info: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
}

function isVerboseLoggingEnabled(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      return window.localStorage.getItem('ghostwriter_debug_logs') === '1';
    }
  } catch {
    // Ignore storage/environment access errors in restricted contexts
  }
  return false;
}

export function createRendererLogger(module: string): RendererLogger {
  const prefix = `[${module}]`;

  return {
    debug(message: string, ...args: unknown[]): void {
      if (!isVerboseLoggingEnabled()) return;
      console.debug(prefix, message, ...args);
    },
    info(message: string, ...args: unknown[]): void {
      if (!isVerboseLoggingEnabled()) return;
      console.info(prefix, message, ...args);
    },
    warn(message: string, ...args: unknown[]): void {
      console.warn(prefix, message, ...args);
    },
    error(message: string, ...args: unknown[]): void {
      console.error(prefix, message, ...args);
    },
  };
}
