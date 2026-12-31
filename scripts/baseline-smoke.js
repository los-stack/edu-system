#!/usr/bin/env node
'use strict';

/**
 * Smoke-перевірка EPlatform на локальній БД.
 *
 * Перевіряє основні сценарії трьох ролей (викладач, студент, адміністратор)
 * та фіксує фактичні відхилення від очікуваної поведінки. Скрипт очікує
 * запущений API (за замовчуванням http://localhost:5000) і доступну локальну БД.
 *
 * Після завершення тестові користувачі (email baseline.%@example.test),
 * пов'язані дані та завантажені тестові файли видаляються.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('../apps/api/node_modules/pg');
const dotenv = require('../apps/api/node_modules/dotenv');

const ROOT_DIR = path.resolve(__dirname, '..');
const API_DIR = path.join(ROOT_DIR, 'apps', 'api');
const UPLOADS_DIR = path.join(API_DIR, 'uploads');

dotenv.config({ path: path.join(API_DIR, '.env'), quiet: true });

const baseArgIndex = process.argv.indexOf('--base');
const BASE_URL = (baseArgIndex > -1 ? process.argv[baseArgIndex + 1] : process.env.SMOKE_BASE_URL) || 'http://localhost:5000';
const KEEP_DATA = process.argv.includes('--keep');
const stamp = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
const PASSWORD = 'Baseline123!';
const NEW_PASSWORD = 'Baseline456!';
const uploadedFiles = [];
const checks = [];

function email(role) {
  return `baseline.${role}.${stamp}@example.test`;
}

class Session {
  constructor() {
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  absorb(response) {
    const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    for (const cookie of setCookies) {
      const [pair] = cookie.split(';');
      const separator = pair.indexOf('=');
      if (separator === -1) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      if (!value) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function fetchCsrfToken(session) {
  const headers = {};
  if (session && session.cookieHeader()) {
    headers.Cookie = session.cookieHeader();
  }
  const response = await fetch(`${BASE_URL}/api/auth/csrf`, {
    headers,
    signal: AbortSignal.timeout(15000)
  });
  if (session) session.absorb(response);
  return session ? session.cookies.get('csrf_token') : null;
}

async function api(pathname, options = {}) {
  const { method = 'GET', session, json, form, timeout = 15000, raw = false } = options;
  const headers = {};
  const jar = session || new Session();
  const unsafe = !SAFE_METHODS.has(String(method).toUpperCase());
  if (unsafe) {
    let token = jar.cookies.get('csrf_token');
    if (!token) token = await fetchCsrfToken(jar);
    headers['X-CSRF-Token'] = token;
  }
  if (jar.cookieHeader()) {
    headers.Cookie = jar.cookieHeader();
  }
  let body;
  if (form) {
    body = form;
  } else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }

  const response = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeout)
  });
  jar.absorb(response);

  const contentType = response.headers.get('content-type') || '';
  if (raw) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return { status: response.status, contentType, buffer };
  }

  const text = await response.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Залишаємо текстом (наприклад, HTML 404).
  }
  return { status: response.status, contentType, data, text };
}

function makeFileForm(field, filename, content) {
  const form = new FormData();
  form.append(field, new Blob([content], { type: 'text/plain' }), filename);
  return form;
}

function trackUploadUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const filename = path.basename(url);
  if (/^[A-Za-z0-9._-]+$/.test(filename)) {
    uploadedFiles.push(filename);
  }
}

async function check(id, area, name, expected, run) {
  let pass = false;
  let actual = '';
  try {
    const result = await run();
    pass = Boolean(result.pass);
    actual = result.actual;
  } catch (error) {
    pass = false;
    actual = `ERROR: ${error.message}`;
  }
  checks.push({ id, area, name, expected, pass, actual });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${id} | ${area} | ${name} | ${actual}`);
}

async function main() {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();

  const teacher = { name: 'Baseline Teacher', email: email('teacher'), password: PASSWORD, role: 'teacher' };
  const teacher2 = { name: 'Baseline Other Teacher', email: email('otherteacher'), password: PASSWORD, role: 'teacher' };
  const student1 = { name: 'Baseline Student', email: email('student'), password: PASSWORD, role: 'student' };
  const student2 = { name: 'Baseline Outsider', email: email('outsider'), password: PASSWORD, role: 'student' };
  const tempUser = { name: 'Baseline Temp', email: email('temp'), password: PASSWORD, role: 'student' };
  const adminUser = { name: 'Baseline Admin', email: email('admin'), password: PASSWORD, role: 'student' };
  const publicAdmin = { name: 'Baseline PubAdmin', email: email('pubadmin'), password: PASSWORD, role: 'admin' };

  const sTeacher = new Session();
  const sTeacher2 = new Session();
  const sStudent1 = new Session();
  const sStudent2 = new Session();
  const sAdmin = new Session();

  const ids = {};
  const state = {};

  try {
    // ---------- 1. Авторизація та реєстрація ----------
    await check('A1', 'auth', 'GET / повертає 200', '200', async () => {
      const res = await api('/');
      return { pass: res.status === 200, actual: `status ${res.status}` };
    });

    await check('A2', 'auth', 'Публічна реєстрація з role=admin заборонена', '400', async () => {
      const res = await api('/api/auth/register', { method: 'POST', json: publicAdmin });
      return { pass: res.status === 400, actual: `status ${res.status}` };
    });

    await check('A3', 'auth', 'Реєстрація викладача', '201', async () => {
      const res = await api('/api/auth/register', { method: 'POST', json: teacher });
      ids.teacher = res.data?.user?.id;
      return { pass: res.status === 201 && Boolean(ids.teacher), actual: `status ${res.status}, id=${ids.teacher}` };
    });

    await check('A4', 'auth', 'Вхід викладача (cookie)', '200 + cookie token', async () => {
      const res = await api('/api/auth/login', { method: 'POST', json: { email: teacher.email, password: PASSWORD }, session: sTeacher });
      return { pass: res.status === 200 && sTeacher.cookies.has('token'), actual: `status ${res.status}, cookie=${sTeacher.cookies.has('token')}` };
    });

    await check('A5', 'auth', 'Невірний пароль відхиляється', '401', async () => {
      const res = await api('/api/auth/login', { method: 'POST', json: { email: teacher.email, password: 'WrongPass123' } });
      return { pass: res.status === 401, actual: `status ${res.status}` };
    });

    await check('A6', 'auth', 'Захищений маршрут без cookie', '401', async () => {
      const res = await api('/api/users/profile');
      return { pass: res.status === 401, actual: `status ${res.status}` };
    });

    await check('A7', 'auth', 'Реєстрація інших тестових користувачів', '201 (5 користувачів)', async () => {
      const created = [];
      for (const user of [teacher2, student1, student2, tempUser, adminUser]) {
        const res = await api('/api/auth/register', { method: 'POST', json: user });
        created.push({ email: user.email, status: res.status, id: res.data?.user?.id });
      }
      const map = Object.fromEntries(created.map((u) => [u.email, u.id]));
      ids.teacher2 = map[teacher2.email];
      ids.student1 = map[student1.email];
      ids.student2 = map[student2.email];
      ids.temp = map[tempUser.email];
      ids.admin = map[adminUser.email];
      const allOk = created.every((u) => u.status === 201 && u.id);
      return { pass: allOk, actual: created.map((u) => `${u.status}`).join(',') };
    });

    // Адмін для перевірки адмін-дій створюється безпечним seed-способом (через БД), а не публічною реєстрацією.
    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [ids.admin]);

    await check('A8', 'auth', 'Вхід адміністратора (seed через БД)', '200, role=admin', async () => {
      const res = await api('/api/auth/login', { method: 'POST', json: { email: adminUser.email, password: PASSWORD }, session: sAdmin });
      return { pass: res.status === 200 && res.data?.user?.role === 'admin', actual: `status ${res.status}, role=${res.data?.user?.role}` };
    });

    await check('A9', 'auth', 'Вхід викладача 2 та студентів', '200', async () => {
      const r2 = await api('/api/auth/login', { method: 'POST', json: { email: teacher2.email, password: PASSWORD }, session: sTeacher2 });
      const r3 = await api('/api/auth/login', { method: 'POST', json: { email: student1.email, password: PASSWORD }, session: sStudent1 });
      const r4 = await api('/api/auth/login', { method: 'POST', json: { email: student2.email, password: PASSWORD }, session: sStudent2 });
      return { pass: [r2, r3, r4].every((r) => r.status === 200), actual: `${r2.status},${r3.status},${r4.status}` };
    });

    // ---------- 2. Курси та зарахування ----------
    await check('C1', 'courses', 'Студент не може створювати курс', '403', async () => {
      const res = await api('/api/courses', { method: 'POST', session: sStudent1, json: { title: 'Forbidden Course', description: 'x' } });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    await check('C2', 'courses', 'Викладач створює курс', '201', async () => {
      const res = await api('/api/courses', { method: 'POST', session: sTeacher, json: { title: `Baseline Course ${stamp}`, description: '<p>Опис</p>' } });
      state.courseId = res.data?.course?.id;
      return { pass: res.status === 201 && Boolean(state.courseId), actual: `status ${res.status}, id=${state.courseId}` };
    });

    await check('C3', 'courses', 'Викладач не може зарахуватися як студент', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/enroll`, { method: 'POST', session: sTeacher });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    await check('C4', 'courses', 'Студент зараховується на курс', '201', async () => {
      const res = await api(`/api/courses/${state.courseId}/enroll`, { method: 'POST', session: sStudent1 });
      return { pass: res.status === 201, actual: `status ${res.status}` };
    });

    await check('C5', 'courses', 'Повторне зарахування відхиляється', '400', async () => {
      const res = await api(`/api/courses/${state.courseId}/enroll`, { method: 'POST', session: sStudent1 });
      return { pass: res.status === 400, actual: `status ${res.status}` };
    });

    await check('C6', 'courses', 'Список курсів містить створений курс', '200 + курс', async () => {
      const res = await api('/api/courses', { session: sStudent1 });
      const found = Array.isArray(res.data) && res.data.some((c) => c.id === state.courseId);
      return { pass: res.status === 200 && found, actual: `status ${res.status}, found=${found}` };
    });

    await check('C7', 'courses', 'Студент не бачить email студентів курсу', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/students`, { session: sStudent1 });
      const leaksEmail = Array.isArray(res.data) && res.data.some((s) => s.email);
      return { pass: res.status === 403, actual: `status ${res.status}, leakedEmails=${leaksEmail}` };
    });

    await check('C8', 'courses', 'Студент не бачить чужі здані роботи', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/submissions`, { session: sStudent1 });
      return { pass: res.status === 403, actual: `status ${res.status}, rows=${Array.isArray(res.data) ? res.data.length : 'n/a'}` };
    });

    await check('C9', 'courses', 'Студент не бачить повний список коментарів курсу', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/comments`, { session: sStudent1 });
      return { pass: res.status === 403, actual: `status ${res.status}, rows=${Array.isArray(res.data) ? res.data.length : 'n/a'}` };
    });

    await check('C10', 'courses', 'Студент не бачить аналітику курсу', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/analytics`, { session: sStudent1 });
      return { pass: res.status === 403, actual: `status ${res.status}, data=${JSON.stringify(res.data)}` };
    });

    await check('C11', 'courses', 'Сторонній викладач не бачить студентів чужого курсу', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/students`, { session: sTeacher2 });
      const leaksEmail = Array.isArray(res.data) && res.data.some((s) => s.email);
      return { pass: res.status === 403, actual: `status ${res.status}, leakedEmails=${leaksEmail}` };
    });

    // ---------- 3. Завдання, здача, оцінювання, коментарі ----------
    await check('D1', 'assignments', 'Викладач створює завдання з файлом', '201', async () => {
      const form = makeFileForm('file', 'baseline-assignment.txt', 'Assignment material');
      form.append('title', 'Baseline Assignment');
      form.append('description', 'Виконайте завдання');
      form.append('due_date', '2027-12-31');
      const res = await api(`/api/courses/${state.courseId}/assignments`, { method: 'POST', session: sTeacher, form });
      state.assignmentId = res.data?.assignment?.id;
      trackUploadUrl(res.data?.assignment?.file_url);
      return { pass: res.status === 201 && Boolean(state.assignmentId), actual: `status ${res.status}, id=${state.assignmentId}` };
    });

    await check('D2', 'assignments', 'Студент бачить завдання курсу', '200 + завдання', async () => {
      const res = await api(`/api/courses/${state.courseId}/assignments`, { session: sStudent1 });
      const found = Array.isArray(res.data) && res.data.some((a) => a.id === state.assignmentId);
      return { pass: res.status === 200 && found, actual: `status ${res.status}, found=${found}` };
    });

    await check('D3', 'notifications', 'Сповіщення студенту про нове завдання', 'є "Нове завдання"', async () => {
      const res = await api('/api/notifications', { session: sStudent1 });
      const item = Array.isArray(res.data) && res.data.find((n) => n.type === 'new_assignment' && n.message.includes('Нове завдання'));
      return { pass: res.status === 200 && Boolean(item), actual: `status ${res.status}, found=${Boolean(item)}` };
    });

    await check('D4', 'assignments', 'Студент здає роботу (файл)', '200', async () => {
      const form = makeFileForm('file', 'baseline-submission.txt', 'Student answer');
      const res = await api(`/api/assignments/${state.assignmentId}/submit`, { method: 'POST', session: sStudent1, form });
      state.submission = res.data?.submission;
      trackUploadUrl(state.submission?.file_url);
      return { pass: res.status === 200 && Boolean(state.submission?.id), actual: `status ${res.status}, submissionId=${state.submission?.id}` };
    });

    await check('D5', 'notifications', 'Сповіщення викладачу про здачу роботи', 'є ім’я студента', async () => {
      const res = await api('/api/notifications', { session: sTeacher });
      const item = Array.isArray(res.data) && res.data.find((n) => n.type === 'submission');
      const hasName = Boolean(item && item.message.includes(student1.name));
      const hasUndefined = Boolean(item && item.message.includes('undefined'));
      return { pass: res.status === 200 && hasName && !hasUndefined, actual: `status ${res.status}, message="${item?.message || ''}"` };
    });

    await check('D6', 'assignments', 'Викладач виставляє оцінку', '201', async () => {
      const res = await api(`/api/assignments/${state.assignmentId}/grade`, {
        method: 'POST', session: sTeacher, json: { student_id: ids.student1, score: 90, feedback: 'Добре' }
      });
      return { pass: res.status === 201, actual: `status ${res.status}` };
    });

    await check('D7', 'assignments', 'Повторна оцінка відхиляється', '400', async () => {
      const res = await api(`/api/assignments/${state.assignmentId}/grade`, {
        method: 'POST', session: sTeacher, json: { student_id: ids.student1, score: 95, feedback: 'Повторно' }
      });
      return { pass: res.status === 400, actual: `status ${res.status}` };
    });

    await check('D8', 'notifications', 'Сповіщення студенту про оцінку', 'містить 90/100', async () => {
      const res = await api('/api/notifications', { session: sStudent1 });
      const item = Array.isArray(res.data) && res.data.find((n) => n.type === 'grade' && n.message.includes('90/100'));
      return { pass: res.status === 200 && Boolean(item), actual: `status ${res.status}, found=${Boolean(item)}` };
    });

    await check('D9', 'comments', 'Студент додає коментар', '201', async () => {
      const res = await api(`/api/assignments/${state.assignmentId}/comments`, {
        method: 'POST', session: sStudent1, json: { text: 'Baseline comment' }
      });
      return { pass: res.status === 201 && Boolean(res.data?.comment?.id), actual: `status ${res.status}` };
    });

    await check('D10', 'notifications', 'Сповіщення викладачу про коментар містить ім’я автора', 'ім’я студента, без undefined', async () => {
      const res = await api('/api/notifications', { session: sTeacher });
      const item = Array.isArray(res.data) && res.data.find((n) => n.type === 'comment');
      const hasName = Boolean(item && item.message.includes(student1.name));
      const hasUndefined = Boolean(item && item.message.includes('undefined'));
      return { pass: res.status === 200 && hasName && !hasUndefined, actual: `status ${res.status}, hasName=${hasName}, hasUndefined=${hasUndefined}, message="${item?.message || ''}"` };
    });

    await check('D11', 'comments', 'Викладач бачить коментарі курсу', '200 + коментар', async () => {
      const res = await api(`/api/courses/${state.courseId}/comments`, { session: sTeacher });
      const found = Array.isArray(res.data) && res.data.some((c) => c.text === 'Baseline comment');
      return { pass: res.status === 200 && found, actual: `status ${res.status}, found=${found}` };
    });

    await check('D12', 'security', 'Студент 2 не бачить чужі здані роботи (після появи даних)', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/submissions`, { session: sStudent2 });
      const rows = Array.isArray(res.data) ? res.data : [];
      const leaked = rows.some((r) => r.student_id === ids.student1 && r.file_url);
      return { pass: res.status === 403, actual: `status ${res.status}, rows=${rows.length}, leakedFileUrl=${leaked}` };
    });

    await check('D13', 'security', 'Студент 2 не бачить коментарі інших студентів', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/comments`, { session: sStudent2 });
      const rows = Array.isArray(res.data) ? res.data : [];
      const leaked = rows.some((c) => c.text === 'Baseline comment');
      return { pass: res.status === 403, actual: `status ${res.status}, rows=${rows.length}, leakedComment=${leaked}` };
    });

    // ---------- 4. Тести ----------
    await check('Q1', 'quizzes', 'Викладач створює тест із 2 питаннями', '201', async () => {
      const res = await api(`/api/quizzes/course/${state.courseId}`, {
        method: 'POST', session: sTeacher,
        json: {
          title: 'Baseline Quiz',
          description: 'Перевірка знань',
          questions: [
            { question_text: '2+2?', options: ['3', '4', '5'], correct_option_index: 1 },
            { question_text: 'Столиця України?', options: ['Київ', 'Львів'], correct_option_index: 0 }
          ]
        }
      });
      state.quizId = res.data?.quizId;
      return { pass: res.status === 201 && Boolean(state.quizId), actual: `status ${res.status}, quizId=${state.quizId}` };
    });

    await check('Q2', 'quizzes', 'Студент отримує питання без is_correct', '200, 2 питання, без is_correct', async () => {
      const res = await api(`/api/quizzes/${state.quizId}`, { session: sStudent1 });
      const questions = res.data?.questions || [];
      const optionKeys = questions.flatMap((q) => (q.options || []).flatMap((o) => Object.keys(o)));
      const leaksCorrect = optionKeys.includes('is_correct');
      return { pass: res.status === 200 && questions.length === 2 && !leaksCorrect, actual: `status ${res.status}, questions=${questions.length}, leaksIsCorrect=${leaksCorrect}` };
    });

    await check('Q3', 'notifications', 'Сповіщення студенту про новий тест', 'є "Новий тест"', async () => {
      const res = await api('/api/notifications', { session: sStudent1 });
      const item = Array.isArray(res.data) && res.data.find((n) => n.type === 'new_quiz');
      return { pass: res.status === 200 && Boolean(item), actual: `status ${res.status}, found=${Boolean(item)}` };
    });

    let quizAnswers = {};
    await check('Q4', 'quizzes', 'Студент проходить тест на 100 балів', '200, score=100', async () => {
      const quizRes = await api(`/api/quizzes/${state.quizId}`, { session: sStudent1 });
      const questions = quizRes.data?.questions || [];
      const q1 = questions.find((q) => q.question_text === '2+2?');
      const q2 = questions.find((q) => q.question_text === 'Столиця України?');
      quizAnswers = {
        [q1.id]: q1.options.find((o) => o.answer_text === '4').id,
        [q2.id]: q2.options.find((o) => o.answer_text === 'Київ').id
      };
      const res = await api(`/api/quizzes/${state.quizId}/submit`, { method: 'POST', session: sStudent1, json: { answers: quizAnswers } });
      return { pass: res.status === 200 && res.data?.score === 100, actual: `status ${res.status}, score=${res.data?.score}` };
    });

    await check('Q5', 'quizzes', 'Повторна здача тесту заборонена', '400', async () => {
      const res = await api(`/api/quizzes/${state.quizId}/submit`, { method: 'POST', session: sStudent1, json: { answers: quizAnswers } });
      return { pass: res.status === 400, actual: `status ${res.status}` };
    });

    await check('Q6', 'notifications', 'Сповіщення викладачу про здачу тесту', 'є "здав тест"', async () => {
      const res = await api('/api/notifications', { session: sTeacher });
      const item = Array.isArray(res.data) && res.data.find((n) => n.type === 'grade' && n.message.includes('здав тест'));
      return { pass: res.status === 200 && Boolean(item), actual: `status ${res.status}, found=${Boolean(item)}` };
    });

    await check('Q7', 'quizzes', 'Викладач бачить результати свого тесту', '200 + результат студента', async () => {
      const res = await api(`/api/quizzes/${state.quizId}/results`, { session: sTeacher });
      const found = Array.isArray(res.data) && res.data.some((r) => r.email === student1.email && r.score === 100);
      return { pass: res.status === 200 && found, actual: `status ${res.status}, found=${found}` };
    });

    await check('Q8', 'quizzes', 'Студент не бачить результати всіх студентів', '403', async () => {
      const res = await api(`/api/quizzes/${state.quizId}/results`, { session: sStudent1 });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    await check('Q9', 'quizzes', 'Сторонній викладач не бачить результати чужого тесту', '403', async () => {
      const res = await api(`/api/quizzes/${state.quizId}/results`, { session: sTeacher2 });
      return { pass: res.status === 403, actual: `status ${res.status}, rows=${Array.isArray(res.data) ? res.data.length : 'n/a'}` };
    });

    // ---------- 5. Профіль, журнал, прогрес, аналітика, сертифікат ----------
    await check('P1', 'profile', 'Студент читає свій профіль', '200', async () => {
      const res = await api('/api/users/profile', { session: sStudent1 });
      return { pass: res.status === 200 && res.data?.email === student1.email, actual: `status ${res.status}` };
    });

    await check('P2', 'profile', 'Студент оновлює ім’я/email профілю', '200', async () => {
      const res = await api('/api/users/profile', {
        method: 'PUT', session: sStudent1, json: { name: 'Baseline Student Updated', email: student1.email }
      });
      return { pass: res.status === 200, actual: `status ${res.status}` };
    });

    await check('P3', 'profile', 'Зміна пароля з неправильним поточним паролем', '400', async () => {
      const res = await api('/api/users/password', {
        method: 'PUT', session: sStudent1, json: { currentPassword: 'WrongPass123', newPassword: NEW_PASSWORD }
      });
      return { pass: res.status === 400, actual: `status ${res.status}` };
    });

    await check('P4', 'profile', 'Успішна зміна пароля', '200', async () => {
      const res = await api('/api/users/password', {
        method: 'PUT', session: sStudent1, json: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }
      });
      return { pass: res.status === 200, actual: `status ${res.status}` };
    });

    await check('P5', 'profile', 'Вхід із новим паролем', '200', async () => {
      const res = await api('/api/auth/login', { method: 'POST', session: sStudent1, json: { email: student1.email, password: NEW_PASSWORD } });
      return { pass: res.status === 200, actual: `status ${res.status}` };
    });

    await check('P6', 'profile', 'Щоденник оцінок студента', '200 + assignment 90 + quiz 100', async () => {
      const res = await api('/api/users/my-grades', { session: sStudent1 });
      const rows = Array.isArray(res.data) ? res.data : [];
      const hasAssignment = rows.some((r) => r.type === 'assignment' && r.score === 90);
      const hasQuiz = rows.some((r) => r.type === 'quiz' && r.score === 100);
      return { pass: res.status === 200 && hasAssignment && hasQuiz, actual: `status ${res.status}, rows=${rows.length}, assignment=${hasAssignment}, quiz=${hasQuiz}` };
    });

    await check('P7', 'profile', 'Прогрес студента', 'total_tasks=2, completed_tasks=2', async () => {
      const res = await api('/api/users/my-progress', { session: sStudent1 });
      const row = Array.isArray(res.data) && res.data.find((r) => r.course_id === state.courseId);
      return { pass: res.status === 200 && Number(row?.total_tasks) === 2 && Number(row?.completed_tasks) === 2, actual: `status ${res.status}, row=${JSON.stringify(row)}` };
    });

    await check('P8', 'profile', 'Дедлайни студента', '200 + створене завдання', async () => {
      const res = await api('/api/users/my-deadlines', { session: sStudent1 });
      const found = Array.isArray(res.data) && res.data.some((d) => d.id === state.assignmentId);
      return { pass: res.status === 200 && found, actual: `status ${res.status}, found=${found}` };
    });

    await check('P9', 'profile', 'Зарахування студента', '200 + courseId', async () => {
      const res = await api('/api/users/my-enrollments', { session: sStudent1 });
      const found = Array.isArray(res.data) && res.data.includes(state.courseId);
      return { pass: res.status === 200 && found, actual: `status ${res.status}, found=${found}` };
    });

    await check('P10', 'notifications', 'Позначити всі сповіщення прочитаними', '200 + всі is_read=true', async () => {
      const mark = await api('/api/notifications/read-all', { method: 'PUT', session: sStudent1 });
      const list = await api('/api/notifications', { session: sStudent1 });
      const allRead = Array.isArray(list.data) && list.data.every((n) => n.is_read === true);
      return { pass: mark.status === 200 && allRead, actual: `status ${mark.status}, allRead=${allRead}` };
    });

    await check('P11', 'courses', 'Аналітика курсу для викладача', 'enrolled=1, pending=0, progress=100', async () => {
      const res = await api(`/api/courses/${state.courseId}/analytics`, { session: sTeacher });
      const data = res.data || {};
      const ok = res.status === 200 && data.enrolledStudents === 1 && data.pendingReviews === 0 && data.cohortProgress === 100;
      return { pass: ok, actual: `status ${res.status}, data=${JSON.stringify(data)}` };
    });

    await check('P12', 'certificate', 'Студент отримує PDF-сертифікат після завершення курсу', '200, application/pdf', async () => {
      const res = await api(`/api/courses/${state.courseId}/certificate`, { session: sStudent1, raw: true, timeout: 60000 });
      const isPdf = res.buffer.length > 4 && res.buffer.subarray(0, 4).toString() === '%PDF';
      return { pass: res.status === 200 && res.contentType.includes('application/pdf') && isPdf, actual: `status ${res.status}, contentType=${res.contentType}, pdf=${isPdf}, bytes=${res.buffer.length}` };
    });

    await check('P13', 'certificate', 'Викладач не отримує сертифікат', '403', async () => {
      const res = await api(`/api/courses/${state.courseId}/certificate`, { session: sTeacher });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    // ---------- 6. Адміністратор ----------
    await check('AD1', 'admin', 'Адмін бачить список користувачів', '200 + тестові користувачі', async () => {
      const res = await api('/api/admin/users', { session: sAdmin });
      const found = Array.isArray(res.data) && res.data.some((u) => u.email === student1.email);
      return { pass: res.status === 200 && found, actual: `status ${res.status}, count=${Array.isArray(res.data) ? res.data.length : 'n/a'}` };
    });

    await check('AD2', 'admin', 'Студент не має доступу до /api/admin/users', '403', async () => {
      const res = await api('/api/admin/users', { session: sStudent1 });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    await check('AD3', 'admin', 'Адмін змінює роль користувача (валідна роль)', '200, role=teacher', async () => {
      const res = await api(`/api/admin/users/${ids.temp}/role`, { method: 'PUT', session: sAdmin, json: { role: 'teacher' } });
      return { pass: res.status === 200 && res.data?.user?.role === 'teacher', actual: `status ${res.status}, role=${res.data?.user?.role}` };
    });

    await check('AD4', 'admin', 'Адмін не може призначити невалідну роль', '400', async () => {
      const res = await api(`/api/admin/users/${ids.temp}/role`, { method: 'PUT', session: sAdmin, json: { role: 'superadmin' } });
      return { pass: res.status === 400, actual: `status ${res.status}` };
    });

    await check('AD5', 'admin', 'Адмін видаляє користувача', '200', async () => {
      const res = await api(`/api/admin/users/${ids.temp}`, { method: 'DELETE', session: sAdmin });
      return { pass: res.status === 200, actual: `status ${res.status}` };
    });

    await check('AD6', 'admin', 'Адмін не може видалити адміністратора', '403', async () => {
      const res = await api(`/api/admin/users/${ids.admin}`, { method: 'DELETE', session: sAdmin });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    await check('AD7', 'admin', 'Адмін видаляє курс', '200 + курс зникає', async () => {
      const createRes = await api('/api/courses', { method: 'POST', session: sTeacher, json: { title: 'Baseline Course To Delete', description: 'temp' } });
      const courseId = createRes.data?.course?.id;
      const deleteRes = await api(`/api/admin/courses/${courseId}`, { method: 'DELETE', session: sAdmin });
      const getRes = await api(`/api/courses/${courseId}`, { session: sTeacher });
      return { pass: createRes.status === 201 && deleteRes.status === 200 && getRes.status === 404, actual: `create=${createRes.status}, delete=${deleteRes.status}, getAfter=${getRes.status}` };
    });

    // ---------- 7. Негативні перевірки доступу (очікувані 403, фактично фіксуємо IDOR) ----------
    await check('N1', 'security', 'Незарахований студент не може здати завдання курсу', '403', async () => {
      const form = makeFileForm('file', 'baseline-outsider.txt', 'Outsider answer');
      const res = await api(`/api/assignments/${state.assignmentId}/submit`, { method: 'POST', session: sStudent2, form });
      trackUploadUrl(res.data?.submission?.file_url);
      return { pass: res.status === 403, actual: `status ${res.status}, submissionId=${res.data?.submission?.id}` };
    });

    await check('N2', 'security', 'Сторонній викладач не може створювати завдання в чужому курсі', '403', async () => {
      const form = new FormData();
      form.append('title', 'Foreign Assignment');
      form.append('description', 'Поза межами прав');
      const res = await api(`/api/courses/${state.courseId}/assignments`, { method: 'POST', session: sTeacher2, form });
      state.foreignAssignmentId = res.data?.assignment?.id;
      return { pass: res.status === 403, actual: `status ${res.status}, id=${state.foreignAssignmentId}` };
    });

    await check('N3', 'security', 'Сторонній викладач не може оцінювати роботи чужого курсу', '403', async () => {
      const res = await api(`/api/assignments/${state.assignmentId}/grade`, {
        method: 'POST', session: sTeacher2, json: { student_id: ids.student2, score: 50, feedback: 'Чужий викладач' }
      });
      return { pass: res.status === 403, actual: `status ${res.status}` };
    });

    await check('N4', 'security', 'Викладач не може здавати тест як студент', '403', async () => {
      const res = await api(`/api/quizzes/${state.quizId}/submit`, { method: 'POST', session: sTeacher, json: { answers: quizAnswers } });
      return { pass: res.status === 403, actual: `status ${res.status}, score=${res.data?.score}` };
    });

    await check('N5', 'quizzes', 'Незарахований студент не може здати тест курсу', '403', async () => {
      const res = await api(`/api/quizzes/${state.quizId}/submit`, { method: 'POST', session: sStudent2, json: { answers: quizAnswers } });
      return { pass: res.status === 403, actual: `status ${res.status}, score=${res.data?.score}` };
    });

    await check('N6', 'quizzes', 'Тест без питань не створюється', '400', async () => {
      const res = await api(`/api/quizzes/course/${state.courseId}`, {
        method: 'POST', session: sTeacher, json: { title: 'Empty Quiz', description: '', questions: [] }
      });
      state.emptyQuizId = res.data?.quizId;
      return { pass: res.status === 400, actual: `status ${res.status}, quizId=${state.emptyQuizId}` };
    });

    if (state.emptyQuizId) {
      await check('N7', 'quizzes', 'Здача тесту без питань не падає з 500', '400', async () => {
        const res = await api(`/api/quizzes/${state.emptyQuizId}/submit`, { method: 'POST', session: sStudent2, json: { answers: {} } });
        return { pass: res.status === 400, actual: `status ${res.status}, data=${JSON.stringify(res.data)}` };
      });
    }
  } finally {
    if (!KEEP_DATA) {
      try {
        await db.query(
          "DELETE FROM admin_audit_log WHERE actor_email LIKE 'baseline.%@example.test' OR details::text ILIKE '%baseline.%@example.test%'"
        );
        await db.query("DELETE FROM users WHERE email LIKE 'baseline.%@example.test'");
      } catch (cleanupError) {
        console.error('DB cleanup error:', cleanupError.message);
      }
      for (const filename of new Set(uploadedFiles)) {
        const filePath = path.join(UPLOADS_DIR, filename);
        try {
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch (cleanupError) {
          console.error(`File cleanup error (${filename}):`, cleanupError.message);
        }
      }
    } else {
      console.log('--keep: тестові дані та файли залишено для ручного аналізу.');
    }
    try {
      await db.end();
    } catch {
      // ignore
    }
  }

  const passed = checks.filter((c) => c.pass).length;
  const failed = checks.length - passed;
  console.log(`\nSUMMARY: ${passed}/${checks.length} passed, ${failed} failed (defects)`);
  if (failed > 0) {
    console.log('FAILED CHECKS:');
    for (const item of checks.filter((c) => !c.pass)) {
      console.log(`- ${item.id} [${item.area}] ${item.name}: expected ${item.expected}, actual ${item.actual}`);
    }
  }
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('SMOKE CRASH:', error);
  process.exit(2);
});
