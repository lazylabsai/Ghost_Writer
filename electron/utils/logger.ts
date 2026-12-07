/**
 * Structured Logger for Ghost Writer
 * Production-grade logging with levels, timestamps, file rotation, and context.
 */

import path from 'path';
import fs from 'fs';

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  FATAL = 4,
}

const LOG_LEVEL_NAMES: Record<LogLevel, string> = {
  [LogLevel.DEBUG]: 'DEBUG',
  [LogLevel.INFO]: 'INFO',
  [LogLevel.WARN]: 'WARN',
  [LogLevel.ERROR]: 'ERROR',
  [LogLevel.FATAL]: 'FATAL',
};

interface LogEntry {
  timestamp: string;
  level: string;
  module: string;
  message: string;
  data?: Record<string, unknown>;
  error?: { message: string; stack?: string };
}

interface ConsoleWithOriginals extends Console {
  _originalLog?: typeof console.log;
  _originalWarn?: typeof console.warn;
  _originalError?: typeof console.error;
}

const MAX_LOG_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_LOG_FILES = 5;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Error);
}

function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.stack || arg.message;
  if (typeof arg === 'object' && arg !== null) {
    try {
      return JSON.stringify(arg);
    } catch {
      return String(arg);
    }
  }
  return String(arg);
}

function resolveArgs(message: string, args: unknown[]): { message: string; data?: Record<string, unknown> } {
  if (args.length === 0) {
    return { message };
  }
  if (args.length === 1 && isPlainRecord(args[0])) {
    return { message, data: args[0] };
  }
  const suffix = args.map(formatLogArg).join(' ');
  return { message: message ? `${message} ${suffix}` : suffix };
}

export class Logger {
  private static instance: Logger;
  private initialized = false;
  private minLevel: LogLevel = LogLevel.INFO;
  private logDir: string = '';
  private logFilePath: string = '';
  private writeStream: fs.WriteStream | null = null;

  private constructor() {}

  static getInstance(): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger();
    }
    return Logger.instance;
  }

  private resolveDefaultLogDir(): string | null {
    try {
      const electronModule = require('electron') as
        | { app?: { getPath?: (name: string) => string } }
        | string
        | undefined;
      if (
        typeof electronModule === 'object' &&
        electronModule !== null &&
        typeof electronModule.app?.getPath === 'function'
      ) {
        return path.join(electronModule.app.getPath('userData'), 'logs');
      }
    } catch {
      // Running outside Electron (e.g. plain Node tests or Vitest)
    }
    return null;
  }

  init(options?: { minLevel?: LogLevel; logDir?: string }): void {
    if (this.initialized) return;

    const isDev = process.env.NODE_ENV === 'development';
    this.minLevel = options?.minLevel ?? (isDev ? LogLevel.DEBUG : LogLevel.INFO);

    try {
      const resolvedDir = options?.logDir ?? this.resolveDefaultLogDir();
      if (!resolvedDir) {
        this.initialized = true;
        return;
      }
      this.logDir = resolvedDir;
      if (!fs.existsSync(this.logDir)) {
        fs.mkdirSync(this.logDir, { recursive: true });
      }
      this.logFilePath = path.join(this.logDir, 'ghost-writer.log');
      this.rotateIfNeeded();
      this.writeStream = fs.createWriteStream(this.logFilePath, { flags: 'a' });
      this.initialized = true;
    } catch {
      this.initialized = true; // Allow app to continue without file logging
    }
  }

  private rotateIfNeeded(): void {
    try {
      if (!fs.existsSync(this.logFilePath)) return;
      const stats = fs.statSync(this.logFilePath);
      if (stats.size < MAX_LOG_SIZE) return;

      // Rotate files: ghost-writer.4.log -> delete, 3->4, 2->3, 1->2, current->1
      for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
        const older = path.join(this.logDir, `ghost-writer.${i}.log`);
        const newer = path.join(this.logDir, `ghost-writer.${i + 1}.log`);
        if (fs.existsSync(older)) {
          if (i === MAX_LOG_FILES - 1) fs.unlinkSync(older);
          else fs.renameSync(older, newer);
        }
      }
      fs.renameSync(this.logFilePath, path.join(this.logDir, 'ghost-writer.1.log'));
    } catch { /* rotation failure is non-critical */ }
  }

  private write(level: LogLevel, module: string, message: string, data?: Record<string, unknown>, error?: Error): void {
    if (level < this.minLevel) return;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: LOG_LEVEL_NAMES[level],
      module,
      message,
    };
    if (data) entry.data = data;
    if (error) entry.error = { message: error.message, stack: error.stack };

    const consoleMsg = `[${entry.timestamp}] [${entry.level}] [${entry.module}] ${entry.message}`;
    if (level >= LogLevel.ERROR) {
      process.stderr.write(consoleMsg + (error ? `\n${error.stack || error.message}` : '') + '\n');
    } else {
      process.stdout.write(consoleMsg + '\n');
    }

    if (this.writeStream && !this.writeStream.destroyed) {
      try { this.writeStream.write(JSON.stringify(entry) + '\n'); } catch { /* ignore */ }
    }
  }

  createChild(module: string): ModuleLogger {
    return new ModuleLogger(this, module);
  }

  _write(level: LogLevel, module: string, message: string, data?: Record<string, unknown>, error?: Error): void {
    this.write(level, module, message, data, error);
  }

  close(): void {
    if (this.writeStream) {
      this.writeStream.end();
      this.writeStream = null;
    }
  }
}

export class ModuleLogger {
  constructor(private parent: Logger, private module: string) {}

  debug(message: string, ...args: unknown[]): void {
    const resolved = resolveArgs(message, args);
    this.parent._write(LogLevel.DEBUG, this.module, resolved.message, resolved.data);
  }

  info(message: string, ...args: unknown[]): void {
    const resolved = resolveArgs(message, args);
    this.parent._write(LogLevel.INFO, this.module, resolved.message, resolved.data);
  }

  warn(message: string, ...args: unknown[]): void {
    const resolved = resolveArgs(message, args);
    this.parent._write(LogLevel.WARN, this.module, resolved.message, resolved.data);
  }

  error(message: string, error?: unknown, ...extra: unknown[]): void {
    const err = error instanceof Error ? error : error !== undefined ? new Error(formatLogArg(error)) : undefined;
    if (extra.length === 1 && isPlainRecord(extra[0])) {
      this.parent._write(LogLevel.ERROR, this.module, message, extra[0], err);
      return;
    }
    const finalMessage = extra.length > 0 ? `${message} ${extra.map(formatLogArg).join(' ')}` : message;
    this.parent._write(LogLevel.ERROR, this.module, finalMessage, undefined, err);
  }

  fatal(message: string, error?: unknown, ...extra: unknown[]): void {
    const err = error instanceof Error ? error : error !== undefined ? new Error(formatLogArg(error)) : undefined;
    if (extra.length === 1 && isPlainRecord(extra[0])) {
      this.parent._write(LogLevel.FATAL, this.module, message, extra[0], err);
      return;
    }
    const finalMessage = extra.length > 0 ? `${message} ${extra.map(formatLogArg).join(' ')}` : message;
    this.parent._write(LogLevel.FATAL, this.module, finalMessage, undefined, err);
  }
}

export const logger = Logger.getInstance();

/**
 * Install global console overrides that route through the structured logger.
 * Call once at app startup to capture console.log/warn/error from all modules.
 */
export function installConsoleOverrides(): void {
  const log = logger.createChild('Console');

  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;

  console.log = (...args: unknown[]) => {
    const msg = args.map(a => (a instanceof Error) ? a.stack || a.message : (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    log.info(msg);
  };

  console.warn = (...args: unknown[]) => {
    const msg = args.map(a => (a instanceof Error) ? a.stack || a.message : (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    log.warn(msg);
  };

  console.error = (...args: unknown[]) => {
    const msg = args.map(a => (a instanceof Error) ? a.stack || a.message : (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    log.error(msg);
  };

  // Preserve original console for direct output
  const consoleExt = console as ConsoleWithOriginals;
  consoleExt._originalLog = originalLog;
  consoleExt._originalWarn = originalWarn;
  consoleExt._originalError = originalError;
}
