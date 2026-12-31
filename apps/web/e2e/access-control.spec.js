import { test, expect } from '@playwright/test';
import {
  API_URL,
  apiRequest,
  createAssignmentViaApi,
  createCourseViaApi,
  createQuizViaApi,
  datePlusDays,
  loginViaApi,
  loginViaUi,
  logoutViaUi,
  registerViaApi,
  submitAssignmentViaApi,
  uniqueEmail,
  uniqueTitle,
} from './helpers.js';

test('неавторизований користувач перенаправляється із захищених сторінок', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'З поверненням' })).toBeVisible();

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'З поверненням' })).toBeVisible();
});

test('студент не має доступу до адміністрування та чужих матеріалів курсу', async ({ page }) => {
  const teacher = await registerViaApi({
    name: 'E2E Викладач Власник',
    email: uniqueEmail('teacher-owner'),
    role: 'teacher',
  });
  const teacherLogin = await loginViaApi(teacher.email);
  const courseTitle = uniqueTitle('E2E Закритий Курс');
  const course = await createCourseViaApi(teacherLogin.session, { title: courseTitle });
  const assignment = await createAssignmentViaApi(teacherLogin.session, course.id, {
    title: uniqueTitle('E2E Закрите Завдання'),
  });
  const quiz = await createQuizViaApi(teacherLogin.session, course.id, {
    title: uniqueTitle('E2E Закритий Тест'),
  });

  const student = await registerViaApi({
    name: 'E2E Студент Без Доступу',
    email: uniqueEmail('student-no-access'),
    role: 'student',
  });

  await loginViaUi(page, student.email);
  await expect(page.getByRole('heading', { name: /З поверненням/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Адміністрування' })).toHaveCount(0);

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Керування платформою' })).toHaveCount(0);

  await page.goto(`/course/${course.id}`);
  await expect(page.getByRole('heading', { name: courseTitle, level: 1 })).toBeVisible();
  await expect(page.getByText('Ви ще не зараховані на цей курс.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'ПРОЙТИ' })).toHaveCount(0);
  await expect(page.getByText('Після зарахування')).toBeVisible();

  const studentLogin = await loginViaApi(student.email);
  const adminUsers = await apiRequest('/api/admin/users', { session: studentLogin.session });
  expect(adminUsers.status).toBe(403);
  const roleChange = await apiRequest(`/api/admin/users/${teacher.id}/role`, {
    method: 'PUT',
    session: studentLogin.session,
    json: { role: 'admin' },
  });
  expect(roleChange.status).toBe(403);

  const submitResponse = await submitAssignmentViaApi(studentLogin.session, assignment.id);
  expect(submitResponse.status).toBe(403);
  const quizGetResponse = await apiRequest(`/api/quizzes/${quiz.id}`, {
    session: studentLogin.session,
  });
  expect(quizGetResponse.status).toBe(403);
  const quizSubmitResponse = await apiRequest(`/api/quizzes/${quiz.id}/submit`, {
    method: 'POST',
    session: studentLogin.session,
    json: { answers: {} },
  });
  expect(quizSubmitResponse.status).toBe(403);
});

test('викладач не може редагувати чужий курс', async ({ page }) => {
  const owner = await registerViaApi({
    name: 'E2E Викладач Власник Курсу',
    email: uniqueEmail('teacher-owner-course'),
    role: 'teacher',
  });
  const ownerLogin = await loginViaApi(owner.email);
  const courseTitle = uniqueTitle('E2E Курс Іншого Викладача');
  const course = await createCourseViaApi(ownerLogin.session, { title: courseTitle });

  const foreignTeacher = await registerViaApi({
    name: 'E2E Викладач Без Прав',
    email: uniqueEmail('teacher-foreign'),
    role: 'teacher',
  });
  const foreignLogin = await loginViaApi(foreignTeacher.email);

  const foreignUpdate = await apiRequest(`/api/courses/${course.id}`, {
    method: 'PUT',
    session: foreignLogin.session,
    json: { title: 'Несанкціонована зміна' },
  });
  expect(foreignUpdate.status).toBe(403);
  const foreignDelete = await apiRequest(`/api/courses/${course.id}`, {
    method: 'DELETE',
    session: foreignLogin.session,
  });
  expect(foreignDelete.status).toBe(403);

  const createForm = new FormData();
  createForm.append('title', 'Чуже завдання');
  createForm.append('description', 'Не мало б створитися');
  createForm.append('due_date', datePlusDays(5));
  const foreignAssignment = await apiRequest(`/api/courses/${course.id}/assignments`, {
    method: 'POST',
    session: foreignLogin.session,
    form: createForm,
  });
  expect(foreignAssignment.status).toBe(403);
  const foreignQuiz = await apiRequest(`/api/quizzes/course/${course.id}`, {
    method: 'POST',
    session: foreignLogin.session,
    json: {
      title: 'Чужий тест',
      questions: [{ question_text: 'Питання', options: ['А', 'Б'], correct_option_index: 0 }],
    },
  });
  expect(foreignQuiz.status).toBe(403);

  await loginViaUi(page, foreignTeacher.email);
  await page.goto(`/course/${course.id}`);
  await expect(page.getByRole('heading', { name: courseTitle, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Редагувати курс' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Створити нове завдання' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Перевірка робіт/ })).toHaveCount(0);
});

test('вихід завершує сесію та закриває доступ до API', async ({ page }) => {
  const student = await registerViaApi({
    name: 'E2E Студент Вихід',
    email: uniqueEmail('student-logout'),
    role: 'student',
  });
  await loginViaUi(page, student.email);
  await expect(page.getByRole('heading', { name: /З поверненням/ })).toBeVisible();

  const beforeLogout = await page.request.get(`${API_URL}/api/users/profile`);
  expect(beforeLogout.status()).toBe(200);

  await logoutViaUi(page);
  const afterLogout = await page.request.get(`${API_URL}/api/users/profile`);
  expect(afterLogout.status()).toBe(401);

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'З поверненням' })).toBeVisible();
});
