'use strict';

/**
 * Спільні перевірки доступу для API.
 * Матриця ролей/власності: docs/ACCESS_MATRIX.md.
 * admin може керувати контентом будь-якого курсу; teacher — лише власного.
 */

function parseId(value) {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0 ? value : null;
    }
    if (typeof value === 'string' && /^\d+$/.test(value)) {
        const parsed = Number(value);
        return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
    }
    return null;
}

function isAdmin(user) {
    return Boolean(user) && user.role === 'admin';
}

function isTeacherOrAdmin(user) {
    return Boolean(user) && (user.role === 'teacher' || user.role === 'admin');
}

function canManageCourse(user, course) {
    if (!user || !course) return false;
    if (isAdmin(user)) return true;
    return user.role === 'teacher' && course.teacher_id === user.id;
}

async function findCourse(courseId, executor) {
    const id = parseId(courseId);
    if (!id) return null;
    const result = await executor.query(
        'SELECT id, title, teacher_id FROM courses WHERE id = $1',
        [id]
    );
    return result.rows[0] || null;
}

async function isEnrolled(executor, studentId, courseId) {
    const result = await executor.query(
        'SELECT 1 FROM enrollments WHERE student_id = $1 AND course_id = $2',
        [studentId, courseId]
    );
    return result.rows.length > 0;
}

async function findAssignmentWithCourse(assignmentId, executor) {
    const id = parseId(assignmentId);
    if (!id) return null;
    const result = await executor.query(
        `SELECT a.id, a.title, a.course_id, c.teacher_id, c.title AS course_title
         FROM assignments a
         JOIN courses c ON c.id = a.course_id
         WHERE a.id = $1`,
        [id]
    );
    return result.rows[0] || null;
}

async function findQuizWithCourse(quizId, executor) {
    const id = parseId(quizId);
    if (!id) return null;
    const result = await executor.query(
        `SELECT q.id, q.title, q.description, q.course_id, c.teacher_id, c.title AS course_title
         FROM quizzes q
         JOIN courses c ON c.id = q.course_id
         WHERE q.id = $1`,
        [id]
    );
    return result.rows[0] || null;
}

module.exports = {
    parseId,
    isAdmin,
    isTeacherOrAdmin,
    canManageCourse,
    findCourse,
    isEnrolled,
    findAssignmentWithCourse,
    findQuizWithCourse
};
