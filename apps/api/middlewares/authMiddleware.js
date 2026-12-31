'use strict';

const jwt = require('jsonwebtoken');
const db = require('../config/db');
const env = require('../config/env');
const { authCookieOptions } = require('../utils/cookies');

module.exports = async function (req, res, next) {
    const token = req.cookies.token;

    if (!token) {
        return res.status(401).json({ error: 'Немає доступу. Авторизуйтесь.' });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, env.jwtSecret);
    } catch (err) {
        res.clearCookie('token', authCookieOptions());
        return res.status(401).json({ error: 'Сесія закінчилась. Будь ласка, увійдіть знову.' });
    }

    const userId = Number(decoded && decoded.id);
    if (!Number.isInteger(userId) || userId <= 0) {
        res.clearCookie('token', authCookieOptions());
        return res.status(401).json({ error: 'Сесія закінчилась. Будь ласка, увійдіть знову.' });
    }

    try {
        const userResult = await db.query(
            'SELECT id, name, email, role, avatar_url, email_verified, token_version FROM users WHERE id = $1',
            [userId]
        );

        if (userResult.rows.length === 0) {
            res.clearCookie('token', authCookieOptions());
            return res.status(401).json({ error: 'Користувача не знайдено. Увійдіть знову.' });
        }

        const user = userResult.rows[0];

        // Версія сесії збільшується при зміні пароля/ролі: старі JWT стають недійсними.
        if (Number(decoded.tv) !== Number(user.token_version)) {
            res.clearCookie('token', authCookieOptions());
            return res.status(401).json({ error: 'Сесія закінчилась. Будь ласка, увійдіть знову.' });
        }

        // Роль і дані користувача завжди беруться з БД, тому зміна ролі
        // або видалення користувача діють одразу, без повторного входу.
        delete user.token_version;
        req.user = user;
        return next();
    } catch (error) {
        console.error('Помилка перевірки користувача:', error.message);
        return res.status(500).json({ error: 'Помилка сервера при перевірці доступу' });
    }
};
