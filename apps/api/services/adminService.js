'use strict';

const db = require('../config/db');
const { deleteStoredFile } = require('../config/cloudinary');

async function writeAuditLog(client, { actor, action, targetType, targetId, details = {} }) {
    await client.query(
        `INSERT INTO admin_audit_log
            (actor_id, actor_email, actor_role, action, target_type, target_id, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
            actor.id,
            actor.email || null,
            actor.role || null,
            action,
            targetType,
            targetId,
            JSON.stringify(details)
        ]
    );
}

async function listUsers() {
    const result = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id ASC');
    return result.rows;
}

async function listAuditLogs(limit = 100) {
    const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 100;
    const result = await db.query(
        `SELECT id, actor_id, actor_email, actor_role, action, target_type, target_id,
                details, created_at
         FROM admin_audit_log
         ORDER BY created_at DESC, id DESC
         LIMIT $1`,
        [safeLimit]
    );
    return result.rows;
}

async function updateUserRole({ actor, userId, role }) {
    return db.withTransaction(async (client) => {
        const adminsRes = await client.query(
            "SELECT id FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE"
        );
        const targetRes = await client.query(
            'SELECT id, name, email, role FROM users WHERE id = $1 FOR UPDATE',
            [userId]
        );
        if (targetRes.rows.length === 0) {
            return { status: 404, body: { error: 'Користувача не знайдено' } };
        }

        const target = targetRes.rows[0];
        if (target.id === actor.id && role !== target.role) {
            return { status: 403, body: { error: 'Не можна змінити власну роль' } };
        }

        if (target.role === 'admin' && role !== 'admin' && adminsRes.rows.length <= 1) {
            return { status: 403, body: { error: 'Не можна понизити останнього адміністратора' } };
        }

        if (target.role === role) {
            return {
                status: 200,
                body: {
                    message: 'Роль успішно оновлено',
                    user: { id: target.id, name: target.name, email: target.email, role: target.role }
                }
            };
        }

        const result = await client.query(
            `UPDATE users
             SET role = $1, token_version = token_version + 1
             WHERE id = $2
             RETURNING id, name, email, role`,
            [role, userId]
        );

        await writeAuditLog(client, {
            actor,
            action: 'user.role.update',
            targetType: 'user',
            targetId: userId,
            details: { email: target.email, old_role: target.role, new_role: role }
        });

        return { status: 200, body: { message: 'Роль успішно оновлено', user: result.rows[0] } };
    });
}

async function deleteUser({ actor, userId }) {
    const outcome = await db.withTransaction(async (client) => {
        const userCheck = await client.query(
            'SELECT id, name, email, role, avatar_url FROM users WHERE id = $1 FOR UPDATE',
            [userId]
        );
        if (userCheck.rows.length === 0) {
            return { status: 404, body: { error: 'Користувача не знайдено' } };
        }
        const target = userCheck.rows[0];
        if (target.id === actor.id) {
            return { status: 403, body: { error: 'Не можна видалити власний акаунт' } };
        }
        if (target.role === 'admin') {
            return { status: 403, body: { error: 'Неможливо видалити адміністратора' } };
        }

        const filesRes = await client.query(`
            SELECT avatar_url AS file_url FROM users WHERE id = $1 AND avatar_url IS NOT NULL
            UNION
            SELECT file_url FROM submissions WHERE student_id = $1 AND file_url IS NOT NULL
            UNION
            SELECT a.file_url
            FROM assignments a
            JOIN courses c ON c.id = a.course_id
            WHERE c.teacher_id = $1 AND a.file_url IS NOT NULL
            UNION
            SELECT s.file_url
            FROM submissions s
            JOIN assignments a ON a.id = s.assignment_id
            JOIN courses c ON c.id = a.course_id
            WHERE c.teacher_id = $1 AND s.file_url IS NOT NULL
        `, [userId]);

        await client.query('DELETE FROM users WHERE id = $1', [userId]);
        await writeAuditLog(client, {
            actor,
            action: 'user.delete',
            targetType: 'user',
            targetId: userId,
            details: { email: target.email, name: target.name, role: target.role }
        });

        return {
            status: 200,
            body: { message: 'Користувача та всі його дані успішно видалено' },
            files: filesRes.rows.map((row) => row.file_url)
        };
    });

    if (outcome.files && outcome.files.length > 0) {
        await Promise.allSettled(outcome.files.map((fileUrl) => deleteStoredFile(fileUrl)));
    }
    return { status: outcome.status, body: outcome.body };
}

async function deleteCourse({ actor, courseId }) {
    const outcome = await db.withTransaction(async (client) => {
        const courseCheck = await client.query(
            'SELECT id, title, teacher_id FROM courses WHERE id = $1 FOR UPDATE',
            [courseId]
        );
        if (courseCheck.rows.length === 0) {
            return { status: 404, body: { error: 'Курс не знайдено' } };
        }
        const course = courseCheck.rows[0];

        const filesRes = await client.query(`
            SELECT file_url FROM assignments WHERE course_id = $1 AND file_url IS NOT NULL
            UNION
            SELECT s.file_url
            FROM submissions s
            JOIN assignments a ON a.id = s.assignment_id
            WHERE a.course_id = $1 AND s.file_url IS NOT NULL
        `, [courseId]);

        await client.query('DELETE FROM courses WHERE id = $1', [courseId]);
        await writeAuditLog(client, {
            actor,
            action: 'course.delete',
            targetType: 'course',
            targetId: courseId,
            details: { title: course.title, teacher_id: course.teacher_id }
        });

        return {
            status: 200,
            body: { message: 'Курс успішно видалено' },
            files: filesRes.rows.map((row) => row.file_url)
        };
    });

    if (outcome.files && outcome.files.length > 0) {
        await Promise.allSettled(outcome.files.map((fileUrl) => deleteStoredFile(fileUrl)));
    }
    return { status: outcome.status, body: outcome.body };
}

module.exports = { listUsers, listAuditLogs, updateUserRole, deleteUser, deleteCourse };
