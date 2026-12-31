#!/usr/bin/env node
'use strict';

/**
 * Запуск E2E-тестів Playwright на ізольованій тестовій БД.
 *
 * Оркестратор:
 * 1. Створює свіжу БД <name>_e2e_test (або E2E_DATABASE_URL) і застосовує міграції.
 * 2. Піднімає API та Vite dev-сервер на вільних локальних портах.
 * 3. Запускає Playwright із переданими аргументами.
 * 4. Зупиняє сервери, видаляє тестову БД і прибирає нові файли в apps/api/uploads.
 *
 * Dev/prod база з DATABASE_URL не використовується й не змінюється.
 */

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const dotenv = require('../apps/api/node_modules/dotenv');

const ROOT_DIR = path.resolve(__dirname, '..');
const API_DIR = path.join(ROOT_DIR, 'apps', 'api');
const WEB_DIR = path.join(ROOT_DIR, 'apps', 'web');
const UPLOADS_DIR = path.join(API_DIR, 'uploads');
const VITE_BIN = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
const PLAYWRIGHT_CLI = path.join(WEB_DIR, 'node_modules', '@playwright', 'test', 'cli.js');

dotenv.config({ path: path.join(API_DIR, '.env'), quiet: true });

const { createTestDatabase, dropTestDatabase } = require('./test-db');

function deriveE2eDatabaseUrl(env = process.env) {
    if (typeof env.E2E_DATABASE_URL === 'string' && env.E2E_DATABASE_URL.trim()) {
        return env.E2E_DATABASE_URL.trim();
    }

    const baseValue = typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL.trim() : '';
    if (!baseValue) {
        throw new Error(
            'DATABASE_URL or E2E_DATABASE_URL is required for E2E tests. Create apps/api/.env (see apps/api/.env.example).'
        );
    }

    const url = new URL(baseValue);
    const baseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
    if (!baseName) {
        throw new Error('DATABASE_URL does not contain a database name.');
    }

    const e2eName = baseName.endsWith('_e2e_test')
        ? baseName
        : (baseName.endsWith('_test')
            ? `${baseName.slice(0, -'_test'.length)}_e2e_test`
            : `${baseName}_e2e_test`);
    url.pathname = `/${e2eName}`;
    return url.toString();
}

function listUploads() {
    if (!fs.existsSync(UPLOADS_DIR)) return new Set();
    return new Set(fs.readdirSync(UPLOADS_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name));
}

function cleanupNewUploads(previousFiles) {
    if (!fs.existsSync(UPLOADS_DIR)) return;
    for (const entry of fs.readdirSync(UPLOADS_DIR, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (previousFiles.has(entry.name)) continue;
        fs.rmSync(path.join(UPLOADS_DIR, entry.name), { force: true });
    }
}

function getFreePorts(count) {
    return new Promise((resolve, reject) => {
        const servers = [];
        const ports = [];
        let settled = false;

        const closeAll = () => Promise.all(servers.map((server) => new Promise((done) => {
            server.close(() => done());
        })));

        const listenNext = () => {
            if (ports.length === count) {
                settled = true;
                closeAll().then(() => resolve(ports)).catch(reject);
                return;
            }
            const server = net.createServer();
            servers.push(server);
            server.once('error', (error) => {
                if (settled) return;
                settled = true;
                closeAll().then(() => reject(error)).catch(() => reject(error));
            });
            server.listen(0, '127.0.0.1', () => {
                const address = server.address();
                ports.push(address.port);
                listenNext();
            });
        };

        listenNext();
    });
}

function spawnManaged(label, command, args, options) {
    const child = spawn(command, args, {
        ...options,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
    });
    const output = [];
    const remember = (chunk) => {
        const text = chunk.toString();
        output.push(text);
        while (output.join('').length > 6000) {
            output.shift();
        }
    };
    child.stdout.on('data', remember);
    child.stderr.on('data', remember);
    return {
        child,
        label,
        output: () => output.join('').trim()
    };
}

function stopManaged(managed) {
    if (!managed || !managed.child || managed.child.exitCode !== null) return;
    const { pid } = managed.child;
    if (!pid) return;
    if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
        try {
            process.kill(-pid, 'SIGTERM');
        } catch {
            try {
                managed.child.kill('SIGTERM');
            } catch {
                // Процес уже завершився.
            }
        }
    }
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, managed, timeoutMs = 90000) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;

    while (Date.now() < deadline) {
        if (managed.child.exitCode !== null) {
            throw new Error(
                `${managed.label} завершився з кодом ${managed.child.exitCode}.\n${managed.output()}`
            );
        }
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
            if (response.ok) return;
            lastError = new Error(`HTTP ${response.status}`);
        } catch (error) {
            lastError = error;
        }
        await delay(300);
    }

    throw new Error(
        `Не вдалося дочекатися ${url}: ${lastError ? lastError.message : 'timeout'}\n${managed.output()}`
    );
}

async function main() {
    if (!fs.existsSync(VITE_BIN)) {
        throw new Error('Vite не встановлено. Виконайте npm run install:all.');
    }
    if (!fs.existsSync(PLAYWRIGHT_CLI)) {
        throw new Error('Playwright не встановлено. Виконайте npm run install:all.');
    }

    const e2eDatabaseUrl = deriveE2eDatabaseUrl(process.env);
    const testEnv = { ...process.env, TEST_DATABASE_URL: e2eDatabaseUrl };
    delete testEnv.E2E_DATABASE_URL;

    let config = null;
    let apiProcess = null;
    let webProcess = null;
    let exitCode = 1;
    const uploadsBefore = listUploads();

    try {
        config = await createTestDatabase(testEnv);
        console.log(
            `[e2e] Ізольована тестова БД "${config.databaseName}" (${config.host}:${config.port}) готова.`
        );

        const [apiPort, webPort] = await getFreePorts(2);
        const apiOrigin = `http://127.0.0.1:${apiPort}`;
        const webOrigin = `http://127.0.0.1:${webPort}`;

        const apiEnv = {
            ...process.env,
            NODE_ENV: 'test',
            PORT: String(apiPort),
            DATABASE_URL: config.testUrl,
            DATABASE_SSL: config.ssl === false ? 'false' : 'true',
            JWT_SECRET: process.env.JWT_SECRET || 'e2e-test-jwt-secret-not-for-production',
            LOCAL_UPLOADS: 'true',
            CLOUDINARY_CLOUD_NAME: '',
            CLOUDINARY_API_KEY: '',
            CLOUDINARY_API_SECRET: '',
            SMTP_HOST: '',
            CORS_ORIGINS: webOrigin,
            FRONTEND_URL: webOrigin,
            RATE_LIMIT_AUTH_MAX: '10000',
            RATE_LIMIT_UPLOAD_MAX: '10000'
        };
        apiProcess = spawnManaged('API', process.execPath, ['server.js'], {
            cwd: API_DIR,
            env: apiEnv,
            detached: process.platform !== 'win32'
        });

        await waitForHttp(`${apiOrigin}/api/auth/csrf`, apiProcess);
        console.log(`[e2e] API запущено на ${apiOrigin}.`);

        const webEnv = {
            ...process.env,
            VITE_API_URL: apiOrigin
        };
        webProcess = spawnManaged(
            'Web',
            process.execPath,
            [VITE_BIN, '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
            {
                cwd: WEB_DIR,
                env: webEnv,
                detached: process.platform !== 'win32'
            }
        );

        await waitForHttp(webOrigin, webProcess);
        console.log(`[e2e] Frontend запущено на ${webOrigin}.`);

        const playwrightResult = spawnSync(process.execPath, [PLAYWRIGHT_CLI, 'test', ...process.argv.slice(2)], {
            cwd: WEB_DIR,
            env: {
                ...process.env,
                E2E_BASE_URL: webOrigin,
                E2E_API_URL: apiOrigin,
                E2E_DATABASE_URL: config.testUrl,
                E2E_DB_SSL: config.ssl === false ? 'false' : 'true',
                PW_TEST_HTML_REPORT_OPEN: 'never'
            },
            stdio: 'inherit'
        });

        if (playwrightResult.error) {
            throw new Error(`Не вдалося запустити Playwright: ${playwrightResult.error.message}`);
        }
        exitCode = playwrightResult.status ?? 1;
    } finally {
        stopManaged(webProcess);
        stopManaged(apiProcess);

        if (config) {
            try {
                await dropTestDatabase(testEnv);
                console.log(`[e2e] Тестову БД "${config.databaseName}" видалено.`);
            } catch (error) {
                console.error(`[e2e] Не вдалося видалити тестову БД: ${error.message}`);
                if (exitCode === 0) exitCode = 1;
            }
        }

        try {
            cleanupNewUploads(uploadsBefore);
        } catch (error) {
            console.error(`[e2e] Не вдалося прибрати тестові файли: ${error.message}`);
            if (exitCode === 0) exitCode = 1;
        }
    }

    process.exit(exitCode);
}

main().catch((error) => {
    console.error(`[e2e] Помилка: ${error.message}`);
    process.exit(1);
});
