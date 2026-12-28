'use strict';

const db = require('../config/db');

async function listUsers() {
    const result = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id ASC');
    return result.rows;
}

async function updateUserRole({ actorId, userId, role }) {
    return db.withTransaction(async (client) => {
        const adminsRes = await client.query(
            "SELECT id FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE"
        );
        const targetRes = await client.query('SELECT id, role FROM users WHERE id = $1', [userId]);
        if (targetRes.rows.length === 0) {
            return { status: 404, body: { error: 'Користувача не знайдено' } };
        }

        const target = targetRes.rows[0];
        if (target.id === actorId && role !== target.role) {
            return { status: 403, body: { error: 'Не можна змінити власну роль' } };
        }

        if (target.role === 'admin' && role !== 'admin' && adminsRes.rows.length <= 1) {
            return { status: 403, body: { error: 'Не можна понизити останнього адміністратора' } };
        }

        const result = await client.query(
            'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role',
            [role, userId]
        );

        return { status: 200, body: { message: 'Роль успішно оновлено', user: result.rows[0] } };
    });
}

async function deleteUser({ actorId, userId }) {
    const userCheck = await db.query('SELECT id, role FROM users WHERE id = $1', [userId]);
    if (userCheck.rows.length === 0) {
        return { status: 404, body: { error: 'Користувача не знайдено' } };
    }
    if (userCheck.rows[0].id === actorId) {
        return { status: 403, body: { error: 'Не можна видалити власний акаунт' } };
    }
    if (userCheck.rows[0].role === 'admin') {
        return { status: 403, body: { error: 'Неможливо видалити адміністратора' } };
    }

    await db.query('DELETE FROM users WHERE id = $1', [userId]);
    return { status: 200, body: { message: 'Користувача та всі його дані успішно видалено' } };
}

async function deleteCourse(courseId) {
    const courseCheck = await db.query('SELECT id FROM courses WHERE id = $1', [courseId]);
    if (courseCheck.rows.length === 0) {
        return { status: 404, body: { error: 'Курс не знайдено' } };
    }
    await db.query('DELETE FROM courses WHERE id = $1', [courseId]);
    return { status: 200, body: { message: 'Курс успішно видалено' } };
}

module.exports = { listUsers, updateUserRole, deleteUser, deleteCourse };
