#!/usr/bin/env node
'use strict';

/**
 * Керування ізольованою тестовою БД.
 *
 * За замовчуванням назва тестової БД утворюється з DATABASE_URL додаванням
 * суфікса `_test` (наприклад, edu_system_dev -> edu_system_test). Можна явно
 * задати TEST_DATABASE_URL, але її назва також має закінчуватися на `_test`,
 * щоб випадково не очистити dev/prod базу.
 *
 * Використання як модуля:
 *   const { createTestDatabase, dropTestDatabase } = require('./scripts/test-db');
 *
 * CLI:
 *   node scripts/test-db.js create
 *   node scripts/test-db.js drop
 */

const path = require('path');
const { spawnSync } = require('child_process');
const dotenv = require('../apps/api/node_modules/dotenv');
const { Client } = require('../apps/api/node_modules/pg');

const ROOT_DIR = path.resolve(__dirname, '..');
const API_ENV_FILE = path.join(ROOT_DIR, 'apps', 'api', '.env');
const MIGRATE_SCRIPT = path.join(ROOT_DIR, 'scripts', 'migrate.js');
const DB_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function loadApiEnv() {
    dotenv.config({ path: API_ENV_FILE, quiet: true });
}

loadApiEnv();

function resolveSsl(env) {
    return env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false };
}

function extractDatabaseName(url) {
    return decodeURIComponent(url.pathname.replace(/^\//, ''));
}

function buildAdminUrl(testUrl, env) {
    const explicit = typeof env.TEST_DB_ADMIN_URL === 'string'
        ? env.TEST_DB_ADMIN_URL.trim()
        : '';
    if (explicit) {
        return explicit;
    }
    const adminUrl = new URL(testUrl);
    adminUrl.pathname = '/postgres';
    return adminUrl.toString();
}

function resolveTestDatabaseConfig(env = process.env) {
    const baseUrlValue = typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL.trim() : '';
    const explicitTestUrl = typeof env.TEST_DATABASE_URL === 'string' ? env.TEST_DATABASE_URL.trim() : '';

    if (!explicitTestUrl && !baseUrlValue) {
        throw new Error(
            'DATABASE_URL or TEST_DATABASE_URL is required. Create apps/api/.env (see apps/api/.env.example).'
        );
    }

    let testUrl;
    let databaseName;

    if (explicitTestUrl) {
        testUrl = new URL(explicitTestUrl);
        databaseName = extractDatabaseName(testUrl);
    } else {
        testUrl = new URL(baseUrlValue);
        const baseName = extractDatabaseName(testUrl) || 'edu_system';
        databaseName = baseName.endsWith('_test') ? baseName : `${baseName}_test`;
        testUrl.pathname = `/${databaseName}`;
    }

    if (!DB_NAME_PATTERN.test(databaseName)) {
        throw new Error(`Invalid test database name "${databaseName}". Use only letters, digits and underscores.`);
    }
    if (!databaseName.endsWith('_test')) {
        throw new Error(
            `Refusing to use "${databaseName}" as a test database: its name must end with "_test".`
        );
    }
    if (baseUrlValue) {
        const devDbName = extractDatabaseName(new URL(baseUrlValue));
        if (devDbName === databaseName) {
            throw new Error(
                `Refusing to use "${databaseName}" for tests: it matches DATABASE_URL and could contain real data.`
            );
        }
    }

    const normalizedTestUrl = testUrl.toString();
    return {
        testUrl: normalizedTestUrl,
        adminUrl: buildAdminUrl(normalizedTestUrl, env),
        databaseName,
        ssl: resolveSsl(env),
        host: testUrl.hostname,
        port: testUrl.port || '5432'
    };
}

function runMigrations(config, env) {
    const result = spawnSync(process.execPath, [MIGRATE_SCRIPT, 'up'], {
        cwd: ROOT_DIR,
        env: {
            ...process.env,
            ...env,
            DATABASE_URL: config.testUrl,
            DATABASE_SSL: config.ssl === false ? 'false' : 'true'
        },
        encoding: 'utf8'
    });
    if (result.error) {
        throw new Error(`Не вдалося запустити міграції тестової БД: ${result.error.message}`);
    }
    if (result.status !== 0) {
        const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
        throw new Error(`Міграції тестової БД завершилися з кодом ${result.status}: ${output}`);
    }
}

async function createTestDatabase(env = process.env) {
    const config = resolveTestDatabaseConfig(env);
    const admin = new Client({ connectionString: config.adminUrl, ssl: config.ssl });
    await admin.connect();
    try {
        await admin.query(`DROP DATABASE IF EXISTS "${config.databaseName}" WITH (FORCE)`);
        await admin.query(`CREATE DATABASE "${config.databaseName}"`);
    } finally {
        await admin.end();
    }

    try {
        runMigrations(config, env);
    } catch (error) {
        await dropTestDatabase(env).catch(() => {});
        throw error;
    }

    return config;
}

async function dropTestDatabase(env = process.env) {
    const config = resolveTestDatabaseConfig(env);
    const admin = new Client({ connectionString: config.adminUrl, ssl: config.ssl });
    await admin.connect();
    try {
        await admin.query(`DROP DATABASE IF EXISTS "${config.databaseName}" WITH (FORCE)`);
    } finally {
        await admin.end();
    }
    return config;
}

async function main() {
    const command = (process.argv[2] || 'create').toLowerCase();
    if (command === 'create') {
        const config = await createTestDatabase(process.env);
        console.log(`[test-db] Створено та мігровано тестову БД "${config.databaseName}" (${config.host}:${config.port}).`);
        return;
    }
    if (command === 'drop') {
        const config = await dropTestDatabase(process.env);
        console.log(`[test-db] Видалено тестову БД "${config.databaseName}".`);
        return;
    }
    console.error('Usage: node scripts/test-db.js [create|drop]');
    process.exitCode = 1;
}

if (require.main === module) {
    main().catch((error) => {
        console.error(`[test-db] Error: ${error.message}`);
        process.exit(1);
    });
}

module.exports = {
    loadApiEnv,
    resolveTestDatabaseConfig,
    createTestDatabase,
    dropTestDatabase
};
