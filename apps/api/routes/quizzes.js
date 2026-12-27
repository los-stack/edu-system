const express = require('express');
const router = express.Router();
const db = require('../config/db');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const {
    parseId,
    isTeacherOrAdmin,
    canManageCourse,
    findCourse,
    isEnrolled,
    findQuizWithCourse
} = require('../utils/access');

function validateQuizPayload(body) {
    const payload = body && typeof body === 'object' ? body : {};
    const { title, description, questions } = payload;

    if (typeof title !== 'string' || !title.trim()) {
        return { error: 'Назва тесту є обовʼязковою' };
    }
    if (description !== undefined && description !== null && typeof description !== 'string') {
        return { error: 'Некоректний опис тесту' };
    }
    if (!Array.isArray(questions) || questions.length === 0) {
        return { error: 'Тест має містити щонайменше одне питання' };
    }

    const normalizedQuestions = [];

    for (let i = 0; i < questions.length; i++) {
        const question = questions[i];
        if (!question || typeof question !== 'object' || Array.isArray(question)) {
            return { error: `Питання ${i + 1} має некоректний формат` };
        }
        if (typeof question.question_text !== 'string' || !question.question_text.trim()) {
            return { error: `Питання ${i + 1} не може бути порожнім` };
        }
        if (!Array.isArray(question.options) || question.options.length < 2) {
            return { error: `Питання ${i + 1} має містити щонайменше два варіанти відповіді` };
        }

        const options = [];
        for (const option of question.options) {
            if (typeof option !== 'string' || !option.trim()) {
                return { error: `Питання ${i + 1} містить порожній варіант відповіді` };
            }
            options.push(option.trim());
        }

        const correctIndex = question.correct_option_index;
        if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
            return { error: `Питання ${i + 1} має некоректний номер правильної відповіді` };
        }

        normalizedQuestions.push({
            question_text: question.question_text.trim(),
            options,
            correct_option_index: correctIndex
        });
    }

    return {
        data: {
            title: title.trim(),
            description: description ?? '',
            questions: normalizedQuestions
        }
    };
}

router.post('/course/:courseId', authMiddleware, roleMiddleware, async (req, res) => {
    try {
        const courseId = parseId(req.params.courseId);
        if (!courseId) return res.status(404).json({ error: 'Курс не знайдено' });

        const course = await findCourse(courseId, db);
        if (!course) return res.status(404).json({ error: 'Курс не знайдено' });

        if (!canManageCourse(req.user, course)) {
            return res.status(403).json({
                error: 'Доступ заборонено. Створювати тести може лише викладач цього курсу або адміністратор.'
            });
        }

        const validation = validateQuizPayload(req.body);
        if (validation.error) {
            return res.status(400).json({ error: validation.error });
        }

        const { title, description, questions } = validation.data;

        const quizId = await db.withTransaction(async (client) => {
            const quizRes = await client.query(
                'INSERT INTO quizzes (course_id, title, description) VALUES ($1, $2, $3) RETURNING id',
                [courseId, title, description]
            );
            const createdQuizId = quizRes.rows[0].id;

            for (const question of questions) {
                const qRes = await client.query(
                    'INSERT INTO questions (quiz_id, question_text) VALUES ($1, $2) RETURNING id',
                    [createdQuizId, question.question_text]
                );
                const questionId = qRes.rows[0].id;

                for (let i = 0; i < question.options.length; i++) {
                    await client.query(
                        'INSERT INTO answers (question_id, answer_text, is_correct) VALUES ($1, $2, $3)',
                        [questionId, question.options[i], i === question.correct_option_index]
                    );
                }
            }

            return createdQuizId;
        });

        try {
            const enrollments = await db.query('SELECT student_id FROM enrollments WHERE course_id = $1', [courseId]);
            if (enrollments.rows.length > 0) {
                const message = `Новий тест: "${title}" у курсі "${course.title}"`;
                const link = `/course/${courseId}`;

                await Promise.all(enrollments.rows.map((row) => db.query(
                    'INSERT INTO notifications (user_id, message, type, link) VALUES ($1, $2, $3, $4)',
                    [row.student_id, message, 'new_quiz', link]
                )));
            }
        } catch (notifErr) {
            console.error('Помилка розсилки сповіщень про тест:', notifErr);
        }

        res.status(201).json({ message: 'Тест успішно створено!', quizId });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка при збереженні тесту.' });
    }
});

router.get('/course/:courseId', authMiddleware, async (req, res) => {
    try {
        const courseId = parseId(req.params.courseId);
        if (!courseId) return res.status(404).json({ error: 'Курс не знайдено' });

        const course = await findCourse(courseId, db);
        if (!course) return res.status(404).json({ error: 'Курс не знайдено' });

        const result = await db.query(
            'SELECT * FROM quizzes WHERE course_id = $1 ORDER BY created_at DESC',
            [courseId]
        );
        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка отримання тестів' });
    }
});

router.get('/my-results/:courseId', authMiddleware, async (req, res) => {
    try {
        const courseId = parseId(req.params.courseId);
        if (!courseId) return res.status(404).json({ error: 'Курс не знайдено' });

        const course = await findCourse(courseId, db);
        if (!course) return res.status(404).json({ error: 'Курс не знайдено' });

        const result = await db.query(`
            SELECT qr.quiz_id, qr.score
            FROM quiz_results qr
            JOIN quizzes q ON qr.quiz_id = q.id
            WHERE q.course_id = $1 AND qr.student_id = $2
        `, [courseId, req.user.id]);

        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка отримання особистих результатів' });
    }
});

router.get('/:quizId', authMiddleware, async (req, res) => {
    try {
        const quizId = parseId(req.params.quizId);
        if (!quizId) return res.status(404).json({ error: 'Тест не знайдено' });

        const quiz = await findQuizWithCourse(quizId, db);
        if (!quiz) return res.status(404).json({ error: 'Тест не знайдено' });

        if (req.user.role === 'student') {
            const enrolled = await isEnrolled(db, req.user.id, quiz.course_id);
            if (!enrolled) {
                return res.status(403).json({ error: 'Ви не зараховані на цей курс' });
            }
        }

        const qRes = await db.query(
            'SELECT id, question_text FROM questions WHERE quiz_id = $1 ORDER BY id ASC',
            [quizId]
        );
        const questions = qRes.rows;

        if (questions.length === 0) {
            return res.json({ ...quiz, questions: [] });
        }

        const questionIds = questions.map((q) => q.id);
        const aRes = await db.query(
            'SELECT id, question_id, answer_text FROM answers WHERE question_id = ANY($1::int[]) ORDER BY id ASC',
            [questionIds]
        );

        const fullQuestions = questions.map((q) => ({
            id: q.id,
            text: q.question_text,
            question_text: q.question_text,
            options: aRes.rows
                .filter((a) => a.question_id === q.id)
                .map((a) => ({
                    id: a.id,
                    question_id: a.question_id,
                    text: a.answer_text,
                    answer_text: a.answer_text
                }))
        }));

        res.json({ ...quiz, questions: fullQuestions });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка завантаження тесту' });
    }
});

router.post('/:quizId/submit', authMiddleware, async (req, res) => {
    try {
        if (req.user.role !== 'student') {
            return res.status(403).json({ error: 'Тільки студенти можуть здавати тести.' });
        }

        const quizId = parseId(req.params.quizId);
        if (!quizId) return res.status(404).json({ error: 'Тест не знайдено' });

        const quiz = await findQuizWithCourse(quizId, db);
        if (!quiz) return res.status(404).json({ error: 'Тест не знайдено' });

        const enrolled = await isEnrolled(db, req.user.id, quiz.course_id);
        if (!enrolled) {
            return res.status(403).json({ error: 'Ви не зараховані на цей курс.' });
        }

        const qRes = await db.query(
            'SELECT id FROM questions WHERE quiz_id = $1 ORDER BY id ASC',
            [quizId]
        );
        const questionIds = qRes.rows.map((row) => row.id);
        const totalQuestions = questionIds.length;

        if (totalQuestions === 0) {
            return res.status(400).json({ error: 'Тест не містить питань.' });
        }

        const existingRes = await db.query(
            'SELECT id FROM quiz_results WHERE quiz_id = $1 AND student_id = $2',
            [quizId, req.user.id]
        );
        if (existingRes.rows.length > 0) {
            return res.status(400).json({ error: 'Ви вже проходили цей тест. Повторна здача заборонена.' });
        }

        const answers = req.body ? req.body.answers : undefined;
        if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
            return res.status(400).json({ error: 'Відповіді мають бути обʼєктом { questionId: answerId }' });
        }

        const answerEntries = Object.entries(answers);
        const questionIdSet = new Set(questionIds.map((id) => String(id)));

        if (answerEntries.length !== totalQuestions) {
            return res.status(400).json({ error: 'Потрібно відповісти на всі питання тесту.' });
        }
        for (const [key] of answerEntries) {
            if (!questionIdSet.has(key)) {
                return res.status(400).json({ error: 'Відповіді містять питання, яке не належить цьому тесту.' });
            }
        }

        const aRes = await db.query(`
            SELECT a.id, a.question_id, a.is_correct
            FROM answers a
            JOIN questions q ON q.id = a.question_id
            WHERE q.quiz_id = $1
        `, [quizId]);

        const optionsByQuestion = new Map();
        for (const row of aRes.rows) {
            if (!optionsByQuestion.has(row.question_id)) {
                optionsByQuestion.set(row.question_id, new Map());
            }
            optionsByQuestion.get(row.question_id).set(row.id, row.is_correct === true);
        }

        const usedAnswerIds = new Set();
        let correctCount = 0;

        for (const questionId of questionIds) {
            const key = String(questionId);
            if (!Object.prototype.hasOwnProperty.call(answers, key)) {
                return res.status(400).json({ error: 'Потрібно відповісти на всі питання тесту.' });
            }

            const answerId = parseId(answers[key]);
            if (!answerId) {
                return res.status(400).json({ error: 'Некоректний ідентифікатор відповіді.' });
            }
            if (usedAnswerIds.has(answerId)) {
                return res.status(400).json({ error: 'Одна відповідь не може використовуватися для кількох питань.' });
            }

            const questionOptions = optionsByQuestion.get(questionId);
            if (!questionOptions || !questionOptions.has(answerId)) {
                return res.status(400).json({ error: 'Відповідь не належить до цього питання.' });
            }

            usedAnswerIds.add(answerId);
            if (questionOptions.get(answerId)) {
                correctCount++;
            }
        }

        const score = Math.max(0, Math.min(100, Math.round((correctCount / totalQuestions) * 100)));

        const insertRes = await db.query(`
            INSERT INTO quiz_results (quiz_id, student_id, score)
            VALUES ($1, $2, $3)
            ON CONFLICT (quiz_id, student_id) DO NOTHING
            RETURNING id
        `, [quizId, req.user.id, score]);

        if (insertRes.rows.length === 0) {
            return res.status(400).json({ error: 'Ви вже проходили цей тест. Повторна здача заборонена.' });
        }

        try {
            const userQuery = await db.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
            const studentName = userQuery.rows[0]?.name || 'Студент';
            const message = `Студент ${studentName} здав тест "${quiz.title}" на ${score}/100`;

            await db.query(
                'INSERT INTO notifications (user_id, message, type, link) VALUES ($1, $2, $3, $4)',
                [quiz.teacher_id, message, 'grade', `/course/${quiz.course_id}`]
            );
        } catch (notifErr) {
            console.error('Помилка надсилання сповіщення викладачу про здачу тесту:', notifErr);
        }

        res.json({ message: 'Тест успішно завершено!', score });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка при перевірці тесту' });
    }
});

router.get('/:quizId/results', authMiddleware, async (req, res) => {
    try {
        if (!isTeacherOrAdmin(req.user)) {
            return res.status(403).json({ error: 'Тільки викладачі можуть бачити результати.' });
        }

        const quizId = parseId(req.params.quizId);
        if (!quizId) return res.status(404).json({ error: 'Тест не знайдено' });

        const quiz = await findQuizWithCourse(quizId, db);
        if (!quiz) return res.status(404).json({ error: 'Тест не знайдено' });

        if (!canManageCourse(req.user, quiz)) {
            return res.status(403).json({
                error: 'Доступ заборонено. Результати доступні лише викладачу цього курсу або адміністратору.'
            });
        }

        const result = await db.query(`
            SELECT qr.score, qr.completed_at, u.name as student_name, u.email
            FROM quiz_results qr
            JOIN users u ON qr.student_id = u.id
            WHERE qr.quiz_id = $1
            ORDER BY qr.score DESC, qr.completed_at ASC
        `, [quizId]);

        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка отримання результатів тесту' });
    }
});

module.exports = router;
