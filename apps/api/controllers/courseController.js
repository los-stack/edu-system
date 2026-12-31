'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const db = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const { deleteStoredFile } = require('../config/cloudinary');
const { parseId, findCourse, isEnrolled } = require('../utils/access');
const { getStudentProgress } = require('../utils/progress');
const { APP_TIME_ZONE, getDateInTimeZone } = require('../utils/dates');
const { createNotification, notifyMany, sendNotificationEmail } = require('../utils/notify');
const { RICH_TEXT_MAX_LENGTH, sanitizeRichText } = require('../utils/sanitize');

const TITLE_MAX_LENGTH = 255;

const CERTIFICATE_FONT_REGULAR = path.join(__dirname, '..', 'assets', 'fonts', 'Roboto-Regular.ttf');
const CERTIFICATE_FONT_BOLD = path.join(__dirname, '..', 'assets', 'fonts', 'Roboto-Bold.ttf');

function generateCertificateCode(year) {
    const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `EP-${year}-${randomPart}`;
}

async function createCertificateRecord({ executor, courseId, studentId, year, reissuedFromId = null }) {
    const userRes = await executor.query('SELECT name FROM users WHERE id = $1', [studentId]);
    if (userRes.rows.length === 0) return null;
    const courseRes = await executor.query('SELECT title FROM courses WHERE id = $1', [courseId]);
    if (courseRes.rows.length === 0) return null;

    const studentName = userRes.rows[0].name;
    const courseTitle = courseRes.rows[0].title;

    for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateCertificateCode(year);
        try {
            const inserted = await executor.query(
                `INSERT INTO certificates
                    (certificate_code, course_id, student_id, student_name, course_title, reissued_from_id)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING *`,
                [code, courseId, studentId, studentName, courseTitle, reissuedFromId]
            );
            return inserted.rows[0];
        } catch (error) {
            if (error.code !== '23505') throw error;
            if (error.constraint === 'certificates_active_course_student_idx') return null;
        }
    }
    return null;
}

const listCourses = asyncHandler(async (req, res) => {
    const result = await db.query(`
        SELECT c.id, c.title, c.description, c.teacher_id, u.name AS teacher_name
        FROM courses c
        JOIN users u ON c.teacher_id = u.id
        ORDER BY c.created_at DESC
    `);
    res.json(result.rows);
});

const getCourse = asyncHandler(async (req, res) => {
    const courseId = parseId(req.params.id);
    if (!courseId) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }

    const course = await db.query('SELECT * FROM courses WHERE id = $1', [courseId]);
    if (course.rows.length === 0) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }

    res.json(course.rows[0]);
});

const createCourse = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { title, description } = body;

    if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'Назва курсу є обовʼязковою' });
    }
    if (title.trim().length > TITLE_MAX_LENGTH) {
        return res.status(400).json({ error: 'Назва курсу занадто довга' });
    }
    if (description !== undefined && description !== null && typeof description !== 'string') {
        return res.status(400).json({ error: 'Некоректний опис курсу' });
    }
    if (typeof description === 'string' && description.length > RICH_TEXT_MAX_LENGTH) {
        return res.status(400).json({ error: 'Опис курсу занадто довгий' });
    }

    const newCourse = await db.query(
        'INSERT INTO courses (title, description, teacher_id) VALUES ($1, $2, $3) RETURNING *',
        [title.trim(), sanitizeRichText(description ?? ''), req.user.id]
    );

    res.status(201).json({
        message: 'Курс успішно створено!',
        course: newCourse.rows[0]
    });
});

const updateCourse = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasTitle = Object.prototype.hasOwnProperty.call(body, 'title');
    const hasDescription = Object.prototype.hasOwnProperty.call(body, 'description');

    if (!hasTitle && !hasDescription) {
        return res.status(400).json({ error: 'Вкажіть назву або опис курсу' });
    }

    const currentRes = await db.query('SELECT title, description FROM courses WHERE id = $1', [courseId]);
    if (currentRes.rows.length === 0) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }
    const current = currentRes.rows[0];

    let nextTitle = current.title;
    if (hasTitle) {
        if (typeof body.title !== 'string' || !body.title.trim()) {
            return res.status(400).json({ error: 'Назва курсу є обовʼязковою' });
        }
        if (body.title.trim().length > TITLE_MAX_LENGTH) {
            return res.status(400).json({ error: 'Назва курсу занадто довга' });
        }
        nextTitle = body.title.trim();
    }

    let nextDescription = current.description ?? '';
    if (hasDescription) {
        if (body.description !== null && typeof body.description !== 'string') {
            return res.status(400).json({ error: 'Некоректний опис курсу' });
        }
        if (typeof body.description === 'string' && body.description.length > RICH_TEXT_MAX_LENGTH) {
            return res.status(400).json({ error: 'Опис курсу занадто довгий' });
        }
        nextDescription = body.description === null || body.description === undefined
            ? ''
            : sanitizeRichText(body.description);
    }

    const updated = await db.query(
        'UPDATE courses SET title = $1, description = $2 WHERE id = $3 RETURNING *',
        [nextTitle, nextDescription, courseId]
    );

    res.json({
        message: 'Курс успішно оновлено!',
        course: updated.rows[0]
    });
});

const deleteCourse = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const filesRes = await db.query(`
        SELECT file_url FROM assignments WHERE course_id = $1 AND file_url IS NOT NULL
        UNION
        SELECT s.file_url
        FROM submissions s
        JOIN assignments a ON a.id = s.assignment_id
        WHERE a.course_id = $1
    `, [courseId]);

    const deleted = await db.query('DELETE FROM courses WHERE id = $1 RETURNING id', [courseId]);
    if (deleted.rows.length === 0) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }

    await Promise.allSettled(filesRes.rows.map((row) => deleteStoredFile(row.file_url)));
    res.json({ message: 'Курс успішно видалено', deleted_id: courseId });
});

const enroll = asyncHandler(async (req, res) => {
    const courseId = parseId(req.params.id);
    const studentId = req.user.id;

    if (req.user.role !== 'student') {
        return res.status(403).json({ error: 'Тільки студенти можуть записуватися на курси.' });
    }

    if (!courseId) {
        return res.status(404).json({ error: 'Курс не знайдено.' });
    }

    const courseCheck = await db.query('SELECT id FROM courses WHERE id = $1', [courseId]);
    if (courseCheck.rows.length === 0) {
        return res.status(404).json({ error: 'Курс не знайдено.' });
    }

    try {
        await db.query(
            'INSERT INTO enrollments (student_id, course_id) VALUES ($1, $2)',
            [studentId, courseId]
        );
    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Ви вже записані на цей курс.' });
        }
        throw error;
    }

    res.status(201).json({ message: 'Ви успішно записалися на курс!' });
});

const createAssignment = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { title, description, due_date } = body;
    const fileUrl = req.file ? req.file.path : null;

    const failValidation = async (message) => {
        if (fileUrl) await deleteStoredFile(fileUrl);
        return res.status(400).json({ error: message });
    };

    if (typeof title !== 'string' || !title.trim()) {
        return failValidation('Назва завдання є обовʼязковою');
    }
    if (title.trim().length > TITLE_MAX_LENGTH) {
        return failValidation('Назва завдання занадто довга');
    }
    if (description !== undefined && description !== null && typeof description !== 'string') {
        return failValidation('Некоректний опис завдання');
    }
    if (typeof description === 'string' && description.length > RICH_TEXT_MAX_LENGTH) {
        return failValidation('Опис завдання занадто довгий');
    }

    let dueDate = null;
    if (due_date !== undefined && due_date !== null && due_date !== '') {
        if (typeof due_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due_date)) {
            return failValidation('Некоректний формат дедлайну (очікується YYYY-MM-DD)');
        }
        const [year, month, day] = due_date.split('-').map(Number);
        const parsedDate = new Date(Date.UTC(year, month - 1, day));
        if (
            parsedDate.getUTCFullYear() !== year
            || parsedDate.getUTCMonth() !== month - 1
            || parsedDate.getUTCDate() !== day
        ) {
            return failValidation('Некоректна дата дедлайну');
        }
        dueDate = due_date;
    }

    let newAssignment;
    try {
        newAssignment = await db.query(
            'INSERT INTO assignments (course_id, title, description, due_date, file_url) VALUES ($1, $2, $3, $4, $5) RETURNING *',
            [courseId, title.trim(), sanitizeRichText(description ?? ''), dueDate, fileUrl]
        );
    } catch (error) {
        if (fileUrl) await deleteStoredFile(fileUrl);
        throw error;
    }

    try {
        const enrollments = await db.query('SELECT student_id FROM enrollments WHERE course_id = $1', [courseId]);
        if (enrollments.rows.length > 0) {
            const message = `Нове завдання: "${title.trim()}" у курсі "${req.course.title}"`;
            const link = `/course/${courseId}`;

            await notifyMany(enrollments.rows.map((row) => row.student_id), {
                message,
                type: 'new_assignment',
                link,
                emailSubject: `Нове завдання в курсі "${req.course.title}"`
            });
        }
    } catch (notifErr) {
        console.error('Помилка надсилання сповіщень про нове завдання:', notifErr.message);
    }

    res.status(201).json({
        message: 'Завдання успішно створено!',
        assignment: newAssignment.rows[0]
    });
});

const listAssignments = asyncHandler(async (req, res) => {
    const courseId = parseId(req.params.id);
    if (!courseId) {
        return res.status(404).json({ error: 'Курс не знайдено.' });
    }

    const course = await findCourse(courseId, db);
    if (!course) {
        return res.status(404).json({ error: 'Курс не знайдено.' });
    }

    const assignments = await db.query(
        'SELECT * FROM assignments WHERE course_id = $1 ORDER BY due_date ASC',
        [courseId]
    );

    res.json(assignments.rows);
});

const listStudents = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const students = await db.query(`
        SELECT u.id, u.name, u.email
        FROM users u
        JOIN enrollments e ON u.id = e.student_id
        WHERE e.course_id = $1
    `, [courseId]);

    res.json(students.rows);
});

const unenrollStudent = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const studentId = parseId(req.params.studentId);
    if (!studentId) {
        return res.status(404).json({ error: 'Студента не знайдено.' });
    }

    const studentRes = await db.query('SELECT id, role FROM users WHERE id = $1', [studentId]);
    if (studentRes.rows.length === 0 || studentRes.rows[0].role !== 'student') {
        return res.status(404).json({ error: 'Студента не знайдено.' });
    }

    const enrolled = await isEnrolled(db, studentId, courseId);
    if (!enrolled) {
        return res.status(404).json({ error: 'Студента не зараховано на цей курс.' });
    }

    const outcome = await db.withTransaction(async (client) => {
        const filesRes = await client.query(`
            SELECT s.file_url
            FROM submissions s
            JOIN assignments a ON a.id = s.assignment_id
            WHERE a.course_id = $1 AND s.student_id = $2
        `, [courseId, studentId]);

        const revokedRes = await client.query(
            `UPDATE certificates
             SET status = 'revoked', revoked_at = NOW(), revoked_by = $3
             WHERE course_id = $1 AND student_id = $2 AND status = 'active'
             RETURNING certificate_code`,
            [courseId, studentId, req.user.id]
        );

        await client.query(
            `DELETE FROM submissions
             WHERE student_id = $1
               AND assignment_id IN (SELECT id FROM assignments WHERE course_id = $2)`,
            [studentId, courseId]
        );
        await client.query(
            `DELETE FROM grades
             WHERE student_id = $1
               AND assignment_id IN (SELECT id FROM assignments WHERE course_id = $2)`,
            [studentId, courseId]
        );
        await client.query(
            `DELETE FROM comments
             WHERE user_id = $1
               AND assignment_id IN (SELECT id FROM assignments WHERE course_id = $2)`,
            [studentId, courseId]
        );
        await client.query(
            `DELETE FROM quiz_results
             WHERE student_id = $1
               AND quiz_id IN (SELECT id FROM quizzes WHERE course_id = $2)`,
            [studentId, courseId]
        );
        await client.query(
            'DELETE FROM enrollments WHERE student_id = $1 AND course_id = $2',
            [studentId, courseId]
        );

        const message = `Вас відраховано з курсу "${req.course.title}".`;
        await createNotification(client, studentId, {
            message,
            type: 'enrollment',
            link: `/course/${courseId}`
        });

        return {
            files: filesRes.rows.map((row) => row.file_url),
            revoked: revokedRes.rows.map((row) => row.certificate_code),
            message
        };
    });

    await Promise.allSettled(outcome.files.map((fileUrl) => deleteStoredFile(fileUrl)));
    try {
        await sendNotificationEmail(studentId, {
            subject: `Відрахування з курсу "${req.course.title}"`,
            message: outcome.message,
            link: `/course/${courseId}`
        });
    } catch (mailError) {
        console.error('Не вдалося надіслати лист про відрахування:', mailError.message);
    }

    res.json({
        message: 'Студента відраховано з курсу.',
        revoked_certificates: outcome.revoked
    });
});

const listSubmissions = asyncHandler(async (req, res) => {
    const courseId = req.course.id;

    const result = await db.query(`
        SELECT
            s.assignment_id,
            s.student_id,
            s.file_url,
            s.submitted_at,
            a.title AS assignment_title,
            u.name AS student_name,
            g.score,
            g.feedback
        FROM submissions s
        JOIN assignments a ON s.assignment_id = a.id
        JOIN users u ON s.student_id = u.id
        LEFT JOIN grades g ON g.assignment_id = s.assignment_id AND g.student_id = s.student_id
        WHERE a.course_id = $1
        ORDER BY s.submitted_at DESC, s.id DESC
    `, [courseId]);

    res.json(result.rows);
});

const listComments = asyncHandler(async (req, res) => {
    const courseId = req.course.id;

    const result = await db.query(`
        SELECT c.id, c.assignment_id, c.user_id, c.text, c.created_at, u.name AS user_name, u.role AS user_role
        FROM comments c
        JOIN assignments a ON c.assignment_id = a.id
        JOIN users u ON c.user_id = u.id
        WHERE a.course_id = $1
        ORDER BY c.created_at ASC
    `, [courseId]);

    res.json(result.rows);
});

const getAnalytics = asyncHandler(async (req, res) => {
    const courseId = req.course.id;

    const enrolledRes = await db.query('SELECT COUNT(*) FROM enrollments WHERE course_id = $1', [courseId]);
    const enrolledStudents = parseInt(enrolledRes.rows[0].count, 10);

    const pendingRes = await db.query(`
        SELECT COUNT(*)
        FROM submissions s
        JOIN assignments a ON s.assignment_id = a.id
        LEFT JOIN grades g ON g.assignment_id = s.assignment_id AND g.student_id = s.student_id
        WHERE a.course_id = $1 AND g.score IS NULL
    `, [courseId]);
    const pendingReviews = parseInt(pendingRes.rows[0].count, 10);
    const progressRes = await db.query(`
        WITH course_totals AS (
            SELECT
                (SELECT COUNT(*) FROM assignments WHERE course_id = $1) AS assignments_count,
                (SELECT COUNT(*) FROM quizzes WHERE course_id = $1) AS quizzes_count
        ),
        completed_totals AS (
            SELECT
                (SELECT COUNT(*)
                 FROM submissions s
                 JOIN assignments a ON s.assignment_id = a.id
                 JOIN grades g ON g.assignment_id = s.assignment_id AND g.student_id = s.student_id
                 WHERE a.course_id = $1) AS completed_assignments,

                (SELECT COUNT(DISTINCT (qr.quiz_id, qr.student_id))
                 FROM quiz_results qr
                 JOIN quizzes q ON qr.quiz_id = q.id
                 WHERE q.course_id = $1) AS completed_quizzes
        )
        SELECT
            ct.assignments_count,
            ct.quizzes_count,
            cpt.completed_assignments,
            cpt.completed_quizzes
        FROM course_totals ct CROSS JOIN completed_totals cpt
    `, [courseId]);

    let cohortProgress = 0;
    if (enrolledStudents > 0) {
        const data = progressRes.rows[0];
        const totalPossibleTasks = enrolledStudents * (parseInt(data.assignments_count, 10) + parseInt(data.quizzes_count, 10));
        const totalCompletedTasks = parseInt(data.completed_assignments, 10) + parseInt(data.completed_quizzes, 10);

        if (totalPossibleTasks > 0) {
            cohortProgress = Math.round((totalCompletedTasks / totalPossibleTasks) * 100);
        }
    }

    res.json({
        enrolledStudents,
        pendingReviews,
        cohortProgress
    });
});

const getCertificate = async (req, res) => {
  try {
    if (req.user.role !== 'student') {
        return res.status(403).json({ error: 'Сертифікати доступні лише студентам.' });
    }

    const courseId = parseId(req.params.id);
    if (!courseId) {
        return res.status(404).json({ error: 'Курс не знайдено.' });
    }

    const course = await findCourse(courseId, db);
    if (!course) {
        return res.status(404).json({ error: 'Курс не знайдено.' });
    }

    const studentId = req.user.id;
    const enrolled = await isEnrolled(db, studentId, courseId);
    if (!enrolled) {
        return res.status(403).json({ error: 'Сертифікат доступний лише зарахованим студентам курсу.' });
    }

    const progress = await getStudentProgress(db, studentId, courseId);
    if (!progress || !progress.is_complete) {
        return res.status(403).json({ error: 'Сертифікат недоступний. Виконайте всі завдання та отримайте за них оцінки.' });
    }

    const year = getDateInTimeZone(new Date(), APP_TIME_ZONE).slice(0, 4);
    let certificate = null;
    const activeRes = await db.query(
        "SELECT * FROM certificates WHERE course_id = $1 AND student_id = $2 AND status = 'active'",
        [courseId, studentId]
    );
    if (activeRes.rows.length > 0) {
        certificate = activeRes.rows[0];
    } else {
        const existingRes = await db.query(
            'SELECT id FROM certificates WHERE course_id = $1 AND student_id = $2 LIMIT 1',
            [courseId, studentId]
        );
        if (existingRes.rows.length > 0) {
            return res.status(403).json({ error: 'Сертифікат за цим курсом було анульовано. Зверніться до викладача або адміністратора для перевипуску.' });
        }

        certificate = await createCertificateRecord({ executor: db, courseId, studentId, year });
        if (!certificate) {
            const concurrentRes = await db.query(
                "SELECT * FROM certificates WHERE course_id = $1 AND student_id = $2 AND status = 'active'",
                [courseId, studentId]
            );
            if (concurrentRes.rows.length > 0) {
                certificate = concurrentRes.rows[0];
            } else {
                return res.status(500).json({ error: 'Не вдалося зареєструвати сертифікат' });
            }
        }
    }

    const courseTitle = certificate.course_title;
    const studentName = certificate.student_name;
    const issueDate = getDateInTimeZone(new Date(certificate.issued_at), APP_TIME_ZONE);

    const [fontRegular, fontBold] = await Promise.all([
        fs.promises.readFile(CERTIFICATE_FONT_REGULAR),
        fs.promises.readFile(CERTIFICATE_FONT_BOLD)
    ]);

    const pdfBuffer = await new Promise((resolve, reject) => {
        const doc = new PDFDocument({ layout: 'landscape', size: 'A4', margin: 0 });
        const chunks = [];

        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        doc.registerFont('Roboto-Regular', fontRegular);
        doc.registerFont('Roboto-Bold', fontBold);

        doc.rect(20, 20, doc.page.width - 40, doc.page.height - 40).lineWidth(4).stroke('#2563eb');
        doc.rect(26, 26, doc.page.width - 52, doc.page.height - 52).lineWidth(1).stroke('#94a3b8');

        doc.font('Roboto-Bold').fontSize(20).fillColor('#2563eb').text('EPlatform', 50, 50, { align: 'left' });

        const centerXOptions = { align: 'center', width: doc.page.width };

        doc.font('Roboto-Bold').fontSize(45).fillColor('#0f172a').text('СЕРТИФІКАТ', 0, 130, centerXOptions);
        doc.font('Roboto-Regular').fontSize(16).fillColor('#64748b').text('ПРО УСПІШНЕ ПРОХОДЖЕННЯ КУРСУ', 0, 185, { ...centerXOptions, characterSpacing: 2 });

        doc.font('Roboto-Regular').fontSize(18).fillColor('#334155').text('Цим підтверджується, що', 0, 250, centerXOptions);

        doc.font('Roboto-Bold').fontSize(40).fillColor('#2563eb').text(studentName, 0, 285, centerXOptions);

        doc.font('Roboto-Regular').fontSize(18).fillColor('#334155').text('успішно завершив(ла) навчання за програмою курсу', 0, 350, centerXOptions);

        doc.font('Roboto-Bold').fontSize(26).fillColor('#0f172a').text(`«${courseTitle}»`, 0, 385, centerXOptions);

        const bottomY = 490;
        const footerLineLength = 200;
        const leftFooterX = 80;
        const rightFooterX = doc.page.width - 80 - footerLineLength;

        doc.font('Roboto-Regular').fontSize(14).fillColor('#64748b');

        const [issueYear, issueMonth, issueDay] = issueDate.split('-');
        const currentDate = `${issueDay}.${issueMonth}.${issueYear}`;
        const certId = `ID: ${certificate.certificate_code}`;

        doc.text('Дата видачі:', leftFooterX, bottomY);
        doc.font('Roboto-Bold').text(currentDate, leftFooterX + 85, bottomY);
        doc.moveTo(leftFooterX, bottomY + 20).lineTo(leftFooterX + footerLineLength, bottomY + 20).lineWidth(1).stroke('#cbd5e1');

        doc.font('Roboto-Regular').text(certId, leftFooterX, bottomY + 30);

        doc.moveTo(rightFooterX, bottomY + 20).lineTo(rightFooterX + footerLineLength, bottomY + 20).lineWidth(1).stroke('#cbd5e1');
        doc.text('Підпис викладача', rightFooterX, bottomY + 25, { align: 'center', width: footerLineLength });

        doc.end();
    });

    const encodedTitle = encodeURIComponent(courseTitle);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="Certificate_${courseId}.pdf"; filename*=UTF-8''Certificate_${encodedTitle}.pdf`
    );
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).end(pdfBuffer);
  } catch (error) {
    console.error('Помилка при генерації сертифіката:', error.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Помилка при генерації сертифіката' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
};

const listCertificates = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const result = await db.query(`
        SELECT c.id, c.certificate_code, c.course_id, c.student_id, c.student_name,
               c.course_title, c.issued_at, c.status, c.revoked_at, c.revoked_by,
               c.reissued_from_id, u.email AS student_email
        FROM certificates c
        JOIN users u ON u.id = c.student_id
        WHERE c.course_id = $1
        ORDER BY c.issued_at DESC, c.id DESC
    `, [courseId]);
    res.json(result.rows);
});

const revokeCertificate = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const certificateId = parseId(req.params.certificateId);
    if (!certificateId) {
        return res.status(404).json({ error: 'Сертифікат не знайдено.' });
    }

    const outcome = await db.withTransaction(async (client) => {
        const certRes = await client.query(
            'SELECT * FROM certificates WHERE id = $1 AND course_id = $2 FOR UPDATE',
            [certificateId, courseId]
        );
        if (certRes.rows.length === 0) {
            return { status: 404, body: { error: 'Сертифікат не знайдено.' } };
        }
        const certificate = certRes.rows[0];
        if (certificate.status === 'revoked') {
            return { status: 400, body: { error: 'Сертифікат уже анульовано.' } };
        }

        const updatedRes = await client.query(
            `UPDATE certificates
             SET status = 'revoked', revoked_at = NOW(), revoked_by = $2
             WHERE id = $1
             RETURNING *`,
            [certificateId, req.user.id]
        );
        const message = `Сертифікат за курсом "${certificate.course_title}" (код ${certificate.certificate_code}) анульовано.`;
        await createNotification(client, certificate.student_id, {
            message,
            type: 'certificate',
            link: `/certificates?code=${certificate.certificate_code}`
        });

        return {
            status: 200,
            body: { message: 'Сертифікат анульовано.', certificate: updatedRes.rows[0] },
            studentId: certificate.student_id,
            notificationMessage: message
        };
    });

    if (outcome.status === 200) {
        try {
            await sendNotificationEmail(outcome.studentId, {
                subject: `Сертифікат анульовано — ${outcome.body.certificate.course_title}`,
                message: outcome.notificationMessage,
                link: `/certificates?code=${outcome.body.certificate.certificate_code}`
            });
        } catch (mailError) {
            console.error('Не вдалося надіслати лист про анулювання сертифіката:', mailError.message);
        }
    }

    res.status(outcome.status).json(outcome.body);
});

const reissueCertificate = asyncHandler(async (req, res) => {
    const courseId = req.course.id;
    const certificateId = parseId(req.params.certificateId);
    if (!certificateId) {
        return res.status(404).json({ error: 'Сертифікат не знайдено.' });
    }

    const existingRes = await db.query(
        'SELECT * FROM certificates WHERE id = $1 AND course_id = $2',
        [certificateId, courseId]
    );
    if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: 'Сертифікат не знайдено.' });
    }

    const existing = existingRes.rows[0];
    const studentId = existing.student_id;

    const enrolled = await isEnrolled(db, studentId, courseId);
    if (!enrolled) {
        return res.status(400).json({ error: 'Студент більше не зарахований на курс.' });
    }
    const progress = await getStudentProgress(db, studentId, courseId);
    if (!progress || !progress.is_complete) {
        return res.status(400).json({ error: 'Студент ще не завершив курс, тому перевипуск неможливий.' });
    }

    const year = getDateInTimeZone(new Date(), APP_TIME_ZONE).slice(0, 4);
    const outcome = await db.withTransaction(async (client) => {
        const lockedRes = await client.query(
            'SELECT * FROM certificates WHERE id = $1 AND course_id = $2 FOR UPDATE',
            [certificateId, courseId]
        );
        if (lockedRes.rows.length === 0) {
            return { status: 404, body: { error: 'Сертифікат не знайдено.' } };
        }
        if (lockedRes.rows[0].status === 'active') {
            await client.query(
                `UPDATE certificates
                 SET status = 'revoked', revoked_at = NOW(), revoked_by = $2
                 WHERE id = $1`,
                [certificateId, req.user.id]
            );
        }

        const created = await createCertificateRecord({
            executor: client,
            courseId,
            studentId,
            year,
            reissuedFromId: certificateId
        });
        if (!created) {
            const error = new Error('Не вдалося створити сертифікат');
            error.code = 'CERT_CREATE_FAILED';
            throw error;
        }

        const message = `Вам перевипущено сертифікат за курсом "${created.course_title}" (код ${created.certificate_code}).`;
        await createNotification(client, studentId, {
            message,
            type: 'certificate',
            link: `/certificates?code=${created.certificate_code}`
        });

        return {
            status: 201,
            body: { message: 'Сертифікат успішно перевипущено.', certificate: created },
            notificationMessage: message
        };
    });

    if (outcome.status === 201) {
        try {
            await sendNotificationEmail(existing.student_id, {
                subject: `Сертифікат перевипущено — ${outcome.body.certificate.course_title}`,
                message: outcome.notificationMessage,
                link: `/certificates?code=${outcome.body.certificate.certificate_code}`
            });
        } catch (mailError) {
            console.error('Не вдалося надіслати лист про перевипуск сертифіката:', mailError.message);
        }
    }

    res.status(outcome.status).json(outcome.body);
});

module.exports = {
    listCourses,
    getCourse,
    createCourse,
    updateCourse,
    deleteCourse,
    enroll,
    createAssignment,
    listAssignments,
    listStudents,
    unenrollStudent,
    listSubmissions,
    listComments,
    getAnalytics,
    getCertificate,
    listCertificates,
    revokeCertificate,
    reissueCertificate
};
