import { test, expect } from '@playwright/test';
import {
  TEST_PASSWORD,
  courseCard,
  createAssignmentViaApi,
  createCourseViaApi,
  createQuizViaApi,
  findUserByEmail,
  gradeAssignmentViaApi,
  loginViaApi,
  openCourseFromDashboard,
  registerViaApi,
  registerViaUi,
  uniqueEmail,
  uniqueTitle,
} from './helpers.js';

test('студент реєструється, вчиться, здає роботу і тест та отримує сертифікат', async ({ page }) => {
  const teacher = await registerViaApi({
    name: 'E2E Викладач Курсу',
    email: uniqueEmail('teacher-course'),
    role: 'teacher',
  });
  const teacherLogin = await loginViaApi(teacher.email);

  const courseTitle = uniqueTitle('E2E Студентський Курс');
  const assignmentTitle = uniqueTitle('E2E Практична');
  const quizTitle = uniqueTitle('E2E Підсумковий тест');
  const course = await createCourseViaApi(teacherLogin.session, {
    title: courseTitle,
    description: 'Курс для повного студентського сценарію.',
  });
  const assignment = await createAssignmentViaApi(teacherLogin.session, course.id, {
    title: assignmentTitle,
  });
  const quiz = await createQuizViaApi(teacherLogin.session, course.id, {
    title: quizTitle,
    question: 'Обери правильну відповідь',
    options: ['Так', 'Ні'],
    correctIndex: 0,
  });

  const student = {
    name: 'E2E Студент Марія',
    email: uniqueEmail('student-journey'),
    password: TEST_PASSWORD,
  };

  await registerViaUi(page, { ...student, role: 'student' });
  await page.getByRole('link', { name: 'Перейти до входу' }).click();
  await expect(page.getByRole('heading', { name: 'З поверненням' })).toBeVisible();
  await page.locator('#login-email').fill(student.email);
  await page.locator('#login-password').fill(student.password);
  await page.getByRole('button', { name: 'Увійти до акаунту' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name: 'Новий курс' })).toHaveCount(0);

  const card = courseCard(page, courseTitle);
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Приєднатися' }).click();
  await expect(card.getByText('Ви записані')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Приєднатися' })).toHaveCount(0);

  await openCourseFromDashboard(page, courseTitle);
  await expect(page.getByRole('heading', { name: assignmentTitle, level: 3 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Редагувати курс' })).toHaveCount(0);

  await page.locator(`#studentFile-${assignment.id}`).setInputFiles({
    name: 'student-work.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Моя робота для E2E'),
  });
  await expect(page.getByText('student-work.txt')).toBeVisible();
  await page.getByRole('button', { name: 'ВІДПРАВИТИ' }).click();
  await expect(page.getByText('Роботу здано', { exact: true })).toBeVisible();
  await expect(page.getByText('Очікує перевірки викладачем')).toBeVisible();

  const quizCard = page.locator('.page-surface').filter({
    has: page.getByRole('heading', { name: quizTitle, level: 3 }),
  });
  await quizCard.getByRole('link', { name: 'ПРОЙТИ' }).click();
  await expect(page).toHaveURL(new RegExp(`/quiz/${quiz.id}$`));
  await expect(page.getByRole('heading', { name: quizTitle, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Так', exact: true }).click();
  await expect(page.getByRole('button', { name: 'ЗАВЕРШИТИ ТЕСТ' })).toBeEnabled();
  await page.getByRole('button', { name: 'ЗАВЕРШИТИ ТЕСТ' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Підтвердити' }).click();
  await expect(page.getByRole('heading', { name: 'Блискучий результат!' })).toBeVisible();
  await page.getByRole('button', { name: 'ПОВЕРНУТИСЯ ДО КУРСУ' }).click();
  await expect(page).toHaveURL(new RegExp(`/course/${course.id}$`));
  await expect(page.getByRole('heading', { name: courseTitle, level: 1 })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Прогрес проходження курсу' }))
    .toHaveAttribute('aria-valuenow', '50');

  const studentRow = await findUserByEmail(student.email);
  expect(studentRow, 'registered student must exist in test DB').toBeTruthy();
  const gradeResponse = await gradeAssignmentViaApi(teacherLogin.session, assignment.id, {
    studentId: studentRow.id,
    score: 95,
    feedback: 'Чудова робота',
  });
  expect(gradeResponse.status, JSON.stringify(gradeResponse.data)).toBe(201);

  await page.reload();
  await expect(page.getByRole('heading', { name: courseTitle, level: 1 })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Прогрес проходження курсу' }))
    .toHaveAttribute('aria-valuenow', '100');
  await expect(page.getByText('Оцінка: 95/100')).toBeVisible();
  await expect(quizCard.getByText('ПРОЙДЕНО')).toBeVisible();
  await expect(quizCard.getByRole('link', { name: 'ПРОЙТИ' })).toHaveCount(0);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'ОТРИМАТИ СЕРТИФІКАТ' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^Сертифікат_.*\.pdf$/);
  expect(await download.failure()).toBeNull();

  const codeLink = page.locator('a[href^="/verify-certificate/"]').first();
  await expect(codeLink).toBeVisible();
  const certificateCode = (await codeLink.textContent()).trim();
  expect(certificateCode).toMatch(/^EP-\d{4}-/);
  await codeLink.click();
  await expect(page).toHaveURL(new RegExp(`/verify-certificate/${certificateCode}$`));
  await expect(page.getByText('Сертифікат дійсний')).toBeVisible();
  await expect(page.getByText(student.name)).toBeVisible();
  await expect(page.getByText(courseTitle)).toBeVisible();

  await page.getByRole('link', { name: 'Мої оцінки' }).click();
  await expect(page).toHaveURL(/\/my-grades$/);
  await expect(page.getByRole('heading', { name: 'Мої результати' })).toBeVisible();
  await expect(page.getByRole('heading', { name: courseTitle, level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: assignmentTitle, level: 3 })).toBeVisible();
  await expect(page.getByText('Чудова робота')).toBeVisible();
  await expect(page.getByText('95', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Сертифікати', exact: true }).click();
  await expect(page).toHaveURL(/\/certificates$/);
  await expect(page.getByRole('heading', { name: 'Мої сертифікати' })).toBeVisible();
  await expect(page.getByRole('heading', { name: courseTitle, level: 2 })).toBeVisible();
  await expect(page.getByText(certificateCode)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Завантажити PDF' })).toBeVisible();
});
