'use strict';

const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { parseId } = require('../utils/access');

/**
 * Публічні маршрути без авторизації:
 *  - каталог курсів;
 *  - перевірка сертифіката за унікальним кодом.
 */

router.get('/courses', async (req, res) => {
    try {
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
        res.json(result.rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при отриманні каталогу курсів' });
    }
});

router.get('/courses/:id', async (req, res) => {
    try {
        const courseId = parseId(req.params.id);
        if (!courseId) {
            return res.status(404).json({ error: 'Курс не знайдено' });
        }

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

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Курс не знайдено' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при отриманні курсу' });
    }
});

router.get('/certificates/:code', async (req, res) => {
    try {
        const code = typeof req.params.code === 'string' ? req.params.code.trim() : '';
        if (!/^[A-Za-z0-9-]{6,40}$/.test(code)) {
            return res.status(404).json({ error: 'Сертифікат не знайдено' });
        }

        const result = await db.query(
            `SELECT certificate_code, student_name, course_title, issued_at,
                    status, revoked_at
             FROM certificates
             WHERE UPPER(certificate_code) = UPPER($1)`,
            [code]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Сертифікат не знайдено' });
        }

        const row = result.rows[0];
        res.json({
            valid: row.status === 'active',
            certificate: {
                code: row.certificate_code,
                student_name: row.student_name,
                course_title: row.course_title,
                issued_at: row.issued_at,
                status: row.status,
                revoked_at: row.revoked_at
            }
        });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при перевірці сертифіката' });
    }
});

module.exports = router;
