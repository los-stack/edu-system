const express = require('express');
const router = express.Router();
const db = require('../config/db');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { uploadCloud, deleteStoredFile } = require('../config/cloudinary');
const {
    parseId,
    canManageCourse,
    isEnrolled,
    findAssignmentWithCourse
} = require('../utils/access');
const {
    createNotification,
    notifyUser,
    notifyMany,
    sendNotificationEmail
} = require('../utils/notify');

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

function parseGradeBody(body) {
    const payload = body && typeof body === 'object' ? body : {};
    const studentId = parseId(payload.student_id);
    if (!studentId) {
        return { error: 'Некоректний ідентифікатор студента.' };
    }

    let score = payload.score;
    if (typeof score === 'string' && score.trim() !== '') {
        score = Number(score);
    }
    if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 100) {
        return { error: 'Оцінка має бути цілим числом від 0 до 100.' };
    }

    const feedback = payload.feedback === undefined || payload.feedback === null ? null : payload.feedback;
    if (feedback !== null && typeof feedback !== 'string') {
        return { error: 'Некоректний відгук.' };
    }

    return { studentId, score, feedback };
}

function parseDueDateValue(value) {
    if (value === undefined || value === null || value === '') {
        return { dueDate: null };
    }
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return { error: 'Некоректний формат дедлайну (очікується YYYY-MM-DD)' };
    }
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        return { error: 'Некоректна дата дедлайну' };
    }
    return { dueDate: value };
}

function normalizeDateForCompare(value) {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).slice(0, 10);
}

function isTruthyFlag(value) {
    return value === true || value === 'true' || value === '1' || value === 1;
}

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

            await notifyUser(assignment.teacher_id, {
                message,
                type: 'submission',
                link: `/course/${assignment.course_id}`,
                emailSubject: `Нова здана робота: "${assignment.title}"`
            });
        } catch (notifErr) {
            console.error('Помилка надсилання сповіщення про здачу роботи:', notifErr);
        }

        res.json({ message: 'Роботу успішно завантажено!', submission: result.rows[0] });
    } catch (err) {
        console.error('Помилка бази даних у /submit:', err);
        res.status(500).json({ error: 'Помилка при збереженні роботи в базу.' });
    }
});

router.put('/:id', authMiddleware, roleMiddleware, handleUpload, async (req, res) => {
    const uploadedFileUrl = req.file ? req.file.path : null;
    let keepUploadedFile = false;
    try {
        const assignment = await findAssignmentWithCourse(req.params.id, db);
        if (!assignment) {
            if (uploadedFileUrl) await deleteStoredFile(uploadedFileUrl);
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }
        if (!canManageCourse(req.user, assignment)) {
            if (uploadedFileUrl) await deleteStoredFile(uploadedFileUrl);
            return res.status(403).json({
                error: 'Доступ заборонено. Редагувати завдання може лише викладач цього курсу або адміністратор.'
            });
        }

        const currentRes = await db.query('SELECT * FROM assignments WHERE id = $1', [assignment.id]);
        if (currentRes.rows.length === 0) {
            if (uploadedFileUrl) await deleteStoredFile(uploadedFileUrl);
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }
        const current = currentRes.rows[0];

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const hasTitle = Object.prototype.hasOwnProperty.call(body, 'title');
        const hasDescription = Object.prototype.hasOwnProperty.call(body, 'description');
        const hasDueDate = Object.prototype.hasOwnProperty.call(body, 'due_date');
        const removeFile = isTruthyFlag(body.remove_file);

        if (!hasTitle && !hasDescription && !hasDueDate && !req.file && !removeFile) {
            return res.status(400).json({ error: 'Немає даних для оновлення завдання' });
        }

        let nextTitle = current.title;
        if (hasTitle) {
            if (typeof body.title !== 'string' || !body.title.trim()) {
                if (uploadedFileUrl) await deleteStoredFile(uploadedFileUrl);
                return res.status(400).json({ error: 'Назва завдання є обовʼязковою' });
            }
            nextTitle = body.title.trim();
        }

        let nextDescription = current.description ?? '';
        if (hasDescription) {
            if (body.description !== null && typeof body.description !== 'string') {
                if (uploadedFileUrl) await deleteStoredFile(uploadedFileUrl);
                return res.status(400).json({ error: 'Некоректний опис завдання' });
            }
            nextDescription = body.description ?? '';
        }

        let nextDueDate = current.due_date;
        if (hasDueDate) {
            const parsedDue = parseDueDateValue(body.due_date);
            if (parsedDue.error) {
                if (uploadedFileUrl) await deleteStoredFile(uploadedFileUrl);
                return res.status(400).json({ error: parsedDue.error });
            }
            nextDueDate = parsedDue.dueDate;
        }

        let nextFileUrl = current.file_url;
        let oldFileToDelete = null;
        if (req.file) {
            nextFileUrl = uploadedFileUrl;
            oldFileToDelete = current.file_url;
        } else if (removeFile) {
            nextFileUrl = null;
            oldFileToDelete = current.file_url;
        }

        const updated = await db.query(
            'UPDATE assignments SET title = $1, description = $2, due_date = $3, file_url = $4 WHERE id = $5 RETURNING *',
            [nextTitle, nextDescription, nextDueDate, nextFileUrl, assignment.id]
        );
        if (uploadedFileUrl) keepUploadedFile = true;

        if (oldFileToDelete && oldFileToDelete !== nextFileUrl) {
            try {
                await deleteStoredFile(oldFileToDelete);
            } catch (fileError) {
                console.error('Не вдалося видалити старий файл завдання:', fileError.message);
            }
        }

        const dueDateChanged = hasDueDate
            && normalizeDateForCompare(current.due_date) !== normalizeDateForCompare(nextDueDate);
        if (dueDateChanged) {
            try {
                const enrollments = await db.query('SELECT student_id FROM enrollments WHERE course_id = $1', [assignment.course_id]);
                if (enrollments.rows.length > 0) {
                    const dueDateText = nextDueDate
                        ? `Дедлайн завдання "${nextTitle}" у курсі "${assignment.course_title}" змінено на ${normalizeDateForCompare(nextDueDate)}`
                        : `Дедлайн завдання "${nextTitle}" у курсі "${assignment.course_title}" прибрано`;
                    await notifyMany(enrollments.rows.map((row) => row.student_id), {
                        message: dueDateText,
                        type: 'assignment_updated',
                        link: `/course/${assignment.course_id}`,
                        emailSubject: `Змінено дедлайн завдання "${nextTitle}"`
                    });
                }
            } catch (notifErr) {
                console.error('Не вдалося надіслати сповіщення про зміну дедлайну:', notifErr.message);
            }
        }

        res.json({ message: 'Завдання успішно оновлено!', assignment: updated.rows[0] });
    } catch (error) {
        if (uploadedFileUrl && !keepUploadedFile) {
            try {
                await deleteStoredFile(uploadedFileUrl);
            } catch (cleanupError) {
                console.error('Не вдалося прибрати завантажений файл:', cleanupError.message);
            }
        }
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при оновленні завдання.' });
    }
});

router.delete('/:id', authMiddleware, roleMiddleware, async (req, res) => {
    try {
        const assignment = await findAssignmentWithCourse(req.params.id, db);
        if (!assignment) {
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }
        if (!canManageCourse(req.user, assignment)) {
            return res.status(403).json({
                error: 'Доступ заборонено. Видаляти завдання може лише викладач цього курсу або адміністратор.'
            });
        }

        const filesRes = await db.query(`
            SELECT file_url FROM assignments WHERE id = $1 AND file_url IS NOT NULL
            UNION
            SELECT file_url FROM submissions WHERE assignment_id = $1 AND file_url IS NOT NULL
        `, [assignment.id]);

        const deleted = await db.query('DELETE FROM assignments WHERE id = $1 RETURNING id', [assignment.id]);
        if (deleted.rows.length === 0) {
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }

        await Promise.allSettled(filesRes.rows.map((row) => deleteStoredFile(row.file_url)));
        res.json({ message: 'Завдання успішно видалено', deleted_id: assignment.id });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при видаленні завдання.' });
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

        const parsed = parseGradeBody(req.body);
        if (parsed.error) {
            return res.status(400).json({ error: parsed.error });
        }
        const { studentId, score, feedback } = parsed;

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

        const message = `Ви отримали оцінку ${score}/100 за завдання "${assignment.title}"`;
        const link = `/course/${assignment.course_id}`;

        const newGrade = await db.withTransaction(async (client) => {
            const gradeRes = await client.query(
                'INSERT INTO grades (assignment_id, student_id, score, feedback) VALUES ($1, $2, $3, $4) RETURNING *',
                [assignment.id, studentId, score, feedback]
            );

            await createNotification(client, studentId, {
                message,
                type: 'grade',
                link
            });

            return gradeRes.rows[0];
        });

        try {
            await sendNotificationEmail(studentId, {
                subject: `Оцінка за завдання "${assignment.title}"`,
                message,
                link
            });
        } catch (mailError) {
            console.error('Не вдалося надіслати лист про оцінку:', mailError.message);
        }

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

router.put('/:id/grade', authMiddleware, roleMiddleware, async (req, res) => {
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

        const parsed = parseGradeBody(req.body);
        if (parsed.error) {
            return res.status(400).json({ error: parsed.error });
        }
        const { studentId, score, feedback } = parsed;

        const outcome = await db.withTransaction(async (client) => {
            const gradeRes = await client.query(
                'SELECT * FROM grades WHERE assignment_id = $1 AND student_id = $2 FOR UPDATE',
                [assignment.id, studentId]
            );
            if (gradeRes.rows.length === 0) {
                return null;
            }
            const existing = gradeRes.rows[0];

            const updatedRes = await client.query(
                'UPDATE grades SET score = $1, feedback = $2 WHERE id = $3 RETURNING *',
                [score, feedback, existing.id]
            );

            await client.query(
                `INSERT INTO grade_history
                    (grade_id, assignment_id, student_id, changed_by, old_score, new_score, old_feedback, new_feedback)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [existing.id, assignment.id, studentId, req.user.id, existing.score, score, existing.feedback, feedback]
            );

            const message = `Вашу оцінку за завдання "${assignment.title}" змінено: ${existing.score} → ${score}/100`;
            await createNotification(client, studentId, {
                message,
                type: 'grade',
                link: `/course/${assignment.course_id}`
            });

            return {
                grade: updatedRes.rows[0],
                message,
                previousScore: existing.score
            };
        });

        if (!outcome) {
            return res.status(404).json({ error: 'Оцінку за це завдання ще не виставлено.' });
        }

        try {
            await sendNotificationEmail(studentId, {
                subject: `Оцінку оновлено: "${assignment.title}"`,
                message: outcome.message,
                link: `/course/${assignment.course_id}`
            });
        } catch (mailError) {
            console.error('Не вдалося надіслати лист про зміну оцінки:', mailError.message);
        }

        res.json({
            message: 'Оцінку успішно оновлено!',
            grade: outcome.grade
        });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при оновленні оцінки.' });
    }
});

router.get('/:id/grade-history', authMiddleware, roleMiddleware, async (req, res) => {
    try {
        const assignment = await findAssignmentWithCourse(req.params.id, db);
        if (!assignment) {
            return res.status(404).json({ error: 'Завдання не знайдено.' });
        }
        if (!canManageCourse(req.user, assignment)) {
            return res.status(403).json({
                error: 'Доступ заборонено. Історія оцінок доступна лише викладачу цього курсу або адміністратору.'
            });
        }

        const result = await db.query(`
            SELECT gh.id, gh.grade_id, gh.assignment_id, gh.student_id,
                   gh.old_score, gh.new_score, gh.old_feedback, gh.new_feedback, gh.changed_at,
                   u.name AS student_name, ch.name AS changed_by_name
            FROM grade_history gh
            JOIN users u ON u.id = gh.student_id
            LEFT JOIN users ch ON ch.id = gh.changed_by
            WHERE gh.assignment_id = $1
            ORDER BY gh.changed_at DESC, gh.id DESC
        `, [assignment.id]);

        res.json(result.rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при отриманні історії оцінок.' });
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

            let notificationMessage = null;
            if (req.user.id !== assignment.teacher_id) {
                notificationMessage = `Новий коментар від ${author.name} до завдання "${assignment.title}"`;
                await createNotification(client, assignment.teacher_id, {
                    message: notificationMessage,
                    type: 'comment',
                    link: `/course/${assignment.course_id}`
                });
            }

            return { comment: commentRes.rows[0], author, notificationMessage };
        });

        if (created.notificationMessage) {
            try {
                await sendNotificationEmail(assignment.teacher_id, {
                    subject: `Новий коментар до завдання "${assignment.title}"`,
                    message: created.notificationMessage,
                    link: `/course/${assignment.course_id}`
                });
            } catch (mailError) {
                console.error('Не вдалося надіслати лист про коментар:', mailError.message);
            }
        }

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
