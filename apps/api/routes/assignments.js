const express = require('express');
const router = express.Router();
const db = require('../config/db');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { uploadCloud } = require('../config/cloudinary');
const {
    parseId,
    canManageCourse,
    isEnrolled,
    findAssignmentWithCourse
} = require('../utils/access');

const handleUpload = (req, res, next) => {
    uploadCloud.single('file')(req, res, (err) => {
        if (err) {
            console.error('Помилка завантаження Cloudinary:', err);
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({ error: 'Файл занадто великий. Максимальний розмір: 10 МБ.' });
            }
            return res.status(400).json({ error: err.message || 'Помилка при завантаженні файлу.' });
        }
        next();
    });
};

async function requireEnrolledStudentForAssignment(req, res, next) {
    try {
        if (req.user.role !== 'student') {
            return res.status(403).json({ error: 'Тільки студенти можуть здавати роботи.' });
        }

        const assignment = await findAssignmentWithCourse(req.params.id, db);
        if (!assignment) {
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }

        const enrolled = await isEnrolled(db, req.user.id, assignment.course_id);
        if (!enrolled) {
            return res.status(403).json({ error: 'Ви не зараховані на цей курс.' });
        }

        req.assignment = assignment;
        next();
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка перевірки доступу до завдання.' });
    }
}

router.post('/:id/submit', authMiddleware, requireEnrolledStudentForAssignment, handleUpload, async (req, res) => {
    try {
        const assignment = req.assignment;
        const studentId = req.user.id;

        if (!req.file) {
            return res.status(400).json({ error: 'Файл не вибрано або формат не підтримується.' });
        }

        const fileUrl = req.file.path;

        const result = await db.query(`
            INSERT INTO submissions (assignment_id, student_id, file_url)
            VALUES ($1, $2, $3)
            ON CONFLICT (assignment_id, student_id)
            DO UPDATE SET file_url = EXCLUDED.file_url, submitted_at = CURRENT_TIMESTAMP
            RETURNING *
        `, [assignment.id, studentId, fileUrl]);

        try {
            const userQuery = await db.query('SELECT name FROM users WHERE id = $1', [studentId]);
            const studentName = userQuery.rows[0]?.name || 'Студент';
            const message = `Студент ${studentName} здав роботу: "${assignment.title}"`;

            await db.query(
                'INSERT INTO notifications (user_id, message, type, link) VALUES ($1, $2, $3, $4)',
                [assignment.teacher_id, message, 'submission', `/course/${assignment.course_id}`]
            );
        } catch (notifErr) {
            console.error('Помилка надсилання сповіщення про здачу роботи:', notifErr);
        }

        res.json({ message: 'Роботу успішно завантажено!', submission: result.rows[0] });
    } catch (err) {
        console.error('Помилка бази даних у /submit:', err);
        res.status(500).json({ error: 'Помилка при збереженні роботи в базу.' });
    }
});

router.post('/:id/grade', authMiddleware, roleMiddleware, async (req, res) => {
    try {
        const assignment = await findAssignmentWithCourse(req.params.id, db);
        if (!assignment) {
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }

        if (!canManageCourse(req.user, assignment)) {
            return res.status(403).json({
                error: 'Доступ заборонено. Оцінювати роботи може лише викладач цього курсу або адміністратор.'
            });
        }

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const studentId = parseId(body.student_id);
        if (!studentId) {
            return res.status(400).json({ error: 'Некоректний ідентифікатор студента.' });
        }

        let score = body.score;
        if (typeof score === 'string' && score.trim() !== '') {
            score = Number(score);
        }
        if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 100) {
            return res.status(400).json({ error: 'Оцінка має бути цілим числом від 0 до 100.' });
        }

        const feedback = body.feedback === undefined || body.feedback === null ? null : body.feedback;
        if (feedback !== null && typeof feedback !== 'string') {
            return res.status(400).json({ error: 'Некоректний відгук.' });
        }

        const studentRes = await db.query('SELECT id, role FROM users WHERE id = $1', [studentId]);
        if (studentRes.rows.length === 0) {
            return res.status(404).json({ error: 'Студента не знайдено.' });
        }
        if (studentRes.rows[0].role !== 'student') {
            return res.status(400).json({ error: 'Оцінювати можна лише студентів.' });
        }

        const enrolled = await isEnrolled(db, studentId, assignment.course_id);
        if (!enrolled) {
            return res.status(400).json({ error: 'Студент не зарахований на цей курс.' });
        }

        const newGrade = await db.withTransaction(async (client) => {
            const gradeRes = await client.query(
                'INSERT INTO grades (assignment_id, student_id, score, feedback) VALUES ($1, $2, $3, $4) RETURNING *',
                [assignment.id, studentId, score, feedback]
            );

            const message = `Ви отримали оцінку ${score}/100 за завдання "${assignment.title}"`;
            await client.query(
                'INSERT INTO notifications (user_id, message, type, link) VALUES ($1, $2, $3, $4)',
                [studentId, message, 'grade', `/course/${assignment.course_id}`]
            );

            return gradeRes.rows[0];
        });

        res.status(201).json({
            message: 'Оцінку успішно виставлено!',
            grade: newGrade
        });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Цей студент вже отримав оцінку за це завдання.' });
        }
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при виставленні оцінки.' });
    }
});

router.post('/:id/comments', authMiddleware, async (req, res) => {
    try {
        const assignment = await findAssignmentWithCourse(req.params.id, db);
        if (!assignment) {
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }

        const canManage = canManageCourse(req.user, assignment);
        if (!canManage) {
            if (req.user.role !== 'student') {
                return res.status(403).json({ error: 'Доступ заборонено.' });
            }
            const enrolled = await isEnrolled(db, req.user.id, assignment.course_id);
            if (!enrolled) {
                return res.status(403).json({ error: 'Ви не зараховані на цей курс.' });
            }
        }

        const rawText = req.body ? req.body.text : undefined;
        if (typeof rawText !== 'string' || !rawText.trim()) {
            return res.status(400).json({ error: 'Текст коментаря не може бути порожнім' });
        }
        const text = rawText.trim();

        const created = await db.withTransaction(async (client) => {
            const authorRes = await client.query('SELECT name, role FROM users WHERE id = $1', [req.user.id]);
            const author = authorRes.rows[0];
            if (!author) {
                const error = new Error('Користувача не знайдено');
                error.status = 401;
                throw error;
            }

            const commentRes = await client.query(
                'INSERT INTO comments (assignment_id, user_id, text) VALUES ($1, $2, $3) RETURNING *',
                [assignment.id, req.user.id, text]
            );

            if (req.user.id !== assignment.teacher_id) {
                const message = `Новий коментар від ${author.name} до завдання "${assignment.title}"`;
                await client.query(
                    'INSERT INTO notifications (user_id, message, type, link) VALUES ($1, $2, $3, $4)',
                    [assignment.teacher_id, message, 'comment', `/course/${assignment.course_id}`]
                );
            }

            return { comment: commentRes.rows[0], author };
        });

        const commentData = {
            ...created.comment,
            user_name: created.author.name,
            user_role: created.author.role
        };

        res.status(201).json({ message: 'Коментар додано', comment: commentData });
    } catch (error) {
        if (error.status === 401) {
            return res.status(401).json({ error: 'Користувача не знайдено. Увійдіть знову.' });
        }
        console.error(error);
        res.status(500).json({ error: 'Помилка при додаванні коментаря' });
    }
});

module.exports = router;
