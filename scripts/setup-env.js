#!/usr/bin/env node
'use strict';

/**
 * Створює локальні apps/api/.env і apps/web/.env, якщо їх ще немає.
 * Значення секретів не виводяться в консоль, а файли ігноруються Git.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ROOT_DIR, getConnectionInfo } = require('./local-db');

const backendEnvPath = path.join(ROOT_DIR, 'apps', 'api', '.env');
const frontendEnvPath = path.join(ROOT_DIR, 'apps', 'web', '.env');

function writeIfMissing(filePath, content) {
  const relativePath = path.relative(ROOT_DIR, filePath);

  if (fs.existsSync(filePath)) {
    console.log(`${relativePath}: уже існує, не змінено.`);
    return;
  }

  fs.writeFileSync(filePath, content, { mode: 0o600, flag: 'wx' });
  console.log(`${relativePath}: створено.`);
}

function main() {
  const { host, port, user, password, database } = getConnectionInfo();
  const databaseUrl = `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
  const jwtSecret = crypto.randomBytes(48).toString('hex');

  const backendEnv = [
    '# Створено локально скриптом scripts/setup-env.js. Не комітити цей файл.',
    'PORT=5000',
    `DATABASE_URL=${databaseUrl}`,
    'DATABASE_SSL=false',
    `JWT_SECRET=${jwtSecret}`,
    'NODE_ENV=development',
    'LOCAL_UPLOADS=true',
    ''
  ].join('\n');

  const frontendEnv = [
    '# Створено локально скриптом scripts/setup-env.js. Не комітити цей файл.',
    'VITE_API_URL=http://localhost:5000',
    ''
  ].join('\n');

  writeIfMissing(backendEnvPath, backendEnv);
  writeIfMissing(frontendEnvPath, frontendEnv);
}

main();
