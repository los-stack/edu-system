'use strict';

const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

function createRateLimiter({ windowMs, limit, message }) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: (req, res) => {
            res.status(429).json({ error: message });
        }
    });
}

const authLimiter = createRateLimiter({
    windowMs: env.rateLimit.authWindowMs,
    limit: env.rateLimit.authMax,
    message: 'Забагато спроб. Спробуйте ще раз пізніше.'
});

const passwordLimiter = createRateLimiter({
    windowMs: env.rateLimit.authWindowMs,
    limit: env.rateLimit.authMax,
    message: 'Забагато спроб зміни пароля. Спробуйте ще раз пізніше.'
});

const uploadLimiter = createRateLimiter({
    windowMs: env.rateLimit.uploadWindowMs,
    limit: env.rateLimit.uploadMax,
    message: 'Забагато завантажень файлів. Спробуйте ще раз пізніше.'
});

module.exports = {
    createRateLimiter,
    authLimiter,
    passwordLimiter,
    uploadLimiter
};
