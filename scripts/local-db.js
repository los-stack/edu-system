#!/usr/bin/env node
'use strict';

/**
 * Керування ізольованим локальним кластером PostgreSQL для розробки.
 *
 * Кластер зберігається в .local/pgdata (ігнорується Git), слухає localhost:5433
 * і не впливає на системну службу PostgreSQL. Пароль суперкористувача
 * генерується випадково та зберігається в .local/pg_superuser_password.
 */

const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const LOCAL_DIR = path.join(ROOT_DIR, '.local');
const PGDATA = path.join(LOCAL_DIR, 'pgdata');
const LOG_FILE = path.join(LOCAL_DIR, 'postgres.log');
const PASSWORD_FILE = path.join(LOCAL_DIR, 'pg_superuser_password');
const SCHEMA_FILE = path.join(ROOT_DIR, 'apps', 'api', 'database', 'schema.sql');

const DB_HOST = 'localhost';
const DB_PORT = Number(process.env.LOCAL_DB_PORT || 5433);
const DB_USER = 'postgres';
const DB_NAME = process.env.LOCAL_DB_NAME || 'edu_system_dev';

const EXPECTED_TABLES = [
  'users', 'courses', 'enrollments', 'assignments', 'submissions', 'grades',
  'comments', 'notifications', 'quizzes', 'questions', 'answers', 'quiz_results',
  'user_tokens', 'grade_history', 'certificates', 'admin_audit_log', 'schema_migrations'
];

const EXPECTED_INDEXES = [
  'courses_teacher_id_idx', 'enrollments_course_id_idx', 'assignments_course_id_idx',
  'submissions_student_id_idx', 'grades_student_id_idx', 'comments_assignment_id_idx',
  'notifications_user_created_at_idx', 'quizzes_course_id_idx', 'questions_quiz_id_idx',
  'answers_question_id_idx', 'quiz_results_student_id_idx', 'user_tokens_user_id_idx',
  'grade_history_grade_id_idx', 'certificates_course_id_idx',
  'certificates_student_id_idx', 'certificates_active_course_student_idx',
  'idx_admin_audit_log_created_at', 'idx_admin_audit_log_actor_id'
];

const EXPECTED_CONSTRAINTS = {
  p: 17,
  u: 7,
  f: 26,
  c: 6
};

if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(DB_NAME)) {
  throw new Error('LOCAL_DB_NAME may contain only letters, digits and underscores.');
}

function getPgBin() {
  if (process.env.PG_BIN) {
    return process.env.PG_BIN;
  }
  const windowsDefault = 'C:\\Program Files\\PostgreSQL\\17\\bin';
  if (process.platform === 'win32' && fs.existsSync(path.join(windowsDefault, 'psql.exe'))) {
    return windowsDefault;
  }
  return '';
}

function pgTool(name) {
  const bin = getPgBin();
  const filename = process.platform === 'win32' ? `${name}.exe` : name;
  return bin ? path.join(bin, filename) : filename;
}

function ensurePassword() {
  fs.mkdirSync(LOCAL_DIR, { recursive: true });
  if (fs.existsSync(PASSWORD_FILE)) {
    const password = fs.readFileSync(PASSWORD_FILE, 'utf8').trim();
    if (password) {
      return password;
    }
  }
  const password = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(PASSWORD_FILE, `${password}\n`, { mode: 0o600 });
  return password;
}

function getConnectionInfo() {
  return {
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: ensurePassword(),
    database: DB_NAME
  };
}

function isInitialized() {
  return fs.existsSync(path.join(PGDATA, 'PG_VERSION'));
}

function runTool(tool, args, { capture = false } = {}) {
  const result = spawnSync(pgTool(tool), args, {
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    env: {
      ...process.env,
      PGPASSWORD: ensurePassword(),
      PGCLIENTENCODING: 'UTF8'
    }
  });

  if (result.error) {
    throw new Error(`Не вдалося запустити ${tool}: ${result.error.message}. Перевірте, що PostgreSQL 17 встановлено, або задайте змінну PG_BIN.`);
  }
  if (result.status !== 0) {
    const details = capture ? `${result.stdout || ''}${result.stderr || ''}`.trim() : `код виходу ${result.status}`;
    throw new Error(`${tool} завершився з помилкою: ${details}`);
  }
  return result;
}

function runPsql(database, args, options = {}) {
  return runTool('psql', [
    '-h', DB_HOST,
    '-p', String(DB_PORT),
    '-U', DB_USER,
    '-d', database,
    '-v', 'ON_ERROR_STOP=1',
    ...args
  ], options);
}

function queryValue(sql, database = DB_NAME) {
  const result = runPsql(database, ['-tAc', sql], { capture: true });
  return result.stdout.trim();
}

function initCluster() {
  if (isInitialized()) {
    console.log(`Кластер уже ініціалізовано: ${PGDATA}`);
    return;
  }

  fs.mkdirSync(LOCAL_DIR, { recursive: true });
  const passwordFile = path.join(LOCAL_DIR, `.initdb-password-${process.pid}`);
  fs.writeFileSync(passwordFile, `${ensurePassword()}\n`, { mode: 0o600 });

  try {
    runTool('initdb', [
      '-D', PGDATA,
      '-U', DB_USER,
      '-A', 'scram-sha-256',
      '--pwfile', passwordFile,
      '-E', 'UTF8',
      '--locale=C'
    ]);
  } finally {
    if (fs.existsSync(passwordFile)) {
      fs.unlinkSync(passwordFile);
    }
  }

  fs.appendFileSync(
    path.join(PGDATA, 'postgresql.conf'),
    `\n# edu-system local development cluster\nport = ${DB_PORT}\nlisten_addresses = 'localhost'\n`
  );
  console.log(`Кластер ініціалізовано: ${PGDATA} (порт ${DB_PORT})`);
}

function isRunning() {
  if (!isInitialized()) {
    return false;
  }
  const result = spawnSync(pgTool('pg_ctl'), ['-D', PGDATA, 'status'], {
    stdio: 'ignore',
    env: process.env
  });
  return result.status === 0;
}

function start() {
  if (!isInitialized()) {
    throw new Error('Локальний кластер ще не ініціалізовано. Виконайте: npm run db:setup');
  }
  if (isRunning()) {
    console.log(`Локальний PostgreSQL уже працює на ${DB_HOST}:${DB_PORT}`);
    return;
  }

  fs.mkdirSync(LOCAL_DIR, { recursive: true });
  runTool('pg_ctl', ['-D', PGDATA, '-l', LOG_FILE, '-w', '-t', '30', 'start']);
  console.log(`Локальний PostgreSQL запущено на ${DB_HOST}:${DB_PORT}`);
}

function stop() {
  if (!isInitialized() || !isRunning()) {
    console.log('Локальний PostgreSQL не запущений.');
    return;
  }
  runTool('pg_ctl', ['-D', PGDATA, '-m', 'fast', '-w', 'stop']);
  console.log('Локальний PostgreSQL зупинено.');
}

function ensureDatabase() {
  const exists = queryValue(`SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'`, 'postgres') === '1';
  if (exists) {
    console.log(`База даних "${DB_NAME}" уже існує.`);
    return;
  }
  runPsql('postgres', ['-c', `CREATE DATABASE "${DB_NAME}"`]);
  console.log(`Створено базу даних "${DB_NAME}".`);
}

function applyMigrations() {
  const result = spawnSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'migrate.js'), 'up'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL || `postgres://${DB_USER}:${encodeURIComponent(ensurePassword())}@${DB_HOST}:${DB_PORT}/${DB_NAME}`,
      DATABASE_SSL: process.env.DATABASE_SSL || 'false'
    }
  });
  if (result.error) {
    throw new Error(`Не вдалося запустити міграції: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`Міграції завершилися з кодом ${result.status}`);
  }
}

function applySchema() {
  // Backward-compatible alias: schema is applied via SQL migrations.
  applyMigrations();
}

function verifySchema() {
  const tables = runPsql(
    DB_NAME,
    ['-tAc', "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"],
    { capture: true }
  ).stdout.trim().split(/\r?\n/).filter(Boolean);

  const missingTables = EXPECTED_TABLES.filter((table) => !tables.includes(table));
  if (missingTables.length > 0) {
    throw new Error(`Відсутні таблиці: ${missingTables.join(', ')}`);
  }

  const indexes = runPsql(
    DB_NAME,
    ['-tAc', "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'"],
    { capture: true }
  ).stdout.trim().split(/\r?\n/).filter(Boolean);

  const missingIndexes = EXPECTED_INDEXES.filter((index) => !indexes.includes(index));
  if (missingIndexes.length > 0) {
    throw new Error(`Відсутні індекси: ${missingIndexes.join(', ')}`);
  }

  const constraintRows = runPsql(
    DB_NAME,
    ['-tAc', `SELECT contype::text || ':' || COUNT(*) FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = 'public' GROUP BY contype ORDER BY contype`],
    { capture: true }
  ).stdout.trim().split(/\r?\n/).filter(Boolean);

  const constraints = Object.fromEntries(
    constraintRows.map((row) => {
      const [type, count] = row.split(':');
      return [type, Number(count)];
    })
  );

  const constraintProblems = Object.entries(EXPECTED_CONSTRAINTS)
    .filter(([type, expected]) => constraints[type] !== expected)
    .map(([type, expected]) => `${type}: очікувано ${expected}, фактично ${constraints[type] ?? 0}`);
  if (constraintProblems.length > 0) {
    throw new Error(`Невідповідність обмежень: ${constraintProblems.join('; ')}`);
  }

  console.log(`Перевірка схеми успішна: ${tables.length} таблиць, ${EXPECTED_INDEXES.length} індексів, обмеження (PK/U/F/C): ${EXPECTED_CONSTRAINTS.p}/${EXPECTED_CONSTRAINTS.u}/${EXPECTED_CONSTRAINTS.f}/${EXPECTED_CONSTRAINTS.c}.`);
}

function setup() {
  initCluster();
  start();
  ensureDatabase();
  applySchema();
  verifySchema();
}

function reset() {
  if (!process.argv.includes('--yes')) {
    throw new Error('Скидання видалить локальну базу даних. Запустіть із прапорцем --yes (npm run db:reset).');
  }
  if (!isRunning()) {
    start();
  }
  runPsql('postgres', ['-c', `DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`]);
  console.log(`Базу даних "${DB_NAME}" видалено.`);
  ensureDatabase();
  applySchema();
  verifySchema();
}

function status() {
  console.log(`Кластер: ${isInitialized() ? 'ініціалізований' : 'не ініціалізований'} (${PGDATA})`);
  console.log(`Сервер: ${isRunning() ? 'запущений' : 'зупинений'} (${DB_HOST}:${DB_PORT})`);
  console.log(`База даних: ${DB_NAME}`);

  if (isRunning()) {
    try {
      verifySchema();
    } catch (error) {
      console.log(`Схема: ${error.message}`);
    }
  }
}

module.exports = {
  ROOT_DIR,
  LOCAL_DIR,
  PGDATA,
  DB_HOST,
  DB_PORT,
  DB_USER,
  DB_NAME,
  ensurePassword,
  getConnectionInfo,
  initCluster,
  start,
  stop,
  ensureDatabase,
  applySchema,
  applyMigrations,
  verifySchema,
  setup,
  reset,
  status
};

if (require.main === module) {
  const actions = {
    init: initCluster,
    start,
    stop,
    status,
    setup,
    reset
  };
  const action = process.argv[2] || 'status';
  const handler = actions[action];

  if (!handler) {
    console.error(`Невідома дія "${action}". Доступні: ${Object.keys(actions).join(', ')}`);
    process.exit(1);
  }

  try {
    handler();
  } catch (error) {
    console.error(`Помилка: ${error.message}`);
    process.exit(1);
  }
}
