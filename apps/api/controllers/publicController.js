'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { parseId } = require('../utils/access');
const publicService = require('../services/publicService');

const listCourses = asyncHandler(async (req, res) => {
    const rows = await publicService.listCourses();
    res.json(rows);
});

const getCourse = asyncHandler(async (req, res) => {
    const courseId = parseId(req.params.id);
    if (!courseId) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }

    const course = await publicService.getCourseById(courseId);
    if (!course) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }

    res.json(course);
});

const verifyCertificate = asyncHandler(async (req, res) => {
    const code = typeof req.params.code === 'string' ? req.params.code.trim() : '';
    if (!/^[A-Za-z0-9-]{6,40}$/.test(code)) {
        return res.status(404).json({ error: 'Сертифікат не знайдено' });
    }

    const row = await publicService.getCertificateByCode(code);
    if (!row) {
        return res.status(404).json({ error: 'Сертифікат не знайдено' });
    }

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
});

module.exports = { listCourses, getCourse, verifyCertificate };
