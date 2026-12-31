'use strict';

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const env = require('../config/env');
const { hashToken, PURPOSE_PASSWORD_RESET, PURPOSE_EMAIL_VERIFICATION } = require('../utils/authTokens');
const { sendEmailVerificationEmail, sendPasswordResetEmail } = require('../utils/emailFlows');
const { validatePasswordStrength } = require('../utils/passwordPolicy');
const { authCookieOptions } = require('../utils/cookies');

const GENERIC_RESET_MESSAGE = 'Якщо акаунт з такою адресою існує, лист із інструкціями надіслано.';
const TOKEN_TTL_SECONDS = 24 * 60 * 60;

function cookieOptions() {
    return authCookieOptions();
}

function signToken(user) {
    return jwt.sign(
        {
            id: user.id,
            role: user.role,
            tv: Number(user.token_version) || 0
        },
        env.jwtSecret,
        { expiresIn: TOKEN_TTL_SECONDS }
    );
}

async function register({ name, email, password, role }) {
    const safeRole = role || 'student';
    if (!['student', 'teacher'].includes(safeRole)) {
        return { status: 400, body: { error: 'Вказана недопустима роль' } };
    }

    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
        return { status: 400, body: { error: passwordError } };
    }

    const userExists = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (userExists.rows.length > 0) {
        return { status: 400, body: { error: 'Користувач з таким email вже існує' } };
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    let newUser;
    try {
        newUser = await db.query(
            'INSERT INTO users (name, email, password_hash, role, email_verified) VALUES ($1, $2, $3, $4, FALSE) RETURNING id, name, email, role, email_verified',
            [name, email, hashedPassword, safeRole]
        );
    } catch (error) {
        if (error.code === '23505') {
            return { status: 400, body: { error: 'Користувач з таким email вже існує' } };
        }
        throw error;
    }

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

    return {
        status: 201,
        body: {
            message: 'Користувача успішно зареєстровано!',
            user: createdUser,
            email_verification: verification
        }
    };
}

async function login({ email, password }) {
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
        return { status: 400, body: { error: 'Введіть email і пароль' } };
    }

    const userResult = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (userResult.rows.length === 0) {
        return { status: 401, body: { error: 'Невірний email або пароль' } };
    }

    const user = userResult.rows[0];
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
        return { status: 401, body: { error: 'Невірний email або пароль' } };
    }

    const token = signToken(user);
    return {
        status: 200,
        token,
        body: {
            message: 'Успішний вхід!',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                avatar_url: user.avatar_url,
                email_verified: user.email_verified
            }
        }
    };
}

async function forgotPassword(email) {
    const userRes = await db.query('SELECT id, name, email FROM users WHERE email = $1', [email]);
    if (userRes.rows.length === 0) {
        return { status: 200, body: { message: GENERIC_RESET_MESSAGE } };
    }

    const flow = await sendPasswordResetEmail(userRes.rows[0]);
    const payload = { message: GENERIC_RESET_MESSAGE };
    if (flow.devUrl) {
        payload.dev_reset_token = flow.devToken;
        payload.dev_reset_url = flow.devUrl;
    }
    return { status: 200, body: payload };
}

async function resetPassword({ token, newPassword }) {
    if (typeof token !== 'string' || !token) {
        return { status: 400, body: { error: 'Відсутній токен скидання пароля' } };
    }

    const passwordError = validatePasswordStrength(newPassword);
    if (passwordError) {
        return { status: 400, body: { error: passwordError } };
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
        await client.query(
            'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2',
            [hashedPassword, userId]
        );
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
        return { status: 400, body: { error: 'Посилання для скидання пароля недійсне або термін його дії минув.' } };
    }

    return { status: 200, body: { message: 'Пароль успішно змінено! Увійдіть з новим паролем.' } };
}

async function verifyEmail(token) {
    if (typeof token !== 'string' || !token) {
        return { status: 400, body: { error: 'Відсутній токен підтвердження email' } };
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

    return outcome.status === 200
        ? { status: 200, body: { message: outcome.message } }
        : { status: outcome.status, body: { error: outcome.message } };
}

async function resendVerification(userId) {
    const userRes = await db.query(
        'SELECT id, name, email, email_verified FROM users WHERE id = $1',
        [userId]
    );
    if (userRes.rows.length === 0) {
        return { status: 404, body: { error: 'Користувача не знайдено' } };
    }

    const user = userRes.rows[0];
    if (user.email_verified) {
        return { status: 400, body: { error: 'Email уже підтверджено.' } };
    }

    const flow = await sendEmailVerificationEmail(user);
    const payload = { message: 'Лист із підтвердженням email надіслано.', sent: flow.sent };
    if (flow.devUrl) {
        payload.dev_verify_token = flow.devToken;
        payload.dev_verify_url = flow.devUrl;
    }
    return { status: 200, body: payload };
}

module.exports = {
    cookieOptions,
    TOKEN_TTL_SECONDS,
    register,
    login,
    forgotPassword,
    resetPassword,
    verifyEmail,
    resendVerification
};
