'use strict';

/**
 * Створення in-app сповіщень і best-effort email-дублювання.
 * Помилки email ніколи не переривають основну операцію.
 */

const db = require('../config/db');
const mailer = require('../config/mailer');

async function createNotification(executor, userId, { message, type, link = null }) {
    const result = await executor.query(
        'INSERT INTO notifications (user_id, message, type, link) VALUES ($1, $2, $3, $4) RETURNING *',
        [userId, message, type, link]
    );
    return result.rows[0];
}

async function sendNotificationEmail(userId, { subject, message, link = null }) {
    try {
        const userRes = await db.query('SELECT email FROM users WHERE id = $1', [userId]);
        const email = userRes.rows[0] && userRes.rows[0].email;
        if (!email) return;

        const url = link ? mailer.getFrontendUrl(link) : null;
        const text = url ? `${message}\n\nПереглянути: ${url}` : message;
        await mailer.sendMail({
            to: email,
            subject: subject || 'Сповіщення EPlatform',
            text
        });
    } catch (error) {
        console.error('Помилка надсилання email-сповіщення:', error.message);
    }
}

async function notifyUser(userId, { message, type, link = null, emailSubject = null }) {
    const notification = await createNotification(db, userId, { message, type, link });
    await sendNotificationEmail(userId, {
        subject: emailSubject || `EPlatform: ${message}`,
        message,
        link
    });
    return notification;
}

async function notifyMany(userIds, { message, type, link = null, emailSubject = null }) {
    const uniqueIds = [...new Set(userIds)];
    if (uniqueIds.length === 0) return [];

    const notifications = await Promise.all(
        uniqueIds.map((userId) => createNotification(db, userId, { message, type, link }))
    );

    await Promise.allSettled(
        uniqueIds.map((userId) => sendNotificationEmail(userId, {
            subject: emailSubject || `EPlatform: ${message}`,
            message,
            link
        }))
    );

    return notifications;
}

module.exports = {
    createNotification,
    sendNotificationEmail,
    notifyUser,
    notifyMany
};
