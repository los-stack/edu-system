'use strict';

const bcrypt = require('bcrypt');
const db = require('../config/db');
const { APP_TIME_ZONE, getDateInTimeZone } = require('../utils/dates');
const { getStudentProgress } = require('../utils/progress');
const { validatePasswordStrength } = require('../utils/passwordPolicy');
const { sendEmailVerificationEmail } = require('../utils/emailFlows');
const { deleteStoredFile } = require('../config/cloudinary');

async function getProfile(userId) {
    const result = await db.query(
        'SELECT id, name, email, role, avatar_url, email_verified, created_at FROM users WHERE id = $1',
        [userId]
    );
    return result.rows[0] || null;
}

async function updateProfile(userId, payload) {
    const currentRes = await db.query(
        'SELECT id, name, email, email_verified FROM users WHERE id = $1',
        [userId]
    );
    if (currentRes.rows.length === 0) {
        return { status: 404, body: { error: 'Користувача не знайдено' } };
    }

    const current = currentRes.rows[0];
    const nextName = payload.name !== undefined ? payload.name : current.name;
    const nextEmail = payload.email !== undefined ? payload.email : current.email;
    const emailChanged = nextEmail !== current.email;

    if (emailChanged) {
        const duplicateRes = await db.query(
            'SELECT id FROM users WHERE email = $1 AND id <> $2',
            [nextEmail, userId]
        );
        if (duplicateRes.rows.length > 0) {
            return { status: 400, body: { error: 'Користувач з таким email вже існує' } };
        }
    }

    const nextEmailVerified = emailChanged ? false : current.email_verified;
    let updatedRes;
    try {
        updatedRes = await db.query(
            `UPDATE users
             SET name = $1, email = $2, email_verified = $3
             WHERE id = $4
             RETURNING id, name, email, role, avatar_url, email_verified, created_at`,
            [nextName, nextEmail, nextEmailVerified, userId]
        );
    } catch (error) {
        if (error.code === '23505') {
            return { status: 400, body: { error: 'Користувач з таким email вже існує' } };
        }
        throw error;
    }

    const updatedUser = updatedRes.rows[0];
    let emailVerification = null;
    if (emailChanged) {
        try {
            const flow = await sendEmailVerificationEmail(updatedUser);
            emailVerification = { sent: flow.sent };
            if (flow.devUrl) {
                emailVerification.dev_url = flow.devUrl;
                emailVerification.dev_token = flow.devToken;
            }
        } catch (verificationError) {
            console.error('Не вдалося надіслати лист підтвердження нового email:', verificationError.message);
            emailVerification = { sent: false };
        }
    }

    return {
        status: 200,
        body: {
            message: 'Профіль успішно оновлено!',
            user: updatedUser,
            ...(emailVerification ? { email_verification: emailVerification } : {})
        }
    };
}

async function getMyGrades(userId) {
    const result = await db.query(`
        SELECT
            c.title as course_title,
            a.title as item_title,
            g.score,
            g.feedback,
            g.created_at as created_at,
            'assignment' as type
        FROM grades g
        JOIN assignments a ON g.assignment_id = a.id
        JOIN courses c ON a.course_id = c.id
        WHERE g.student_id = $1

        UNION ALL

        SELECT
            c.title as course_title,
            q.title as item_title,
            qr.score,
            NULL as feedback,
            qr.completed_at as created_at,
            'quiz' as type
        FROM quiz_results qr
        JOIN quizzes q ON qr.quiz_id = q.id
        JOIN courses c ON q.course_id = c.id
        WHERE qr.student_id = $1

        ORDER BY created_at DESC NULLS LAST
    `, [userId]);
    return result.rows;
}

async function getMyDeadlines(userId) {
    const todayInAppZone = getDateInTimeZone(new Date(), APP_TIME_ZONE);
    const result = await db.query(`
        SELECT a.id, a.title, a.due_date, c.title AS course_title
        FROM assignments a
        JOIN enrollments e ON a.course_id = e.course_id
        JOIN courses c ON a.course_id = c.id
        WHERE e.student_id = $1
          AND a.due_date IS NOT NULL
          AND a.due_date >= $2::date
        ORDER BY a.due_date ASC, a.id ASC
    `, [userId, todayInAppZone]);
    return result.rows;
}

async function getMyEnrollments(userId) {
    const result = await db.query('SELECT course_id FROM enrollments WHERE student_id = $1', [userId]);
    return result.rows.map((row) => row.course_id);
}

async function getMySubmissions(userId, courseId) {
    const params = [userId];
    let courseFilter = '';
    if (courseId) {
        params.push(courseId);
        courseFilter = 'AND a.course_id = $2';
    }

    const result = await db.query(`
        SELECT
            s.assignment_id,
            s.student_id,
            s.file_url,
            s.submitted_at,
            g.score,
            g.feedback,
            a.course_id
        FROM submissions s
        JOIN assignments a ON a.id = s.assignment_id
        LEFT JOIN grades g ON g.assignment_id = s.assignment_id AND g.student_id = s.student_id
        WHERE s.student_id = $1 ${courseFilter}
        ORDER BY s.submitted_at DESC
    `, params);
    return result.rows;
}

async function uploadAvatar(userId, avatarUrl) {
    const currentRes = await db.query('SELECT avatar_url FROM users WHERE id = $1', [userId]);
    if (currentRes.rows.length === 0) {
        await deleteStoredFile(avatarUrl);
        return { status: 404, body: { error: 'Користувача не знайдено' } };
    }

    const previousAvatarUrl = currentRes.rows[0].avatar_url;
    try {
        await db.query('UPDATE users SET avatar_url = $1 WHERE id = $2', [avatarUrl, userId]);
    } catch {
        await deleteStoredFile(avatarUrl);
        return { status: 500, body: { error: 'Помилка бази даних при збереженні аватарки' } };
    }

    if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
        await deleteStoredFile(previousAvatarUrl);
    }

    return { status: 200, body: { avatar_url: avatarUrl, message: 'Аватарку успішно оновлено!' } };
}

async function deleteAvatar(userId) {
    const currentRes = await db.query('SELECT avatar_url FROM users WHERE id = $1', [userId]);
    if (currentRes.rows.length === 0) {
        return { status: 404, body: { error: 'Користувача не знайдено' } };
    }

    const previousAvatarUrl = currentRes.rows[0].avatar_url;
    await db.query('UPDATE users SET avatar_url = NULL WHERE id = $1', [userId]);

    if (previousAvatarUrl) {
        await deleteStoredFile(previousAvatarUrl);
    }

    return { status: 200, body: { message: 'Аватарку успішно видалено!', avatar_url: null } };
}

async function changePassword(userId, currentPassword, newPassword) {
    const passwordError = validatePasswordStrength(newPassword);
    if (passwordError) {
        return { status: 400, body: { error: passwordError } };
    }

    const userRes = await db.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    if (userRes.rows.length === 0) return { status: 404, body: { error: 'Користувача не знайдено' } };

    const user = userRes.rows[0];
    const validPassword = await bcrypt.compare(currentPassword, user.password_hash);
    if (!validPassword) {
        return { status: 400, body: { error: 'Неправильний поточний пароль' } };
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);
    await db.query(
        'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2',
        [hashedPassword, userId]
    );
    return { status: 200, body: { message: 'Пароль успішно змінено! Увійдіть знову з новим паролем.' } };
}

async function getMyCertificates(userId) {
    const result = await db.query(`
        SELECT id, certificate_code, course_id, course_title, student_name,
               issued_at, status, revoked_at
        FROM certificates
        WHERE student_id = $1
        ORDER BY issued_at DESC, id DESC
    `, [userId]);
    return result.rows;
}

async function getMyProgress(userId) {
    return getStudentProgress(db, userId);
}

async function listUsers() {
    const result = await db.query(`
        SELECT id, name, email, role, avatar_url, created_at
        FROM users
        ORDER BY created_at DESC
    `);
    return result.rows;
}

module.exports = {
    getProfile,
    updateProfile,
    getMyGrades,
    getMyDeadlines,
    getMyEnrollments,
    getMySubmissions,
    uploadAvatar,
    deleteAvatar,
    changePassword,
    getMyCertificates,
    getMyProgress,
    listUsers
};
