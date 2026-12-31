import { test, expect } from '@playwright/test';
import {
  TEST_PASSWORD,
  apiRequest,
  datePlusDays,
  enrollViaApi,
  loginViaApi,
  loginViaUi,
  openCourseFromDashboard,
  registerViaApi,
  registerViaUi,
  submitAssignmentViaApi,
  submitQuizViaApi,
  uniqueEmail,
  uniqueTitle,
} from './helpers.js';

test('викладач створює курс, завдання і тест, оцінює роботу та коментує її', async ({ page }) => {
  const teacherEmail = uniqueEmail('teacher');
  const teacherName = 'E2E Викладач Олена';
  const courseTitle = uniqueTitle('E2E Курс Викладача');
  const assignmentTitle = uniqueTitle('E2E Практична робота');
  const quizTitle = uniqueTitle('E2E Тест Знання');

  await registerViaUi(page, {
    name: teacherName,
    email: teacherEmail,
    password: TEST_PASSWORD,
    role: 'teacher',
  });
  await loginViaUi(page, teacherEmail);

  await expect(page.getByRole('button', { name: 'Новий курс' })).toBeVisible();
  await page.getByRole('button', { name: 'Новий курс' }).click();
  const courseDialog = page.getByRole('dialog');
  await expect(courseDialog.getByRole('heading', { name: 'Створити новий курс' })).toBeVisible();
  await courseDialog.locator('#course-title').fill(courseTitle);
  await courseDialog.locator('.ql-editor').fill('Опис курсу, створеного у E2E.');
  await courseDialog.getByRole('button', { name: 'Створити курс', exact: true }).click();
  await expect(courseDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: courseTitle, level: 3 })).toBeVisible();

  const courseId = await openCourseFromDashboard(page, courseTitle);

  await page.getByRole('button', { name: 'Створити нове завдання' }).click();
  const assignmentDialog = page.getByRole('dialog');
  await expect(assignmentDialog.getByRole('heading', { name: 'Створити нове завдання' })).toBeVisible();
  await assignmentDialog.locator('#assignment-title').fill(assignmentTitle);
  await assignmentDialog.locator('.ql-editor').fill('Виконайте практичну та надішліть файл.');
  await assignmentDialog.locator('#assignment-due-date').fill(datePlusDays(7));
  await assignmentDialog.getByRole('button', { name: 'Створити', exact: true }).click();
  await expect(assignmentDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: assignmentTitle, level: 3 })).toBeVisible();

  await page.getByRole('button', { name: 'Створити новий тест' }).click();
  const quizDialog = page.getByRole('dialog');
  await expect(quizDialog.getByRole('heading', { name: 'Створити новий тест' })).toBeVisible();
  await quizDialog.locator('#quiz-title').fill(quizTitle);
  await quizDialog.locator('#quiz-question-text-0').fill('Столиця України?');
  await quizDialog.getByLabel('Варіант відповіді 1', { exact: true }).fill('Київ');
  await quizDialog.getByLabel('Варіант відповіді 2', { exact: true }).fill('Львів');
  await quizDialog.getByRole('button', { name: 'Зберегти тест', exact: true }).click();
  await expect(quizDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: quizTitle, level: 3 })).toBeVisible();

  const teacherLogin = await loginViaApi(teacherEmail);
  const [assignmentsResponse, quizzesResponse] = await Promise.all([
    apiRequest(`/api/courses/${courseId}/assignments`, { session: teacherLogin.session }),
    apiRequest(`/api/quizzes/course/${courseId}`, { session: teacherLogin.session }),
  ]);
  expect(assignmentsResponse.status).toBe(200);
  expect(quizzesResponse.status).toBe(200);
  const assignment = assignmentsResponse.data.find((item) => item.title === assignmentTitle);
  const quiz = quizzesResponse.data.find((item) => item.title === quizTitle);
  expect(assignment, 'assignment created through UI').toBeTruthy();
  expect(quiz, 'quiz created through UI').toBeTruthy();

  const student = await registerViaApi({
    name: 'E2E Студент На перевірці',
    email: uniqueEmail('student-grading'),
    role: 'student',
  });
  const studentLogin = await loginViaApi(student.email);
  await enrollViaApi(studentLogin.session, courseId);
  const submitResponse = await submitAssignmentViaApi(studentLogin.session, assignment.id, {
    fileName: 'teacher-check.txt',
    content: 'Робота студента для перевірки',
  });
  expect(submitResponse.status, JSON.stringify(submitResponse.data)).toBe(200);
  const quizSubmitResponse = await submitQuizViaApi(studentLogin.session, quiz.id, 'Київ');
  expect(quizSubmitResponse.status, JSON.stringify(quizSubmitResponse.data)).toBe(200);
  expect(quizSubmitResponse.data.score).toBe(100);

  await page.reload();
  await expect(page.getByRole('heading', { name: courseTitle, level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: /Перевірка робіт/ }).click();
  const submissionsPanel = page.locator('#course-panel-submissions');
  await expect(submissionsPanel.getByRole('heading', { name: student.name, level: 3 })).toBeVisible();
  await submissionsPanel.getByLabel(`Бал для ${student.name}`).fill('88');
  await submissionsPanel.getByLabel(`Відгук для ${student.name}`).fill('Добре виконано');
  await submissionsPanel.getByRole('button', { name: 'ОЦІНИТИ' }).click();
  await expect(submissionsPanel.getByText('ОЦІНЕНО: 88/100')).toBeVisible();
  await expect(submissionsPanel.getByText('Добре виконано')).toBeVisible();

  await submissionsPanel.getByRole('button', { name: 'Змінити оцінку' }).click();
  await submissionsPanel.locator(`#edit-grade-score-${assignment.id}-${student.id}`).fill('92');
  await submissionsPanel.locator(`#edit-grade-feedback-${assignment.id}-${student.id}`).fill('Оновлений відгук');
  await submissionsPanel.getByRole('button', { name: 'ЗБЕРЕГТИ' }).click();
  await expect(submissionsPanel.getByText('ОЦІНЕНО: 92/100')).toBeVisible();
  await expect(submissionsPanel.getByText('Оновлений відгук')).toBeVisible();

  await page.getByRole('tab', { name: 'Навчання' }).click();
  await page.getByRole('button', { name: `Результати тесту ${quizTitle}` }).click();
  const resultsDialog = page.getByRole('dialog');
  await expect(resultsDialog.getByRole('heading', { name: 'Результати тесту' })).toBeVisible();
  await expect(resultsDialog.getByText(student.name)).toBeVisible();
  await expect(resultsDialog.getByText('100 / 100')).toBeVisible();
  await resultsDialog.getByRole('button', { name: 'Закрити результати тесту' }).click();

  const assignmentCard = page.locator('.page-surface').filter({
    has: page.getByRole('heading', { name: assignmentTitle, level: 3 }),
  });
  await assignmentCard.getByRole('button', { name: /Обговорення завдання/ }).click();
  await assignmentCard.locator(`#comment-input-${assignment.id}`).fill('Гарна робота, продовжуйте');
  await assignmentCard.getByRole('button', { name: 'Надіслати повідомлення' }).click();
  await expect(assignmentCard.getByText('Гарна робота, продовжуйте')).toBeVisible();
});
