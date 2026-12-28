'use strict';

const db = require('../config/db');

async function listForUser(userId, limit = 20) {
    const safeLimit = Number.isInteger(limit) && limit > 0 && limit <= 100 ? limit : 20;
    const result = await db.query(
        'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2',
        [userId, safeLimit]
    );
    return result.rows;
}

async function markAllRead(userId) {
    await db.query(
        'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE',
        [userId]
    );
}

module.exports = { listForUser, markAllRead };
