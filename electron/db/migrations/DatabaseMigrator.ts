import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export interface DatabaseMigration {
    readonly version: number;
    readonly name: string;
    readonly up: (database: Database.Database) => void;
}

export interface MigrationLogger {
    info(message: string, context?: unknown): void;
    error(message: string, error?: unknown): void;
}

export interface MigrationResult {
    fromVersion: number;
    toVersion: number;
    applied: number[];
    backupPath: string | null;
}

export class DatabaseMigrationError extends Error {
    constructor(
        message: string,
        public readonly backupPath: string | null,
        options?: ErrorOptions,
    ) {
        super(message, options);
        this.name = 'DatabaseMigrationError';
    }
}

const quoteIdentifier = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`;

function tableExists(database: Database.Database, tableName: string): boolean {
    return Boolean(database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
    ).get(tableName));
}

function columnExists(database: Database.Database, tableName: string, columnName: string): boolean {
    if (!tableExists(database, tableName)) {
        return false;
    }

    const columns = database.prepare(`PRAGMA table_info(${quoteIdentifier(tableName)})`).all() as Array<{
        name: string;
    }>;
    return columns.some((column) => column.name === columnName);
}

function addColumn(
    database: Database.Database,
    tableName: string,
    columnName: string,
    declaration: string,
): void {
    if (!columnExists(database, tableName, columnName)) {
        database.exec(
            `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${quoteIdentifier(columnName)} ${declaration}`,
        );
    }
}

export const DATABASE_MIGRATIONS: readonly DatabaseMigration[] = [
    {
        version: 1,
        name: 'create-core-meeting-schema',
        up(database) {
            database.exec(`
                CREATE TABLE IF NOT EXISTS meetings (
                    id TEXT PRIMARY KEY,
                    title TEXT,
                    start_time INTEGER,
                    duration_ms INTEGER,
                    summary_json TEXT,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    calendar_event_id TEXT,
                    source TEXT,
                    screenshots_json TEXT
                );

                CREATE TABLE IF NOT EXISTS transcripts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    meeting_id TEXT,
                    speaker TEXT,
                    content TEXT,
                    timestamp_ms INTEGER,
                    segment_id TEXT,
                    start_timestamp_ms INTEGER,
                    end_timestamp_ms INTEGER,
                    source TEXT,
                    stt_provider TEXT,
                    diarization_provider TEXT,
                    speaker_id TEXT,
                    speaker_confidence REAL,
                    transcript_confidence REAL,
                    overlap INTEGER DEFAULT 0,
                    is_final INTEGER DEFAULT 1,
                    FOREIGN KEY(meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS ai_interactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    meeting_id TEXT,
                    type TEXT,
                    timestamp INTEGER,
                    user_query TEXT,
                    ai_response TEXT,
                    metadata_json TEXT,
                    FOREIGN KEY(meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS user_profile (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    full_name TEXT NOT NULL,
                    preferred_name TEXT,
                    email TEXT,
                    email_normalized TEXT,
                    current_role TEXT,
                    company TEXT,
                    target_role TEXT,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
            `);
        },
    },
    {
        version: 2,
        name: 'normalize-legacy-meeting-and-transcript-columns',
        up(database) {
            addColumn(database, 'meetings', 'calendar_event_id', 'TEXT');
            addColumn(database, 'meetings', 'source', 'TEXT');
            addColumn(database, 'meetings', 'context_json', 'TEXT');
            addColumn(database, 'meetings', 'is_processed', 'INTEGER DEFAULT 1');
            addColumn(database, 'meetings', 'screenshots_json', 'TEXT');

            addColumn(database, 'transcripts', 'segment_id', 'TEXT');
            addColumn(database, 'transcripts', 'start_timestamp_ms', 'INTEGER');
            addColumn(database, 'transcripts', 'end_timestamp_ms', 'INTEGER');
            addColumn(database, 'transcripts', 'source', 'TEXT');
            addColumn(database, 'transcripts', 'stt_provider', 'TEXT');
            addColumn(database, 'transcripts', 'diarization_provider', 'TEXT');
            addColumn(database, 'transcripts', 'speaker_id', 'TEXT');
            addColumn(database, 'transcripts', 'speaker_confidence', 'REAL');
            addColumn(database, 'transcripts', 'transcript_confidence', 'REAL');
            addColumn(database, 'transcripts', 'overlap', 'INTEGER DEFAULT 0');
            addColumn(database, 'transcripts', 'is_final', 'INTEGER DEFAULT 1');

            database.exec(
                'CREATE INDEX IF NOT EXISTS idx_transcripts_segment_id ON transcripts(segment_id) WHERE segment_id IS NOT NULL',
            );
        },
    },
    {
        version: 3,
        name: 'create-semantic-search-schema',
        up(database) {
            database.exec(`
                CREATE TABLE IF NOT EXISTS chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    meeting_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    speaker TEXT,
                    start_timestamp_ms INTEGER,
                    end_timestamp_ms INTEGER,
                    cleaned_text TEXT NOT NULL,
                    token_count INTEGER NOT NULL,
                    embedding BLOB,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS chunk_summaries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    meeting_id TEXT NOT NULL UNIQUE,
                    summary_text TEXT NOT NULL,
                    embedding BLOB,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS embedding_queue (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    meeting_id TEXT NOT NULL,
                    chunk_id INTEGER,
                    status TEXT DEFAULT 'pending',
                    retry_count INTEGER DEFAULT 0,
                    error_message TEXT,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    processed_at TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_chunks_meeting ON chunks(meeting_id);
            `);
        },
    },
    {
        version: 4,
        name: 'create-token-usage-schema',
        up(database) {
            database.exec(`
                CREATE TABLE IF NOT EXISTS token_usage (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    provider TEXT NOT NULL,
                    model TEXT NOT NULL,
                    input_tokens INTEGER NOT NULL,
                    output_tokens INTEGER NOT NULL,
                    cost REAL NOT NULL,
                    timestamp TEXT NOT NULL,
                    session_id TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_token_usage_timestamp ON token_usage(timestamp);
                CREATE INDEX IF NOT EXISTS idx_token_usage_provider ON token_usage(provider);
            `);
        },
    },
    {
        version: 5,
        name: 'normalize-user-email',
        up(database) {
            addColumn(database, 'user_profile', 'email_normalized', 'TEXT');
            database.exec(`
                UPDATE user_profile
                SET email_normalized = lower(trim(email))
                WHERE email IS NOT NULL
                  AND trim(email) != ''
                  AND (email_normalized IS NULL OR email_normalized = '');

                CREATE UNIQUE INDEX IF NOT EXISTS idx_user_profile_email_normalized
                ON user_profile(email_normalized)
                WHERE email_normalized IS NOT NULL;
            `);
        },
    },
    {
        version: 6,
        name: 'add-meeting-user-notes-and-template',
        up(database) {
            addColumn(database, 'meetings', 'user_notes', 'TEXT');
            addColumn(database, 'meetings', 'summary_template', 'TEXT');
        },
    },
];

export const LATEST_DATABASE_VERSION = DATABASE_MIGRATIONS.at(-1)?.version ?? 0;

function createBackup(database: Database.Database, databasePath: string, fromVersion: number): string | null {
    if (!fs.existsSync(databasePath)) {
        return null;
    }

    database.pragma('wal_checkpoint(FULL)');
    const backupDirectory = path.join(path.dirname(databasePath), 'database-backups');
    fs.mkdirSync(backupDirectory, { recursive: true });
    const timestamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
    const backupPath = path.join(
        backupDirectory,
        `${path.basename(databasePath)}.v${fromVersion}.${timestamp}.bak`,
    );
    fs.copyFileSync(databasePath, backupPath);
    return backupPath;
}

function validateMigrationSequence(migrations: readonly DatabaseMigration[]): void {
    const versions = migrations.map((migration) => migration.version);
    if (new Set(versions).size !== versions.length) {
        throw new Error('Database migration versions must be unique.');
    }

    for (let index = 1; index < versions.length; index += 1) {
        if (versions[index] <= versions[index - 1]) {
            throw new Error('Database migrations must be ordered by ascending version.');
        }
    }
}

export function migrateDatabase(
    database: Database.Database,
    databasePath: string,
    logger: MigrationLogger,
    migrations: readonly DatabaseMigration[] = DATABASE_MIGRATIONS,
): MigrationResult {
    validateMigrationSequence(migrations);

    const fromVersion = database.pragma('user_version', { simple: true }) as number;
    const pending = migrations.filter((migration) => migration.version > fromVersion);
    if (pending.length === 0) {
        return {
            fromVersion,
            toVersion: fromVersion,
            applied: [],
            backupPath: null,
        };
    }

    let backupPath: string | null = null;
    try {
        backupPath = createBackup(database, databasePath, fromVersion);
        const applyPending = database.transaction(() => {
            for (const migration of pending) {
                logger.info(`Applying database migration ${migration.version}: ${migration.name}`);
                migration.up(database);
                database.pragma(`user_version = ${migration.version}`);
            }

            const integrity = database.pragma('integrity_check', { simple: true });
            if (integrity !== 'ok') {
                throw new Error(`SQLite integrity check failed: ${String(integrity)}`);
            }
        });
        applyPending();
    } catch (error) {
        logger.error('Database migration failed; SQLite rolled back the transaction', error);
        throw new DatabaseMigrationError(
            'Failed to migrate the local database. The original database was left unchanged.',
            backupPath,
            { cause: error },
        );
    }

    const toVersion = pending.at(-1)?.version ?? fromVersion;
    return {
        fromVersion,
        toVersion,
        applied: pending.map((migration) => migration.version),
        backupPath,
    };
}
