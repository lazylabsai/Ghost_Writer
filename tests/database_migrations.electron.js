const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const Database = require('better-sqlite3');
const {
    DATABASE_MIGRATIONS,
    LATEST_DATABASE_VERSION,
    migrateDatabase,
} = require('../dist-electron/electron/db/migrations/DatabaseMigrator.js');

const logger = {
    info() {},
    error() {},
};

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-writer-db-test-'));
const databasePath = path.join(temporaryDirectory, 'ghost-writer.db');
const database = new Database(databasePath);

let exitCode = 0;

try {
    database.exec(`
        CREATE TABLE meetings (
            id TEXT PRIMARY KEY,
            title TEXT,
            start_time INTEGER,
            duration_ms INTEGER,
            summary_json TEXT,
            created_at TEXT
        );
        CREATE TABLE transcripts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meeting_id TEXT,
            speaker TEXT,
            content TEXT,
            timestamp_ms INTEGER
        );
        INSERT INTO meetings (id, title) VALUES ('legacy', 'Legacy meeting');
    `);

    const result = migrateDatabase(database, databasePath, logger);
    assert.equal(result.fromVersion, 0);
    assert.equal(result.toVersion, LATEST_DATABASE_VERSION);
    assert.deepEqual(result.applied, DATABASE_MIGRATIONS.map(({ version }) => version));
    assert.ok(result.backupPath);
    assert.ok(fs.existsSync(result.backupPath));
    assert.equal(database.pragma('user_version', { simple: true }), LATEST_DATABASE_VERSION);
    assert.deepEqual(
        database.prepare('SELECT title FROM meetings WHERE id = ?').get('legacy'),
        { title: 'Legacy meeting' },
    );

    const meetingColumns = database.prepare('PRAGMA table_info(meetings)').all().map(({ name }) => name);
    const transcriptColumns = database.prepare('PRAGMA table_info(transcripts)').all().map(({ name }) => name);
    assert.ok(meetingColumns.includes('context_json'));
    assert.ok(transcriptColumns.includes('speaker_confidence'));
    assert.ok(database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'token_usage'",
    ).get());

    console.log('[DatabaseMigrations] Electron migration and backup test passed.');
} catch (error) {
    exitCode = 1;
    console.error(error);
} finally {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    app.exit(exitCode);
}
