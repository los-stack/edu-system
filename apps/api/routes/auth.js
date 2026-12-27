const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { body, validationResult } = require('express-validator');
const authMiddleware = require('../middlewares/authMiddleware');
const { hashToken, PURPOSE_PASSWORD_RESET, PURPOSE_EMAIL_VERIFICATION } = require('../utils/authTokens');
const { sendEmailVerificationEmail, sendPasswordResetEmail } = require('../utils/emailFlows');
const { validatePasswordStrength } = require('../utils/passwordPolicy');

const router = express.Router();
const isProduction = process.env.NODE_ENV === 'production';
const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax'
};

const GENERIC_RESET_MESSAGE = 'Якщо акаунт з такою адресою існує, лист із інструкціями надіслано.';

router.post('/register', [
    body('name')
        .trim()
        .notEmpty().withMessage('Ім\'я є обов\'язковим')
        .isLength({ min: 2, max: 50 }).withMessage('Ім\'я має бути від 2 до 50 символів')
        .escape(),

    body('email')
        .trim()
        .notEmpty().withMessage('Email є обов\'язковим')
        .isEmail().withMessage('Некоректний формат email-адреси')
        .normalizeEmail(),

    body('password')
        .notEmpty().withMessage('Пароль є обов\'язковим')
        .isLength({ min: 6 }).withMessage('Пароль має містити мінімум 6 символів')
        .matches(/\d/).withMessage('Пароль має містити хоча б одну цифру'),

    body('role')
        .optional()
        .isIn(['student', 'teacher']).withMessage('Вказана недопустима роль')
], async (req, res) => {

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ error: errors.array()[0].msg });
    }

    try {
        const { name, email, password, role } = req.body;
        const safeRole = role || 'student';

        if (!['student', 'teacher'].includes(safeRole)) {
            return res.status(400).json({ error: 'Вказана недопустима роль' });
        }

        const userExists = await db.query('SELECT * FROM users WHERE email = $1', [email]);
        if (userExists.rows.length > 0) {
            return res.status(400).json({ error: 'Користувач з таким email вже існує' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUser = await db.query(
            'INSERT INTO users (name, email, password_hash, role, email_verified) VALUES ($1, $2, $3, $4, FALSE) RETURNING id, name, email, role, email_verified',
            [name, email, hashedPassword, safeRole]
        );

        const createdUser = newUser.rows[0];
        let verification = { sent: false };
        try {
            const flow = await sendEmailVerificationEmail(createdUser);
            verification = { sent: flow.sent };
            if (flow.devUrl) {
                verification.dev_url = flow.devUrl;
                verification.dev_token = flow.devToken;
            }
        } catch (verificationError) {
            console.error('Не вдалося надіслати лист підтвердження email:', verificationError.message);
        }

        res.status(201).json({
            message: 'Користувача успішно зареєстровано!',
            user: createdUser,
            email_verification: verification
        });

    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Користувач з таким email вже існує' });
        }
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера під час реєстрації' });
    }
});

router.post('/login', [
    body('email')
        .trim()
        .notEmpty().withMessage('Введіть email')
        .isEmail().withMessage('Некоректний формат email')
        .normalizeEmail(),

    body('password')
        .notEmpty().withMessage('Введіть пароль')
], async (req, res) => {

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ error: errors.array()[0].msg });
    }

    try {
        const { email, password } = req.body;

        const userResult = await db.query('SELECT * FROM users WHERE email = $1', [email]);

        if (userResult.rows.length === 0) {
            return res.status(401).json({ error: 'Невірний email або пароль' });
        }

        const user = userResult.rows[0];

        const validPassword = await bcrypt.compare(password, user.password_hash);
        if (!validPassword) {
            return res.status(401).json({ error: 'Невірний email або пароль' });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        res.cookie('token', token, {
            ...cookieOptions,
            maxAge: 24 * 60 * 60 * 1000
        });

        res.json({
            message: 'Успішний вхід!',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                avatar_url: user.avatar_url,
                email_verified: user.email_verified
            }
        });

    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера під час входу' });
    }
});

router.post('/logout', (req, res) => {
    res.clearCookie('token', cookieOptions);
    res.json({ message: 'Вихід успішний' });
});

router.post('/forgot-password', [
    body('email')
        .trim()
        .notEmpty().withMessage('Введіть email')
        .isEmail().withMessage('Некоректний формат email')
        .normalizeEmail()
], async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ error: errors.array()[0].msg });
    }

    try {
        const userRes = await db.query('SELECT id, name, email FROM users WHERE email = $1', [req.body.email]);
        if (userRes.rows.length === 0) {
            return res.json({ message: GENERIC_RESET_MESSAGE });
        }

        const flow = await sendPasswordResetEmail(userRes.rows[0]);
        const payload = { message: GENERIC_RESET_MESSAGE };
        if (flow.devUrl) {
            payload.dev_reset_token = flow.devToken;
            payload.dev_reset_url = flow.devUrl;
        }
        res.json(payload);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при надсиланні листа' });
    }
});

router.post('/reset-password', async (req, res) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const token = typeof body.token === 'string' ? body.token.trim() : '';
        const newPassword = body.newPassword;

        if (!token) {
            return res.status(400).json({ error: 'Відсутній токен скидання пароля' });
        }

        const passwordError = validatePasswordStrength(newPassword);
        if (passwordError) {
            return res.status(400).json({ error: passwordError });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);
        const tokenHash = hashToken(token);

        const outcome = await db.withTransaction(async (client) => {
            const tokenRes = await client.query(
                `SELECT id, user_id
                 FROM user_tokens
                 WHERE token_hash = $1
                   AND purpose = $2
                   AND used_at IS NULL
                   AND expires_at > NOW()
                 FOR UPDATE`,
                [tokenHash, PURPOSE_PASSWORD_RESET]
            );
            if (tokenRes.rows.length === 0) {
                return false;
            }

            const userId = tokenRes.rows[0].user_id;
            await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashedPassword, userId]);
            await client.query('UPDATE user_tokens SET used_at = NOW() WHERE id = $1', [tokenRes.rows[0].id]);
            await client.query(
                `UPDATE user_tokens
                 SET used_at = NOW()
                 WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
                [userId, PURPOSE_PASSWORD_RESET]
            );
            return true;
        });

        if (!outcome) {
            return res.status(400).json({ error: 'Посилання для скидання пароля недійсне або термін його дії минув.' });
        }

        res.json({ message: 'Пароль успішно змінено! Увійдіть з новим паролем.' });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при скиданні пароля' });
    }
});

router.post('/verify-email', async (req, res) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const token = typeof body.token === 'string' ? body.token.trim() : '';
        if (!token) {
            return res.status(400).json({ error: 'Відсутній токен підтвердження email' });
        }

        const tokenHash = hashToken(token);
        const outcome = await db.withTransaction(async (client) => {
            const tokenRes = await client.query(
                `SELECT id, user_id, email
                 FROM user_tokens
                 WHERE token_hash = $1
                   AND purpose = $2
                   AND used_at IS NULL
                   AND expires_at > NOW()
                 FOR UPDATE`,
                [tokenHash, PURPOSE_EMAIL_VERIFICATION]
            );
            if (tokenRes.rows.length === 0) {
                return { status: 400, message: 'Посилання підтвердження недійсне або термін його дії минув.' };
            }

            const tokenRow = tokenRes.rows[0];
            const userRes = await client.query('SELECT id, email FROM users WHERE id = $1', [tokenRow.user_id]);
            if (userRes.rows.length === 0) {
                return { status: 400, message: 'Користувача не знайдено.' };
            }

            const currentEmail = userRes.rows[0].email;
            if (String(currentEmail).toLowerCase() !== String(tokenRow.email || '').toLowerCase()) {
                return { status: 400, message: 'Email було змінено. Надішліть лист підтвердження повторно.' };
            }

            await client.query('UPDATE users SET email_verified = TRUE WHERE id = $1', [tokenRow.user_id]);
            await client.query('UPDATE user_tokens SET used_at = NOW() WHERE id = $1', [tokenRow.id]);
            await client.query(
                `UPDATE user_tokens
                 SET used_at = NOW()
                 WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
                [tokenRow.user_id, PURPOSE_EMAIL_VERIFICATION]
            );

            return { status: 200, message: 'Email успішно підтверджено!' };
        });

        res.status(outcome.status).json(outcome.status === 200
            ? { message: outcome.message }
            : { error: outcome.message });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при підтвердженні email' });
    }
});

router.post('/resend-verification', authMiddleware, async (req, res) => {
    try {
        const userRes = await db.query(
            'SELECT id, name, email, email_verified FROM users WHERE id = $1',
            [req.user.id]
        );
        if (userRes.rows.length === 0) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        const user = userRes.rows[0];
        if (user.email_verified) {
            return res.status(400).json({ error: 'Email уже підтверджено.' });
        }

        const flow = await sendEmailVerificationEmail(user);
        const payload = { message: 'Лист із підтвердженням email надіслано.', sent: flow.sent };
        if (flow.devUrl) {
            payload.dev_verify_token = flow.devToken;
            payload.dev_verify_url = flow.devUrl;
        }
        res.json(payload);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при надсиланні листа' });
    }
});

module.exports = router;
