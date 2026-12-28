'use strict';

const db = require('../config/db');

async function listCourses() {
    const result = await db.query(`
        SELECT
            c.id,
            c.title,
            c.description,
            c.created_at,
            u.name AS teacher_name,
            (SELECT COUNT(*)::int FROM assignments a WHERE a.course_id = c.id) AS assignments_count,
            (SELECT COUNT(*)::int FROM quizzes q WHERE q.course_id = c.id) AS quizzes_count,
            (SELECT COUNT(*)::int FROM enrollments e WHERE e.course_id = c.id) AS students_count
        FROM courses c
        JOIN users u ON u.id = c.teacher_id
        ORDER BY c.created_at DESC, c.id DESC
    `);
    return result.rows;
}

async function getCourseById(courseId) {
    const result = await db.query(`
        SELECT
            c.id,
            c.title,
            c.description,
            c.created_at,
            u.name AS teacher_name,
            (SELECT COUNT(*)::int FROM assignments a WHERE a.course_id = c.id) AS assignments_count,
            (SELECT COUNT(*)::int FROM quizzes q WHERE q.course_id = c.id) AS quizzes_count,
            (SELECT COUNT(*)::int FROM enrollments e WHERE e.course_id = c.id) AS students_count
        FROM courses c
        JOIN users u ON u.id = c.teacher_id
        WHERE c.id = $1
    `, [courseId]);
    return result.rows[0] || null;
}

async function getCertificateByCode(code) {
    const result = await db.query(
        `SELECT certificate_code, student_name, course_title, issued_at,
                status, revoked_at
         FROM certificates
         WHERE UPPER(certificate_code) = UPPER($1)`,
        [code]
    );
    return result.rows[0] || null;
}

module.exports = { listCourses, getCourseById, getCertificateByCode };
