'use strict';

const db = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const {
    parseId,
    isTeacherOrAdmin,
    canManageCourse,
    findCourse,
    isEnrolled,
    findQuizWithCourse
} = require('../utils/access');
const { notifyMany, notifyUser } = require('../utils/notify');
const { RICH_TEXT_MAX_LENGTH, sanitizeRichText } = require('../utils/sanitize');

const TITLE_MAX_LENGTH = 255;
const QUESTION_MAX_LENGTH = 2000;
const OPTION_MAX_LENGTH = 1000;
const MAX_QUESTIONS = 100;
const MAX_OPTIONS = 20;

function validateQuizPayload(body) {
    const payload = body && typeof body === 'object' ? body : {};
    const { title, description, questions } = payload;

    if (typeof title !== 'string' || !title.trim()) {
        return { error: 'Назва тесту є обовʼязковою' };
    }
    if (title.trim().length > TITLE_MAX_LENGTH) {
        return { error: 'Назва тесту занадто довга' };
    }
    if (description !== undefined && description !== null && typeof description !== 'string') {
        return { error: 'Некоректний опис тесту' };
    }
    if (typeof description === 'string' && description.length > RICH_TEXT_MAX_LENGTH) {
        return { error: 'Опис тесту занадто довгий' };
    }
    if (!Array.isArray(questions) || questions.length === 0) {
        return { error: 'Тест має містити щонайменше одне питання' };
    }
    if (questions.length > MAX_QUESTIONS) {
        return { error: `Тест може містити максимум ${MAX_QUESTIONS} питань` };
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
        if (question.question_text.trim().length > QUESTION_MAX_LENGTH) {
            return { error: `Питання ${i + 1} занадто довге` };
        }
        if (!Array.isArray(question.options) || question.options.length < 2) {
            return { error: `Питання ${i + 1} має містити щонайменше два варіанти відповіді` };
        }
        if (question.options.length > MAX_OPTIONS) {
            return { error: `Питання ${i + 1} може містити максимум ${MAX_OPTIONS} варіантів` };
        }

        const options = [];
        for (const option of question.options) {
            if (typeof option !== 'string' || !option.trim()) {
                return { error: `Питання ${i + 1} містить порожній варіант відповіді` };
            }
            if (option.trim().length > OPTION_MAX_LENGTH) {
                return { error: `Питання ${i + 1} містить занадто довгий варіант відповіді` };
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
            description: sanitizeRichText(description ?? ''),
            questions: normalizedQuestions
        }
    };
}

async function insertQuizQuestions(client, quizId, questions) {
    for (const question of questions) {
        const qRes = await client.query(
            'INSERT INTO questions (quiz_id, question_text) VALUES ($1, $2) RETURNING id',
            [quizId, question.question_text]
        );
        const questionId = qRes.rows[0].id;

        for (let i = 0; i < question.options.length; i++) {
            await client.query(
                'INSERT INTO answers (question_id, answer_text, is_correct) VALUES ($1, $2, $3)',
                [questionId, question.options[i], i === question.correct_option_index]
            );
        }
    }
}

const createQuiz = asyncHandler(async (req, res) => {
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

        await insertQuizQuestions(client, createdQuizId, questions);

        return createdQuizId;
    });

    try {
        const enrollments = await db.query('SELECT student_id FROM enrollments WHERE course_id = $1', [courseId]);
        if (enrollments.rows.length > 0) {
            const message = `Новий тест: "${title}" у курсі "${course.title}"`;
            const link = `/course/${courseId}`;

            await notifyMany(enrollments.rows.map((row) => row.student_id), {
                message,
                type: 'new_quiz',
                link,
                emailSubject: `Новий тест у курсі "${course.title}"`
            });
        }
    } catch (notifErr) {
        console.error('Помилка розсилки сповіщень про тест:', notifErr.message);
    }

    res.status(201).json({ message: 'Тест успішно створено!', quizId });
});

const listCourseQuizzes = asyncHandler(async (req, res) => {
    const courseId = parseId(req.params.courseId);
    if (!courseId) return res.status(404).json({ error: 'Курс не знайдено' });

    const course = await findCourse(courseId, db);
    if (!course) return res.status(404).json({ error: 'Курс не знайдено' });

    const result = await db.query(`
        SELECT q.*,
               (SELECT COUNT(*)::int FROM quiz_results qr WHERE qr.quiz_id = q.id) AS attempts_count
        FROM quizzes q
        WHERE q.course_id = $1
        ORDER BY q.created_at DESC, q.id DESC
    `, [courseId]);
    res.json(result.rows);
});

const getMyResults = asyncHandler(async (req, res) => {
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
});

const getQuiz = asyncHandler(async (req, res) => {
    const quizId = parseId(req.params.quizId);
    if (!quizId) return res.status(404).json({ error: 'Тест не знайдено' });

    const quiz = await findQuizWithCourse(quizId, db);
    if (!quiz) return res.status(404).json({ error: 'Тест не знайдено' });

    const canManage = canManageCourse(req.user, quiz);

    if (req.user.role === 'student') {
        const enrolled = await isEnrolled(db, req.user.id, quiz.course_id);
        if (!enrolled) {
            return res.status(403).json({ error: 'Ви не зараховані на цей курс' });
        }
    } else if (!canManage) {
        return res.status(403).json({ error: 'Доступ заборонено. Тест доступний лише студентам курсу або викладачу.' });
    }

    const attemptsRes = await db.query(
        'SELECT COUNT(*)::int AS count FROM quiz_results WHERE quiz_id = $1',
        [quizId]
    );
    const attemptsCount = attemptsRes.rows[0].count;

    const qRes = await db.query(
        'SELECT id, question_text FROM questions WHERE quiz_id = $1 ORDER BY id ASC',
        [quizId]
    );
    const questions = qRes.rows;

    if (questions.length === 0) {
        return res.json({ ...quiz, attempts_count: attemptsCount, questions: [] });
    }

    const questionIds = questions.map((q) => q.id);
    const aRes = await db.query(
        `SELECT id, question_id, answer_text${canManage ? ', is_correct' : ''}
         FROM answers WHERE question_id = ANY($1::int[]) ORDER BY id ASC`,
        [questionIds]
    );

    const fullQuestions = questions.map((q) => {
        const questionAnswers = aRes.rows.filter((a) => a.question_id === q.id);
        const options = questionAnswers.map((a) => {
            const option = {
                id: a.id,
                question_id: a.question_id,
                text: a.answer_text,
                answer_text: a.answer_text
            };
            if (canManage) {
                option.is_correct = a.is_correct === true;
            }
            return option;
        });

        const question = {
            id: q.id,
            text: q.question_text,
            question_text: q.question_text,
            options
        };
        if (canManage) {
            question.correct_option_index = questionAnswers.findIndex((a) => a.is_correct === true);
        }
        return question;
    });

    res.json({ ...quiz, attempts_count: attemptsCount, questions: fullQuestions });
});

const updateQuiz = asyncHandler(async (req, res) => {
    const quizId = parseId(req.params.quizId);
    if (!quizId) return res.status(404).json({ error: 'Тест не знайдено' });

    const quiz = await findQuizWithCourse(quizId, db);
    if (!quiz) return res.status(404).json({ error: 'Тест не знайдено' });

    if (!canManageCourse(req.user, quiz)) {
        return res.status(403).json({
            error: 'Доступ заборонено. Редагувати тест може лише викладач цього курсу або адміністратор.'
        });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasQuestions = Object.prototype.hasOwnProperty.call(body, 'questions');

    if (hasQuestions) {
        const validation = validateQuizPayload(body);
        if (validation.error) {
            return res.status(400).json({ error: validation.error });
        }
        const { title, description, questions } = validation.data;

        const outcome = await db.withTransaction(async (client) => {
            await client.query('SELECT id FROM quizzes WHERE id = $1 FOR UPDATE', [quizId]);
            const attemptsRes = await client.query(
                'SELECT COUNT(*)::int AS count FROM quiz_results WHERE quiz_id = $1',
                [quizId]
            );
            if (attemptsRes.rows[0].count > 0) {
                return { status: 409, body: { error: 'Тест уже містить спроби студентів, тому редагування питань недоступне. Можна змінити лише назву та опис.' } };
            }

            const updatedRes = await client.query(
                'UPDATE quizzes SET title = $1, description = $2 WHERE id = $3 RETURNING *',
                [title, description, quizId]
            );
            await client.query('DELETE FROM questions WHERE quiz_id = $1', [quizId]);
            await insertQuizQuestions(client, quizId, questions);

            return { status: 200, body: { message: 'Тест успішно оновлено!', quiz: updatedRes.rows[0] } };
        });

        return res.status(outcome.status).json(outcome.body);
    }

    const hasTitle = Object.prototype.hasOwnProperty.call(body, 'title');
    const hasDescription = Object.prototype.hasOwnProperty.call(body, 'description');
    if (!hasTitle && !hasDescription) {
        return res.status(400).json({ error: 'Вкажіть назву або опис тесту' });
    }

    let nextTitle = quiz.title;
    if (hasTitle) {
        if (typeof body.title !== 'string' || !body.title.trim()) {
            return res.status(400).json({ error: 'Назва тесту є обовʼязковою' });
        }
        if (body.title.trim().length > TITLE_MAX_LENGTH) {
            return res.status(400).json({ error: 'Назва тесту занадто довга' });
        }
        nextTitle = body.title.trim();
    }

    let nextDescription = quiz.description ?? '';
    if (hasDescription) {
        if (body.description !== null && typeof body.description !== 'string') {
            return res.status(400).json({ error: 'Некоректний опис тесту' });
        }
        if (typeof body.description === 'string' && body.description.length > RICH_TEXT_MAX_LENGTH) {
            return res.status(400).json({ error: 'Опис тесту занадто довгий' });
        }
        nextDescription = body.description === null || body.description === undefined
            ? ''
            : sanitizeRichText(body.description);
    }

    const updated = await db.query(
        'UPDATE quizzes SET title = $1, description = $2 WHERE id = $3 RETURNING *',
        [nextTitle, nextDescription, quizId]
    );

    res.json({ message: 'Тест успішно оновлено!', quiz: updated.rows[0] });
});

const deleteQuiz = asyncHandler(async (req, res) => {
    const quizId = parseId(req.params.quizId);
    if (!quizId) return res.status(404).json({ error: 'Тест не знайдено' });

    const quiz = await findQuizWithCourse(quizId, db);
    if (!quiz) return res.status(404).json({ error: 'Тест не знайдено' });

    if (!canManageCourse(req.user, quiz)) {
        return res.status(403).json({
            error: 'Доступ заборонено. Видаляти тест може лише викладач цього курсу або адміністратор.'
        });
    }

    await db.query('DELETE FROM quizzes WHERE id = $1', [quizId]);
    res.json({ message: 'Тест успішно видалено', deleted_id: quizId });
});

const submitQuiz = asyncHandler(async (req, res) => {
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

        await notifyUser(quiz.teacher_id, {
            message,
            type: 'grade',
            link: `/course/${quiz.course_id}`,
            emailSubject: `Студент ${studentName} здав тест "${quiz.title}"`
        });
    } catch (notifErr) {
        console.error('Помилка надсилання сповіщення викладачу про здачу тесту:', notifErr.message);
    }

    res.json({ message: 'Тест успішно завершено!', score });
});

const getQuizResults = asyncHandler(async (req, res) => {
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
});

module.exports = {
    createQuiz,
    listCourseQuizzes,
    getMyResults,
    getQuiz,
    updateQuiz,
    deleteQuiz,
    submitQuiz,
    getQuizResults
};
