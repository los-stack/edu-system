'use strict';

/**
 * Сценарії листів підтвердження email і скидання пароля.
 * У локальному режимі без SMTP повертає dev-посилання/токен для перевірки
 * (ніколи — у production або коли пошта реально налаштована).
 */

const mailer = require('../config/mailer');
const {
    PURPOSE_PASSWORD_RESET,
    PURPOSE_EMAIL_VERIFICATION,
    issueToken
} = require('./authTokens');

function isDevDeliveryFallback() {
    return process.env.NODE_ENV !== 'production' && !mailer.canDeliverEmail();
}

async function sendEmailVerificationEmail(user) {
    const { token } = await issueToken(user.id, PURPOSE_EMAIL_VERIFICATION, {
        email: user.email,
        ttlMinutes: 24 * 60
    });
    const url = mailer.getFrontendUrl(`/verify-email?token=${encodeURIComponent(token)}`);
    const text = [
        `Вітаємо, ${user.name}!`,
        '',
        `Підтвердіть свою email-адресу ${user.email}, перейшовши за посиланням:`,
        url,
        '',
        'Посилання дійсне 24 години.'
    ].join('\n');

    const result = await mailer.sendMail({
        to: user.email,
        subject: 'Підтвердження email — EPlatform',
        text
    });

    const payload = { sent: Boolean(result.sent) };
    if (isDevDeliveryFallback()) {
        payload.devToken = token;
        payload.devUrl = url;
    }
    return payload;
}

async function sendPasswordResetEmail(user) {
    const { token } = await issueToken(user.id, PURPOSE_PASSWORD_RESET, {
        ttlMinutes: 60
    });
    const url = mailer.getFrontendUrl(`/reset-password?token=${encodeURIComponent(token)}`);
    const text = [
        `Вітаємо, ${user.name}!`,
        '',
        'Ви (або хтось інший) запросили скидання пароля в EPlatform.',
        'Щоб задати новий пароль, перейдіть за посиланням:',
        url,
        '',
        'Посилання дійсне 1 годину. Якщо ви не робили цей запит, просто проігноруйте лист.'
    ].join('\n');

    const result = await mailer.sendMail({
        to: user.email,
        subject: 'Скидання пароля — EPlatform',
        text
    });

    const payload = { sent: Boolean(result.sent) };
    if (isDevDeliveryFallback()) {
        payload.devToken = token;
        payload.devUrl = url;
    }
    return payload;
}

module.exports = {
    isDevDeliveryFallback,
    sendEmailVerificationEmail,
    sendPasswordResetEmail
};
