import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const { createApiClient } = require('../../api/tests/helpers/apiClient.js');
const { Client } = require('../../api/node_modules/pg');

export const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5100';
export const TEST_PASSWORD = 'E2ePass123!';

const apiClient = createApiClient(() => API_URL, () => true);
export const Session = apiClient.Session;
export const apiRequest = apiClient.api;

export function uniqueEmail(label) {
  const suffix = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  return `e2e.${label}.${suffix}@example.test`;
}

export function uniqueTitle(prefix) {
  const suffix = `${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  return `${prefix} ${suffix}`;
}

export function datePlusDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

async function withDb(callback) {
  const connectionString = process.env.E2E_DATABASE_URL;
  if (!connectionString) {
    throw new Error('E2E_DATABASE_URL is required for direct test database access.');
  }
  const client = new Client({
    connectionString,
    ssl: process.env.E2E_DB_SSL === 'false' ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

export async function findUserByEmail(email) {
  return withDb(async (client) => {
    const result = await client.query(
      'SELECT id, name, email, role, email_verified FROM users WHERE email = $1',
      [email],
    );
    return result.rows[0] || null;
  });
}

export async function registerViaApi({
  name,
  email,
  password = TEST_PASSWORD,
  role = 'student',
}) {
  const session = new Session();
  const response = await apiRequest('/api/auth/register', {
    method: 'POST',
    session,
    json: { name, email, password, role },
  });
  expect(response.status, `register ${email}: ${JSON.stringify(response.data)}`).toBe(201);
  return {
    id: response.data.user.id,
    name,
    email,
    password,
    role,
    user: response.data.user,
  };
}

export async function createAdminViaApi({ name, email, password = TEST_PASSWORD }) {
  const created = await registerViaApi({ name, email, password, role: 'student' });
  return withDb(async (client) => {
    const result = await client.query(
      `UPDATE users
       SET role = 'admin', email_verified = TRUE
       WHERE id = $1
       RETURNING id, name, email, role`,
      [created.id],
    );
    return { ...created, ...result.rows[0], password };
  });
}

export async function loginViaApi(email, password = TEST_PASSWORD) {
  const session = new Session();
  const response = await apiRequest('/api/auth/login', {
    method: 'POST',
    session,
    json: { email, password },
  });
  expect(response.status, `login ${email}: ${JSON.stringify(response.data)}`).toBe(200);
  return { session, user: response.data.user };
}

export async function createCourseViaApi(session, { title, description = 'E2E курс' }) {
  const response = await apiRequest('/api/courses', {
    method: 'POST',
    session,
    json: { title, description },
  });
  expect(response.status, JSON.stringify(response.data)).toBe(201);
  return response.data.course;
}

export async function createAssignmentViaApi(session, courseId, {
  title,
  description = 'E2E завдання',
  dueDate = datePlusDays(7),
}) {
  const form = new FormData();
  form.append('title', title);
  form.append('description', description);
  form.append('due_date', dueDate);
  const response = await apiRequest(`/api/courses/${courseId}/assignments`, {
    method: 'POST',
    session,
    form,
  });
  expect(response.status, JSON.stringify(response.data)).toBe(201);
  return response.data.assignment;
}

export async function createQuizViaApi(session, courseId, {
  title,
  description = 'E2E тест',
  question = '2 + 2 = ?',
  options = ['4', '5'],
  correctIndex = 0,
}) {
  const response = await apiRequest(`/api/quizzes/course/${courseId}`, {
    method: 'POST',
    session,
    json: {
      title,
      description,
      questions: [{
        question_text: question,
        options,
        correct_option_index: correctIndex,
      }],
    },
  });
  expect(response.status, JSON.stringify(response.data)).toBe(201);
  return { id: response.data.quizId, title, question, options, correctIndex };
}

export async function enrollViaApi(session, courseId) {
  const response = await apiRequest(`/api/courses/${courseId}/enroll`, {
    method: 'POST',
    session,
    json: {},
  });
  expect(response.status, JSON.stringify(response.data)).toBe(201);
  return response.data;
}

export async function submitAssignmentViaApi(
  session,
  assignmentId,
  { fileName = 'e2e-work.txt', content = 'E2E student work', mimeType = 'text/plain' } = {},
) {
  const form = new FormData();
  form.append('file', new Blob([content], { type: mimeType }), fileName);
  return apiRequest(`/api/assignments/${assignmentId}/submit`, {
    method: 'POST',
    session,
    form,
  });
}

export async function gradeAssignmentViaApi(
  session,
  assignmentId,
  { studentId, score, feedback = '' },
) {
  return apiRequest(`/api/assignments/${assignmentId}/grade`, {
    method: 'POST',
    session,
    json: { student_id: studentId, score, feedback },
  });
}

export async function submitQuizViaApi(session, quizId, correctAnswerText) {
  const quizResponse = await apiRequest(`/api/quizzes/${quizId}`, { session });
  expect(quizResponse.status, JSON.stringify(quizResponse.data)).toBe(200);
  const question = quizResponse.data.questions[0];
  const correctOption = question.options.find((option) => option.answer_text === correctAnswerText);
  expect(correctOption, 'correct quiz option must exist').toBeTruthy();
  return apiRequest(`/api/quizzes/${quizId}/submit`, {
    method: 'POST',
    session,
    json: { answers: { [question.id]: correctOption.id } },
  });
}

export async function registerViaUi(page, { name, email, password = TEST_PASSWORD, role = 'student' }) {
  await page.goto('/register');
  await page.locator('#register-name').fill(name);
  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill(password);
  await page.locator('#register-role').selectOption(role);
  await page.getByRole('button', { name: 'Створити акаунт' }).click();
  await expect(page.getByRole('heading', { name: 'Перевірте пошту' })).toBeVisible();
}

export async function loginViaUi(page, email, password = TEST_PASSWORD) {
  await page.goto('/');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Увійти до акаунту' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

export async function logoutViaUi(page) {
  await page.getByRole('button', { name: 'Меню профілю' }).click();
  await page.getByRole('menuitem', { name: 'Вийти' }).click();
  await expect(page.getByRole('heading', { name: 'З поверненням' })).toBeVisible();
}

export function courseCard(page, title) {
  return page.locator('.course-card').filter({ hasText: title });
}

export async function openCourseFromDashboard(page, title) {
  const card = courseCard(page, title);
  await expect(card).toBeVisible();
  await card.getByRole('link', { name: 'Переглянути курс' }).click();
  await expect(page).toHaveURL(/\/course\/\d+$/);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  return Number(new URL(page.url()).pathname.split('/').pop());
}
