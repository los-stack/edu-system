'use strict';

const crypto = require('crypto');
const { csrfCookieOptions } = require('../utils/cookies');

const CSRF_COOKIE_NAME = 'csrf_token';
const CSRF_HEADER_NAME = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const TOKEN_RE = /^[a-f0-9]{64}$/;

function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

function tokensMatch(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
    } catch {
        return false;
    }
}

// Забезпечує наявність CSRF-cookie (double-submit) і кладе токен у req.csrfToken.
function ensureCsrfCookie(req, res, next) {
    const existing = req.cookies ? req.cookies[CSRF_COOKIE_NAME] : undefined;
    let token = typeof existing === 'string' && TOKEN_RE.test(existing) ? existing : null;

    if (!token) {
        token = generateToken();
        res.cookie(CSRF_COOKIE_NAME, token, csrfCookieOptions());
    }

    req.csrfToken = token;
    next();
}

function csrfProtection(req, res, next) {
    if (SAFE_METHODS.has(String(req.method || '').toUpperCase())) {
        return next();
    }

    const headerToken = req.get(CSRF_HEADER_NAME);
    if (!tokensMatch(req.csrfToken, headerToken)) {
        return res.status(403).json({
            error: 'Невалідний CSRF-токен. Оновіть сторінку та спробуйте ще раз.',
            code: 'CSRF_INVALID'
        });
    }

    return next();
}

function csrfTokenHandler(req, res) {
    res.json({ csrfToken: req.csrfToken });
}

module.exports = {
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    ensureCsrfCookie,
    csrfProtection,
    csrfTokenHandler
};
