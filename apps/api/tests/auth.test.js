'use strict';

/**
 * T7.1: приклад тесту авторизації на ізольованій тестовій БД.
 *
 * Покриває реєстрацію без admin, вхід, захищений маршрут, зміну пароля
 * з інвалідацією старої сесії та вихід. Запускається через `npm test`
 * у apps/api (тестова БД створюється й очищується автоматично).
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const app = require('../app');
const db = require('../config/db');
const { Session, createApiClient, makeTestStamp } = require('./helpers/apiClient');

const PASSWORD = 'AuthTest123!';
const stamp = makeTestStamp();
let server;
let baseUrl = '';
let api;
let fetchCsrfToken;

function email(label) {
    return `authtest.${label}.${stamp}@example.test`;
}

before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const client = createApiClient(() => baseUrl, () => Boolean(server?.listening));
    api = client.api;
    fetchCsrfToken = client.fetchCsrfToken;

    await db.query("DELETE FROM users WHERE email LIKE 'authtest.%@example.test'");
});

after(async () => {
    try {
        await db.query("DELETE FROM users WHERE email LIKE 'authtest.%@example.test'");
    } catch (error) {
        console.error('Auth test DB cleanup error:', error.message);
    }
    if (server) {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
    }
    try {
        await db.pool.end();
    } catch {
        // ignore
    }
});

test('T7.1: реєстрація, вхід, зміна пароля та вихід (ізольована тестова БД)', async () => {
    const studentEmail = email('student');
    const adminEmail = email('admin');

    const publicAdmin = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'Auth Test Admin', email: adminEmail, password: PASSWORD, role: 'admin' }
    });
    assert.equal(publicAdmin.status, 400);

    const register = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'Auth Test Student', email: studentEmail, password: PASSWORD, role: 'student' }
    });
    assert.equal(register.status, 201, JSON.stringify(register.data));
    assert.equal(register.data.user.role, 'student');
    assert.equal(register.data.user.email, studentEmail);

    const anonymousProfile = await api('/api/users/profile');
    assert.equal(anonymousProfile.status, 401);

    const wrongPassword = await api('/api/auth/login', {
        method: 'POST',
        json: { email: studentEmail, password: 'WrongPass999!' }
    });
    assert.equal(wrongPassword.status, 401);

    const session = new Session();
    const login = await api('/api/auth/login', {
        method: 'POST',
        session,
        json: { email: studentEmail, password: PASSWORD }
    });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.equal(login.data.user.role, 'student');
    assert.ok(session.cookies.get('token'), 'cookie token має бути встановлена');

    const profile = await api('/api/users/profile', { session });
    assert.equal(profile.status, 200);
    assert.equal(profile.data.email, studentEmail);

    const wrongCurrent = await api('/api/users/password', {
        method: 'PUT',
        session,
        json: { currentPassword: 'WrongPass999!', newPassword: 'NewAuth456!' }
    });
    assert.equal(wrongCurrent.status, 400);

    const changed = await api('/api/users/password', {
        method: 'PUT',
        session,
        json: { currentPassword: PASSWORD, newPassword: 'NewAuth456!' }
    });
    assert.equal(changed.status, 200, JSON.stringify(changed.data));

    // Стара сесія інвалідована через token_version.
    const staleProfile = await api('/api/users/profile', { session });
    assert.equal(staleProfile.status, 401);

    const oldPasswordLogin = await api('/api/auth/login', {
        method: 'POST',
        json: { email: studentEmail, password: PASSWORD }
    });
    assert.equal(oldPasswordLogin.status, 401);

    const newSession = new Session();
    const newLogin = await api('/api/auth/login', {
        method: 'POST',
        session: newSession,
        json: { email: studentEmail, password: 'NewAuth456!' }
    });
    assert.equal(newLogin.status, 200);
    assert.ok(newSession.cookies.get('token'));

    const logout = await api('/api/auth/logout', { method: 'POST', session: newSession });
    assert.equal(logout.status, 200);
    assert.equal(newSession.cookies.has('token'), false);

    // Після виходу cookie відсутня — захищений маршрут повертає 401.
    const afterLogoutProfile = await api('/api/users/profile', { session: newSession });
    assert.equal(afterLogoutProfile.status, 401);

    // Перевірка, що тестова БД справді ізольована від dev-бази.
    assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);
    const csrfForFreshJar = await fetchCsrfToken(new Session());
    assert.ok(csrfForFreshJar);
});
