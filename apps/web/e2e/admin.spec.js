import { test, expect } from '@playwright/test';
import {
  createAdminViaApi,
  createCourseViaApi,
  loginViaApi,
  loginViaUi,
  registerViaApi,
  uniqueEmail,
  uniqueTitle,
} from './helpers.js';

test('адміністратор змінює роль користувача та видаляє користувача й курс', async ({ page }) => {
  const admin = await createAdminViaApi({
    name: 'E2E Адміністратор',
    email: uniqueEmail('admin'),
  });
  const targetUser = await registerViaApi({
    name: 'E2E Цільовий Користувач',
    email: uniqueEmail('admin-target'),
    role: 'student',
  });
  const courseTeacher = await registerViaApi({
    name: 'E2E Викладач Курсу',
    email: uniqueEmail('admin-course-teacher'),
    role: 'teacher',
  });
  const teacherLogin = await loginViaApi(courseTeacher.email);
  const courseTitle = uniqueTitle('E2E Курс Для Видалення');
  await createCourseViaApi(teacherLogin.session, { title: courseTitle });

  await loginViaUi(page, admin.email, admin.password);
  await expect(page.getByRole('link', { name: 'Адміністрування' })).toBeVisible();
  await page.getByRole('link', { name: 'Адміністрування' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Керування платформою', level: 1 })).toBeVisible();

  const usersPanel = page.locator('#admin-panel-users');
  await expect(usersPanel.getByText(targetUser.email)).toBeVisible();
  await expect(page.locator(`#role-select-${admin.id}`)).toBeDisabled();

  const roleSelect = page.locator(`#role-select-${targetUser.id}`);
  await roleSelect.selectOption('teacher');
  await expect(page.getByText('Роль успішно оновлено')).toBeVisible();
  await expect(roleSelect).toHaveValue('teacher');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Керування платформою', level: 1 })).toBeVisible();
  await expect(page.locator(`#role-select-${targetUser.id}`)).toHaveValue('teacher');

  await page.getByRole('button', { name: `Видалити користувача ${targetUser.name}` }).click();
  const userConfirm = page.getByRole('dialog');
  await expect(userConfirm.getByRole('heading', { name: 'Видалити користувача?' })).toBeVisible();
  await userConfirm.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(page.getByText('Користувача видалено')).toBeVisible();
  await expect(page.getByText(targetUser.email)).toHaveCount(0);

  await page.getByRole('tab', { name: 'Всі курси' }).click();
  const coursesPanel = page.locator('#admin-panel-courses');
  await expect(coursesPanel.getByText(courseTitle)).toBeVisible();
  await page.getByRole('button', { name: `Видалити курс ${courseTitle}` }).click();
  const courseConfirm = page.getByRole('dialog');
  await expect(courseConfirm.getByRole('heading', { name: 'Видалити курс?' })).toBeVisible();
  await courseConfirm.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(page.getByText('Курс видалено')).toBeVisible();
  await expect(coursesPanel.getByText(courseTitle)).toHaveCount(0);
});
