'use strict';

const ApiError = require('../utils/ApiError');

const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_NOT_NULL_VIOLATION = '23502';
const PG_CHECK_VIOLATION = '23514';
const PG_INVALID_DATA_CODES = new Set(['22P02', '22001', '22003', '22007', '22008', '22012']);

function notFound(req, res) {
    res.status(404).json({ error: 'Маршрут не знайдено' });
}

function safeLogPath(req) {
    const rawPath = req && typeof req.path === 'string' ? req.path : '';
    return rawPath.split('?')[0];
}

function logServerError(err, req) {
    const meta = {
        name: err && err.name ? String(err.name) : 'Error',
        code: err && typeof err.code === 'string' ? err.code.slice(0, 64) : undefined,
        method: req && req.method,
        path: safeLogPath(req)
    };
    // Never log raw error messages, bodies, query strings or headers:
    // they may contain passwords, tokens or personal data.
    console.error('Unhandled server error:', meta);
}

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
    if (res.headersSent) {
        return next(err);
    }

    // Invalid JSON body from express.json()
    if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err))) {
        return res.status(400).json({ error: 'Некоректний JSON у тілі запиту' });
    }

    // Payload too large from express.json({ limit })
    if (err && (err.type === 'entity.too.large' || err.code === 'LIMIT_JSON_SIZE')) {
        return res.status(413).json({ error: 'Тіло запиту занадто велике.' });
    }

    // Unsupported request body charset/encoding (body-parser)
    if (err && (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported')) {
        return res.status(415).json({ error: 'Непідтримуване кодування тіла запиту.' });
    }

    // Multer / upload errors
    if (err && (err.name === 'MulterError' || err.code === 'LIMIT_FILE_SIZE' || err.code === 'LIMIT_UNEXPECTED_FILE')) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: 'Файл занадто великий.' });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({ error: 'Непередбачене поле файлу.' });
        }
        return res.status(400).json({ error: 'Помилка завантаження файлу.' });
    }

    // Custom avatar/type errors
    if (err && err.code === 'INVALID_AVATAR_TYPE') {
        return res.status(400).json({ error: err.message || 'Недопустимий тип файлу.' });
    }

    if (err && err.code === 'CERT_CREATE_FAILED') {
        logServerError(err, req);
        return res.status(500).json({ error: 'Не вдалося створити новий сертифікат' });
    }

    // Application errors
    if (err instanceof ApiError) {
        const payload = { error: err.message || 'Помилка запиту' };
        return res.status(err.status || 400).json(payload);
    }

    // PostgreSQL constraint / data errors
    if (err && typeof err.code === 'string') {
        if (err.code === PG_UNIQUE_VIOLATION) {
            return res.status(409).json({ error: 'Запис з такими даними вже існує.' });
        }
        if (err.code === PG_FOREIGN_KEY_VIOLATION) {
            return res.status(400).json({ error: 'Повʼязаний запис не знайдено.' });
        }
        if (PG_INVALID_DATA_CODES.has(err.code)) {
            return res.status(400).json({ error: 'Некоректний формат даних.' });
        }
        if (err.code === PG_NOT_NULL_VIOLATION || err.code === PG_CHECK_VIOLATION) {
            return res.status(400).json({ error: 'Дані не відповідають вимогам.' });
        }
    }

    const status = err && Number.isInteger(err.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 500;

    if (status >= 500) {
        logServerError(err, req);
        return res.status(500).json({ error: 'Внутрішня помилка сервера.' });
    }

    return res.status(status).json({ error: 'Помилка запиту.' });
}

module.exports = { notFound, errorHandler };
