'use strict';

/**
 * SMTP-транспорт для email-сповіщень і службових листів.
 *
 * Якщо SMTP_HOST задано — використовується реальний SMTP через nodemailer.
 * Якщо ні — лист не надсилається: у development текст листа виводиться в лог,
 * у production пишеться попередження. Помилки транспорту не валять основну дію.
 */

const nodemailer = require('nodemailer');

let cachedTransport = null;
let cachedTransportSignature = '';
let testTransport = null;

function isProduction() {
    return process.env.NODE_ENV === 'production';
}

function isSmtpConfigured() {
    return Boolean(process.env.SMTP_HOST && String(process.env.SMTP_HOST).trim());
}

function canDeliverEmail() {
    return Boolean(testTransport) || isSmtpConfigured();
}

function getFromAddress() {
    return process.env.SMTP_FROM || process.env.SMTP_USER || 'EPlatform <no-reply@eplatform.local>';
}

function getTransport() {
    const host = String(process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT) || 587;
    const secureEnv = process.env.SMTP_SECURE;
    const secure = secureEnv === undefined || secureEnv === ''
        ? port === 465
        : ['true', '1', 'yes'].includes(String(secureEnv).toLowerCase());
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    const signature = [host, port, secure, user || '', pass ? 'set' : ''].join('|');
    if (cachedTransport && cachedTransportSignature === signature) {
        return cachedTransport;
    }

    cachedTransport = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user ? { user, pass: pass || '' } : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
    });
    cachedTransportSignature = signature;
    return cachedTransport;
}

function getFrontendUrl(pathname = '') {
    const base = String(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    if (!pathname) return base;
    return `${base}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

async function sendMail({ to, subject, text, html }) {
    if (!to) {
        return { sent: false, skipped: true, reason: 'no_recipient' };
    }

    const message = {
        from: getFromAddress(),
        to,
        subject,
        text,
        html
    };

    if (testTransport) {
        try {
            const info = await testTransport.sendMail(message);
            return { sent: true, messageId: info && info.messageId };
        } catch (error) {
            console.error(`[mail] Помилка тестового транспорту: ${error.message}`);
            return { sent: false, error: error.message };
        }
    }

    if (!isSmtpConfigured()) {
        if (process.env.NODE_ENV !== 'test') {
            if (isProduction()) {
                console.warn('[mail] SMTP не налаштовано — email-сповіщення пропущено.');
            } else {
                console.log(`[mail:dev] SMTP не налаштовано — лист для ${to} не надіслано. Тема: ${subject}${text ? `\n${text}` : ''}`);
            }
        }
        return { sent: false, skipped: true, reason: 'smtp_not_configured' };
    }

    try {
        const info = await getTransport().sendMail(message);
        return { sent: true, messageId: info && info.messageId };
    } catch (error) {
        console.error(`[mail] Не вдалося надіслати лист на ${to}: ${error.message}`);
        return { sent: false, error: error.message };
    }
}

function setTransportForTesting(transport) {
    testTransport = transport || null;
}

module.exports = {
    isSmtpConfigured,
    canDeliverEmail,
    getFrontendUrl,
    sendMail,
    setTransportForTesting
};
