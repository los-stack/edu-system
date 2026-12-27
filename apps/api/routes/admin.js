const express = require('express');
const router = express.Router();
const db = require('../config/db');
const authMiddleware = require('../middlewares/authMiddleware');
const adminMiddleware = require('../middlewares/adminMiddleware');
const { parseId } = require('../utils/access');

const ALLOWED_ROLES = ['student', 'teacher', 'admin'];

router.get('/users', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const result = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id ASC');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Помилка сервера при отриманні користувачів' });
    }
});

router.put('/users/:id/role', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const userId = parseId(req.params.id);
        if (!userId) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        const role = req.body && typeof req.body === 'object' ? req.body.role : undefined;
        if (typeof role !== 'string' || !ALLOWED_ROLES.includes(role)) {
            return res.status(400).json({ error: 'Некоректна роль. Допустимі ролі: student, teacher, admin.' });
        }

        const outcome = await db.withTransaction(async (client) => {
            // Блокуємо всі рядки адміністраторів у сталому порядку, щоб
            // одночасні зміни ролей не залишили систему без адміністратора.
            const adminsRes = await client.query(
                "SELECT id FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE"
            );
            const targetRes = await client.query('SELECT id, role FROM users WHERE id = $1', [userId]);
            if (targetRes.rows.length === 0) {
                return { status: 404, body: { error: 'Користувача не знайдено' } };
            }

            const target = targetRes.rows[0];
            if (target.id === req.user.id && role !== target.role) {
                return { status: 403, body: { error: 'Не можна змінити власну роль' } };
            }

            if (target.role === 'admin' && role !== 'admin' && adminsRes.rows.length <= 1) {
                return { status: 403, body: { error: 'Не можна понизити останнього адміністратора' } };
            }

            const result = await client.query(
                'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role',
                [role, userId]
            );

            return {
                status: 200,
                body: { message: 'Роль успішно оновлено', user: result.rows[0] }
            };
        });

        return res.status(outcome.status).json(outcome.body);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Помилка при оновленні ролі' });
    }
});

router.delete('/users/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const userId = parseId(req.params.id);
        if (!userId) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        const userCheck = await db.query('SELECT id, role FROM users WHERE id = $1', [userId]);

        if (userCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        if (userCheck.rows[0].id === req.user.id) {
            return res.status(403).json({ error: 'Не можна видалити власний акаунт' });
        }

        if (userCheck.rows[0].role === 'admin') {
            return res.status(403).json({ error: 'Неможливо видалити адміністратора' });
        }

        await db.query('DELETE FROM users WHERE id = $1', [userId]);
        res.json({ message: 'Користувача та всі його дані успішно видалено' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Помилка при видаленні користувача' });
    }
});

router.delete('/courses/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const courseId = parseId(req.params.id);
        if (!courseId) {
            return res.status(404).json({ error: 'Курс не знайдено' });
        }

        const courseCheck = await db.query('SELECT id FROM courses WHERE id = $1', [courseId]);

        if (courseCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Курс не знайдено' });
        }

        await db.query('DELETE FROM courses WHERE id = $1', [courseId]);
        res.json({ message: 'Курс успішно видалено' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Помилка при видаленні курсу' });
    }
});

module.exports = router;
