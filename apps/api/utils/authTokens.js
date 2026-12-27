'use strict';

/**
 * Одноразові токени підтвердження email і скидання пароля.
 * У БД зберігається лише SHA-256 хеш токена; сирий токен іде в лист.
 */

const crypto = require('crypto');
const db = require('../config/db');

const PURPOSE_PASSWORD_RESET = 'password_reset';
const PURPOSE_EMAIL_VERIFICATION = 'email_verification';

function hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

async function issueToken(userId, purpose, { email = null, ttlMinutes = 60 } = {}) {
    await db.query(
        'UPDATE user_tokens SET used_at = NOW() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
        [userId, purpose]
    );

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const result = await db.query(
        `INSERT INTO user_tokens (user_id, purpose, token_hash, email, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + ($5 * INTERVAL '1 minute'))
         RETURNING id, expires_at`,
        [userId, purpose, tokenHash, email, ttlMinutes]
    );

    return { token, expiresAt: result.rows[0].expires_at };
}

async function findValidToken(rawToken, purpose) {
    if (typeof rawToken !== 'string' || !rawToken.trim()) return null;
    const tokenHash = hashToken(rawToken.trim());
    const result = await db.query(
        `SELECT t.id, t.user_id, t.purpose, t.email, t.expires_at,
                u.name, u.email AS user_email, u.email_verified
         FROM user_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1
           AND t.purpose = $2
           AND t.used_at IS NULL
           AND t.expires_at > NOW()`,
        [tokenHash, purpose]
    );
    return result.rows[0] || null;
}

async function markTokenUsed(tokenId, client = db) {
    await client.query('UPDATE user_tokens SET used_at = NOW() WHERE id = $1 AND used_at IS NULL', [tokenId]);
}

async function invalidateUserTokens(userId, purpose, client = db) {
    await client.query(
        'UPDATE user_tokens SET used_at = NOW() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
        [userId, purpose]
    );
}

module.exports = {
    PURPOSE_PASSWORD_RESET,
    PURPOSE_EMAIL_VERIFICATION,
    hashToken,
    issueToken,
    findValidToken,
    markTokenUsed,
    invalidateUserTokens
};
