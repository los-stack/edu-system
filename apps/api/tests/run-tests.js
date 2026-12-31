#!/usr/bin/env node
'use strict';

/**
 * Запуск API-тестів на ізольованій тестовій БД.
 *
 * 1. Створює свіжу БД <name>_test (або TEST_DATABASE_URL) і застосовує міграції.
 * 2. Запускає node:test для всіх tests/*.test.js послідовно.
 * 3. Видаляє тестову БД після завершення (KEEP_TEST_DB=1 залишає її для налагодження).
 *
 * Dev/prod база з DATABASE_URL не використовується й не змінюється.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const { createTestDatabase, dropTestDatabase } = require('../../../scripts/test-db');

const API_DIR = path.resolve(__dirname, '..');
const TESTS_DIR = __dirname;
const KEEP_TEST_DB = process.env.KEEP_TEST_DB === '1';

function listTestFiles() {
    return fs
        .readdirSync(TESTS_DIR)
        .filter((name) => name.endsWith('.test.js'))
        .sort()
        .map((name) => path.join(TESTS_DIR, name));
}

function runNodeTest(testFiles, config) {
    const args = [
        '--test',
        '--test-concurrency=1',
        '--experimental-test-coverage',
        '--test-coverage-lines=70',
        '--test-coverage-functions=70',
        '--test-coverage-branches=60',
        '--test-coverage-include=controllers/*.js',
        '--test-coverage-include=services/*.js',
        '--test-coverage-include=routes/*.js',
        '--test-coverage-include=middlewares/*.js',
        '--test-coverage-include=utils/*.js',
        '--test-coverage-exclude=tests/**',
        ...testFiles
    ];

    const childEnv = {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: config.testUrl,
        DATABASE_SSL: config.ssl === false ? 'false' : 'true'
    };
    delete childEnv.SMTP_HOST;
    delete childEnv.TEST_DATABASE_URL;

    const result = spawnSync(process.execPath, args, {
        cwd: API_DIR,
        env: childEnv,
        stdio: 'inherit'
    });

    if (result.error) {
        throw new Error(`Не вдалося запустити тести API: ${result.error.message}`);
    }
    return result.status ?? 1;
}

async function main() {
    const testFiles = listTestFiles();
    if (testFiles.length === 0) {
        throw new Error('Не знайдено тестових файлів tests/*.test.js');
    }

    let exitCode = 1;
    let config = null;
    try {
        config = await createTestDatabase(process.env);
        console.log(
            `[test-api] Ізольована тестова БД "${config.databaseName}" (${config.host}:${config.port}) готова.`
        );
        exitCode = runNodeTest(testFiles, config);
    } finally {
        if (config && !KEEP_TEST_DB) {
            try {
                await dropTestDatabase(process.env);
                console.log(`[test-api] Тестову БД "${config.databaseName}" видалено.`);
            } catch (error) {
                console.error(`[test-api] Не вдалося видалити тестову БД: ${error.message}`);
                if (exitCode === 0) exitCode = 1;
            }
        } else if (config && KEEP_TEST_DB) {
            console.log(`[test-api] KEEP_TEST_DB=1: тестову БД "${config.databaseName}" залишено.`);
        }
    }

    process.exit(exitCode);
}

main().catch((error) => {
    console.error(`[test-api] Error: ${error.message}`);
    process.exit(1);
});
