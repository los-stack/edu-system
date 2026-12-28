#!/usr/bin/env node
'use strict';

/**
 * Прості SQL-міграції для EPlatform.
 *
 * Команди:
 *   node scripts/migrate.js up      (default) — застосувати всі pending-міграції
 *   node scripts/migrate.js status            — показати стан
 *   node scripts/migrate.js down    [--yes]   — відкотити останню застосовану міграцію
 *
 * Міграції: apps/api/database/migrations/*.up.sql (+ необов'язкові *.down.sql).
 * Базова міграція 001_baseline_schema.up.sql відповідає apps/api/database/schema.sql.
 */

const fs = require('fs');
const path = require('path');
const { Client } = require('../apps/api/node_modules/pg');
const dotenv = require('../apps/api/node_modules/dotenv');

const ROOT_DIR = path.resolve(__dirname, '..');
const API_DIR = path.join(ROOT_DIR, 'apps', 'api');
const MIGRATIONS_DIR = path.join(API_DIR, 'database', 'migrations');
const SCHEMA_FILE = path.join(API_DIR, 'database', 'schema.sql');

dotenv.config({ path: path.join(API_DIR, '.env'), quiet: true });

function getDatabaseUrl() {
    const url = process.env.DATABASE_URL;
    if (!url) {
        throw new Error('DATABASE_URL is not defined. Create apps/api/.env (see apps/api/.env.example).');
    }
    return url;
}

function getClientConfig() {
    const ssl = process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false };
    return { connectionString: getDatabaseUrl(), ssl };
}

function listMigrations() {
    if (!fs.existsSync(MIGRATIONS_DIR)) return [];
    return fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((name) => /^\d+_.+\.up\.sql$/i.test(name))
        .sort((a, b) => a.localeCompare(b))
        .map((filename) => {
            const id = filename.replace(/\.up\.sql$/i, '');
            return {
                id,
                upFile: path.join(MIGRATIONS_DIR, filename),
                downFile: path.join(MIGRATIONS_DIR, `${id}.down.sql`)
            };
        });
}

async function ensureMigrationsTable(client) {
    await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            id TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
}

async function getApplied(client) {
    const res = await client.query('SELECT id, applied_at FROM schema_migrations ORDER BY id ASC');
    return res.rows;
}

async function tableExists(client, name) {
    const res = await client.query(
        `SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = $1
        ) AS exists`,
        [name]
    );
    return res.rows[0].exists === true;
}

async function bootstrapIfNeeded(client, migrations) {
    const applied = await getApplied(client);
    if (applied.length > 0) return { bootstrapped: false, applied };

    const baseline = migrations.find((m) => m.id === '001_baseline_schema');
    if (!baseline) return { bootstrapped: false, applied };

    // If DB was initialized from schema.sql before migrations existed, mark baseline as applied.
    const usersExists = await tableExists(client, 'users');
    const coursesExists = await tableExists(client, 'courses');
    if (usersExists && coursesExists) {
        await client.query(
            'INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING',
            [baseline.id]
        );
        console.log(`[migrate] Existing schema detected; marked ${baseline.id} as applied.`);
        return { bootstrapped: true, applied: await getApplied(client) };
    }

    return { bootstrapped: false, applied };
}

async function applyMigration(client, migration) {
    const sql = fs.readFileSync(migration.upFile, 'utf8');
    await client.query('BEGIN');
    try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
        await client.query('COMMIT');
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw error;
    }
}

async function revertMigration(client, migration) {
    if (!fs.existsSync(migration.downFile)) {
        throw new Error(`Down migration not found for ${migration.id}: ${migration.downFile}`);
    }
    const sql = fs.readFileSync(migration.downFile, 'utf8');
    await client.query('BEGIN');
    try {
        await client.query(sql);
        await client.query('DELETE FROM schema_migrations WHERE id = $1', [migration.id]);
        await client.query('COMMIT');
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw error;
    }
}

async function cmdStatus() {
    const migrations = listMigrations();
    const client = new Client(getClientConfig());
    await client.connect();
    try {
        await ensureMigrationsTable(client);
        await bootstrapIfNeeded(client, migrations);
        const appliedRows = await getApplied(client);
        const applied = new Map(appliedRows.map((row) => [row.id, row.applied_at]));

        console.log(`Migrations directory: ${path.relative(ROOT_DIR, MIGRATIONS_DIR)}`);
        if (migrations.length === 0) {
            console.log('No migrations found.');
            return;
        }
        for (const migration of migrations) {
            const at = applied.get(migration.id);
            const mark = at ? 'APPLIED' : 'PENDING';
            const suffix = at ? ` (${new Date(at).toISOString()})` : '';
            console.log(`${mark}  ${migration.id}${suffix}`);
        }
        const pending = migrations.filter((m) => !applied.has(m.id)).length;
        console.log(`Total: ${migrations.length}, applied: ${applied.size}, pending: ${pending}`);
    } finally {
        await client.end();
    }
}

async function cmdUp() {
    const migrations = listMigrations();
    if (migrations.length === 0) {
        console.log('[migrate] No migrations found.');
        return;
    }

    // Ensure DB exists/connection works.
    const client = new Client(getClientConfig());
    await client.connect();
    try {
        await ensureMigrationsTable(client);
        await bootstrapIfNeeded(client, migrations);
        const appliedRows = await getApplied(client);
        const applied = new Set(appliedRows.map((row) => row.id));

        const pending = migrations.filter((m) => !applied.has(m.id));
        if (pending.length === 0) {
            console.log('[migrate] Database is up to date.');
            return;
        }

        for (const migration of pending) {
            console.log(`[migrate] Applying ${migration.id}...`);
            await applyMigration(client, migration);
            console.log(`[migrate] Applied ${migration.id}.`);
        }

        console.log(`[migrate] Done. Applied ${pending.length} migration(s).`);
    } finally {
        await client.end();
    }
}

async function cmdDown() {
    const yes = process.argv.includes('--yes');
    const migrations = listMigrations();
    const client = new Client(getClientConfig());
    await client.connect();
    try {
        await ensureMigrationsTable(client);
        await bootstrapIfNeeded(client, migrations);
        const appliedRows = await getApplied(client);
        if (appliedRows.length === 0) {
            console.log('[migrate] No applied migrations to roll back.');
            return;
        }

        const last = appliedRows[appliedRows.length - 1];
        const migration = migrations.find((m) => m.id === last.id);
        if (!migration) {
            throw new Error(`Applied migration ${last.id} not found in migrations directory.`);
        }

        if (migration.id === '001_baseline_schema' && !yes) {
            throw new Error(
                'Refusing to roll back baseline migration without --yes (this DROPS all project tables). ' +
                'Use: node scripts/migrate.js down --yes'
            );
        }

        console.log(`[migrate] Rolling back ${migration.id}...`);
        await revertMigration(client, migration);
        console.log(`[migrate] Rolled back ${migration.id}.`);
    } finally {
        await client.end();
    }
}

async function main() {
    const command = (process.argv[2] || 'up').toLowerCase();
    if (command === 'status') return cmdStatus();
    if (command === 'up') return cmdUp();
    if (command === 'down') return cmdDown();

    console.error(`Unknown command: ${command}`);
    console.error('Usage: node scripts/migrate.js [up|status|down] [--yes]');
    process.exit(1);
}

main().catch((error) => {
    console.error('[migrate] Error:', error.message);
    process.exit(1);
});
