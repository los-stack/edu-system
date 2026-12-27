'use strict';

/**
 * Інтеграційні тести T2.1–T2.8.
 *
 * Запускають Express-застосунок у процесі на випадковому порту та працюють із
 * локальною БД із apps/api/.env (кластер має бути запущений: npm run db:status).
 * Тестові дані мають email-префікс itest. і видаляються у after().
 *
 * Команда: npm run test:api (або npm --prefix apps/api test).
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../app');
const db = require('../config/db');
const { APP_TIME_ZONE, getDateInTimeZone, addDaysToDateString } = require('../utils/dates');
const { calculateProgressPercentage, getStudentProgress } = require('../utils/progress');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const PASSWORD = 'Itest123!';
const stamp = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
const uploadedFiles = [];

let server;
let baseUrl;
let adminSession;
let admin;
let t1;
let t2;
let s1;
let s2;
let s3;
let s4;
let s5;
let course1;
let course2;
let assignment1;
let assignment2;
let quiz1;
let quiz1Answers;
let quiz1Questions;

class Session {
    constructor() {
        this.cookies = new Map();
    }

    cookieHeader() {
        return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    }

    absorb(response) {
        const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
        for (const cookie of setCookies) {
            const [pair] = cookie.split(';');
            const separator = pair.indexOf('=');
            if (separator === -1) continue;
            const name = pair.slice(0, separator).trim();
            const value = pair.slice(separator + 1).trim();
            if (!value) {
                this.cookies.delete(name);
            } else {
                this.cookies.set(name, value);
            }
        }
    }
}

async function api(pathname, options = {}) {
    const { method = 'GET', session, json, form } = options;
    const headers = {};
    if (session && session.cookieHeader()) {
        headers.Cookie = session.cookieHeader();
    }

    let body;
    if (form) {
        body = form;
    } else if (json !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(json);
    }

    const response = await fetch(`${baseUrl}${pathname}`, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(20000)
    });
    if (session) session.absorb(response);

    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = text;
        }
    }
    return { status: response.status, data };
}

function makeForm(fields = {}, file = null) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
        form.append(key, value);
    }
    if (file) {
        form.append(file.field || 'file', new Blob([file.content || 'test file'], { type: 'text/plain' }), file.name);
    }
    return form;
}

function makeEmail(label) {
    return `itest.${label}.${stamp}@example.test`;
}

function trackUpload(url) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/')) return;
    const filename = path.basename(url);
    if (/^[A-Za-z0-9._-]+$/.test(filename)) {
        uploadedFiles.push(filename);
    }
}

function uploadListing() {
    if (!fs.existsSync(UPLOADS_DIR)) return [];
    return fs.readdirSync(UPLOADS_DIR).filter((name) => name !== '.gitkeep');
}

async function registerUser(label, name, role) {
    const email = makeEmail(label);
    const res = await api('/api/auth/register', {
        method: 'POST',
        json: { name, email, password: PASSWORD, role }
    });
    assert.equal(res.status, 201, `register ${label}: ${JSON.stringify(res.data)}`);
    return { id: res.data.user.id, name, email, role: res.data.user.role };
}

async function loginUser(user) {
    const session = new Session();
    const res = await api('/api/auth/login', {
        method: 'POST',
        json: { email: user.email, password: PASSWORD },
        session
    });
    assert.equal(res.status, 200, `login ${user.email}: ${JSON.stringify(res.data)}`);
    return session;
}

before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await db.query("DELETE FROM users WHERE email LIKE 'itest.%@example.test'");

    const teacher1 = await registerUser('teacher1', 'ITest Teacher One', 'teacher');
    const teacher2 = await registerUser('teacher2', 'ITest Teacher Two', 'teacher');
    const student1 = await registerUser('student1', 'ITest Student One', 'student');
    const student2 = await registerUser('student2', 'ITest Student Two', 'student');
    const student3 = await registerUser('student3', 'ITest Student Three', 'student');
    const student4 = await registerUser('student4', 'ITest Student Four', 'student');
    const student5 = await registerUser('student5', 'ITest Student Five', 'student');
    const adminUser = await registerUser('admin', 'ITest Admin', 'student');

    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [adminUser.id]);
    adminUser.role = 'admin';
    admin = adminUser;

    t1 = { ...teacher1, session: await loginUser(teacher1) };
    t2 = { ...teacher2, session: await loginUser(teacher2) };
    s1 = { ...student1, session: await loginUser(student1) };
    s2 = { ...student2, session: await loginUser(student2) };
    s3 = { ...student3, session: await loginUser(student3) };
    s4 = { ...student4, session: await loginUser(student4) };
    s5 = { ...student5, session: await loginUser(student5) };
    adminSession = await loginUser(adminUser);

    const c1 = await api('/api/courses', {
        method: 'POST',
        session: t1.session,
        json: { title: `ITest Course 1 ${stamp}`, description: '<p>Course 1</p>' }
    });
    assert.equal(c1.status, 201, `course1: ${JSON.stringify(c1.data)}`);
    course1 = c1.data.course;

    const c2 = await api('/api/courses', {
        method: 'POST',
        session: t2.session,
        json: { title: `ITest Course 2 ${stamp}`, description: '<p>Course 2</p>' }
    });
    assert.equal(c2.status, 201, `course2: ${JSON.stringify(c2.data)}`);
    course2 = c2.data.course;

    for (const student of [s1, s3, s4, s5]) {
        const enroll = await api(`/api/courses/${course1.id}/enroll`, { method: 'POST', session: student.session });
        assert.equal(enroll.status, 201, `enroll ${student.email} in course1: ${JSON.stringify(enroll.data)}`);
    }
    for (const student of [s2, s3]) {
        const enroll = await api(`/api/courses/${course2.id}/enroll`, { method: 'POST', session: student.session });
        assert.equal(enroll.status, 201, `enroll ${student.email} in course2: ${JSON.stringify(enroll.data)}`);
    }
});

after(async () => {
    try {
        await db.query("DELETE FROM users WHERE email LIKE 'itest.%@example.test'");
    } catch (error) {
        console.error('ITest DB cleanup error:', error.message);
    }
    for (const filename of new Set(uploadedFiles)) {
        try {
            const filePath = path.join(UPLOADS_DIR, filename);
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch (error) {
            console.error(`ITest upload cleanup error (${filename}):`, error.message);
        }
    }
    if (server) {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
    }
    try {
        await db.pool.end();
    } catch {
        // ignore
    }
});

test('T2.1: публічна реєстрація дозволяє лише student/teacher', async () => {
    const adminEmail = makeEmail('publicadmin');
    const adminAttempt = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest Public Admin', email: adminEmail, password: PASSWORD, role: 'admin' }
    });
    assert.equal(adminAttempt.status, 400);

    const adminInDb = await db.query('SELECT id FROM users WHERE email = $1', [adminEmail]);
    assert.equal(adminInDb.rows.length, 0);

    const invalidAttempt = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest Bad Role', email: makeEmail('badrole'), password: PASSWORD, role: 'superadmin' }
    });
    assert.equal(invalidAttempt.status, 400);

    const defaultAttempt = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest Default Role', email: makeEmail('defaultrole'), password: PASSWORD }
    });
    assert.equal(defaultAttempt.status, 201);
    assert.equal(defaultAttempt.data.user.role, 'student');

    const teacherAttempt = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest New Teacher', email: makeEmail('newteacher'), password: PASSWORD, role: 'teacher' }
    });
    assert.equal(teacherAttempt.status, 201);
    assert.equal(teacherAttempt.data.user.role, 'teacher');
});

test('T2.3: власність курсу, закриті читання та заборона чужого контенту', async () => {
    // Створення завдань: лише власник/адмін, з перевіркою існування курсу
    const foreignCreate = await api(`/api/courses/${course1.id}/assignments`, {
        method: 'POST',
        session: t2.session,
        form: makeForm({ title: 'Foreign assignment', description: 'x', due_date: '2027-12-31' })
    });
    assert.equal(foreignCreate.status, 403);

    const missingCourseCreate = await api('/api/courses/999999999/assignments', {
        method: 'POST',
        session: t1.session,
        form: makeForm({ title: 'Missing course assignment', description: 'x', due_date: '2027-12-31' })
    });
    assert.equal(missingCourseCreate.status, 404);

    const create1 = await api(`/api/courses/${course1.id}/assignments`, {
        method: 'POST',
        session: t1.session,
        form: makeForm({ title: 'ITest Assignment 1', description: 'Do it', due_date: '2027-12-31' })
    });
    assert.equal(create1.status, 201, JSON.stringify(create1.data));
    assignment1 = create1.data.assignment;

    const create2 = await api(`/api/courses/${course2.id}/assignments`, {
        method: 'POST',
        session: t2.session,
        form: makeForm({ title: 'ITest Assignment 2', description: 'Do it too', due_date: '2027-12-31' })
    });
    assert.equal(create2.status, 201, JSON.stringify(create2.data));
    assignment2 = create2.data.assignment;

    const adminCreateAssignment = await api(`/api/courses/${course1.id}/assignments`, {
        method: 'POST',
        session: adminSession,
        form: makeForm({ title: 'ITest Admin Assignment', description: 'Admin created', due_date: '2027-12-31' })
    });
    assert.equal(adminCreateAssignment.status, 201);

    // Читання course-scoped даних: лише власник/адмін
    for (const endpoint of ['students', 'submissions', 'comments', 'analytics']) {
        const asStudent = await api(`/api/courses/${course1.id}/${endpoint}`, { session: s1.session });
        assert.equal(asStudent.status, 403, `student GET ${endpoint}`);

        const asOtherTeacher = await api(`/api/courses/${course1.id}/${endpoint}`, { session: t2.session });
        assert.equal(asOtherTeacher.status, 403, `other teacher GET ${endpoint}`);

        const asOwner = await api(`/api/courses/${course1.id}/${endpoint}`, { session: t1.session });
        assert.equal(asOwner.status, 200, `owner GET ${endpoint}`);

        const asAdmin = await api(`/api/courses/${course1.id}/${endpoint}`, { session: adminSession });
        assert.equal(asAdmin.status, 200, `admin GET ${endpoint}`);

        const missing = await api(`/api/courses/999999999/${endpoint}`, { session: t1.session });
        assert.equal(missing.status, 404, `owner GET missing ${endpoint}`);
    }

    // Перевірка існування сутностей
    assert.equal((await api('/api/courses/999999999', { session: s1.session })).status, 404);
    assert.equal((await api('/api/courses/999999999/assignments', { session: s1.session })).status, 404);
    assert.equal((await api('/api/quizzes/course/999999999', { session: s1.session })).status, 404);
    assert.equal((await api('/api/quizzes/999999999', { session: s1.session })).status, 404);

    // Здача завдання: лише зарахований студент; відмова не створює файл
    const uploadsBefore = uploadListing().length;
    const outsiderSubmit = await api(`/api/assignments/${assignment1.id}/submit`, {
        method: 'POST',
        session: s2.session,
        form: makeForm({}, { field: 'file', name: 'outsider.txt', content: 'outsider' })
    });
    assert.equal(outsiderSubmit.status, 403);
    assert.equal(uploadListing().length, uploadsBefore);

    const teacherSubmit = await api(`/api/assignments/${assignment1.id}/submit`, {
        method: 'POST',
        session: t1.session,
        form: makeForm({}, { field: 'file', name: 'teacher.txt', content: 'teacher' })
    });
    assert.equal(teacherSubmit.status, 403);

    const missingAssignmentSubmit = await api('/api/assignments/999999999/submit', {
        method: 'POST',
        session: s1.session,
        form: makeForm({}, { field: 'file', name: 'missing.txt', content: 'missing' })
    });
    assert.equal(missingAssignmentSubmit.status, 404);

    const ownSubmit = await api(`/api/assignments/${assignment1.id}/submit`, {
        method: 'POST',
        session: s1.session,
        form: makeForm({}, { field: 'file', name: 'student1.txt', content: 'student answer' })
    });
    assert.equal(ownSubmit.status, 200, JSON.stringify(ownSubmit.data));
    trackUpload(ownSubmit.data.submission?.file_url);

    const course2Submit = await api(`/api/assignments/${assignment2.id}/submit`, {
        method: 'POST',
        session: s2.session,
        form: makeForm({}, { field: 'file', name: 'student2.txt', content: 'student two answer' })
    });
    assert.equal(course2Submit.status, 200, JSON.stringify(course2Submit.data));
    trackUpload(course2Submit.data.submission?.file_url);

    // Оцінювання: лише власник/адмін, валідація цілі/оцінки/зарахування
    const gradeForeign = await api(`/api/assignments/${assignment1.id}/grade`, {
        method: 'POST',
        session: t2.session,
        json: { student_id: s1.id, score: 50, feedback: 'foreign' }
    });
    assert.equal(gradeForeign.status, 403);

    const gradeMissingAssignment = await api('/api/assignments/999999999/grade', {
        method: 'POST',
        session: t1.session,
        json: { student_id: s1.id, score: 50, feedback: 'missing' }
    });
    assert.equal(gradeMissingAssignment.status, 404);

    const gradeBadScore = await api(`/api/assignments/${assignment1.id}/grade`, {
        method: 'POST',
        session: t1.session,
        json: { student_id: s1.id, score: 150, feedback: 'bad' }
    });
    assert.equal(gradeBadScore.status, 400);

    const gradeMissingStudent = await api(`/api/assignments/${assignment1.id}/grade`, {
        method: 'POST',
        session: t1.session,
        json: { student_id: 999999999, score: 80, feedback: 'missing student' }
    });
    assert.equal(gradeMissingStudent.status, 404);

    const gradeNotEnrolled = await api(`/api/assignments/${assignment1.id}/grade`, {
        method: 'POST',
        session: t1.session,
        json: { student_id: s2.id, score: 80, feedback: 'not enrolled' }
    });
    assert.equal(gradeNotEnrolled.status, 400);

    const ownGrade = await api(`/api/assignments/${assignment1.id}/grade`, {
        method: 'POST',
        session: t1.session,
        json: { student_id: s1.id, score: 85, feedback: 'Good' }
    });
    assert.equal(ownGrade.status, 201, JSON.stringify(ownGrade.data));

    const duplicateGrade = await api(`/api/assignments/${assignment1.id}/grade`, {
        method: 'POST',
        session: t1.session,
        json: { student_id: s1.id, score: 90, feedback: 'Again' }
    });
    assert.equal(duplicateGrade.status, 400);

    // Коментарі: власник/адмін або зарахований студент
    const commentOutsider = await api(`/api/assignments/${assignment1.id}/comments`, {
        method: 'POST',
        session: s2.session,
        json: { text: 'Outsider comment' }
    });
    assert.equal(commentOutsider.status, 403);

    const commentForeignTeacher = await api(`/api/assignments/${assignment1.id}/comments`, {
        method: 'POST',
        session: t2.session,
        json: { text: 'Foreign teacher comment' }
    });
    assert.equal(commentForeignTeacher.status, 403);

    const commentMissingAssignment = await api('/api/assignments/999999999/comments', {
        method: 'POST',
        session: s1.session,
        json: { text: 'Missing assignment comment' }
    });
    assert.equal(commentMissingAssignment.status, 404);

    const commentEmpty = await api(`/api/assignments/${assignment1.id}/comments`, {
        method: 'POST',
        session: s1.session,
        json: { text: '   ' }
    });
    assert.equal(commentEmpty.status, 400);

    const commentStudent = await api(`/api/assignments/${assignment1.id}/comments`, {
        method: 'POST',
        session: s1.session,
        json: { text: 'ITest student comment' }
    });
    assert.equal(commentStudent.status, 201, JSON.stringify(commentStudent.data));
    assert.equal(commentStudent.data.comment.user_name, s1.name);

    const commentTeacher = await api(`/api/assignments/${assignment1.id}/comments`, {
        method: 'POST',
        session: t1.session,
        json: { text: 'ITest teacher comment' }
    });
    assert.equal(commentTeacher.status, 201, JSON.stringify(commentTeacher.data));

    // Власні здані роботи студента: лише свої дані
    const mySubsS1 = await api(`/api/users/my-submissions?courseId=${course1.id}`, { session: s1.session });
    assert.equal(mySubsS1.status, 200);
    assert.ok(mySubsS1.data.length >= 1);
    assert.ok(mySubsS1.data.every((row) => row.student_id === s1.id));
    assert.ok(mySubsS1.data.some((row) => row.assignment_id === assignment1.id && row.score === 85));

    const mySubsS2Course1 = await api(`/api/users/my-submissions?courseId=${course1.id}`, { session: s2.session });
    assert.equal(mySubsS2Course1.status, 200);
    assert.deepEqual(mySubsS2Course1.data, []);

    const mySubsS2All = await api('/api/users/my-submissions', { session: s2.session });
    assert.equal(mySubsS2All.status, 200);
    assert.ok(mySubsS2All.data.length >= 1);
    assert.ok(mySubsS2All.data.every((row) => row.student_id === s2.id));

    const mySubsBadCourse = await api('/api/users/my-submissions?courseId=abc', { session: s1.session });
    assert.equal(mySubsBadCourse.status, 400);

    // Сертифікат: лише зарахований студент існуючого курсу
    const certNotEnrolled = await api(`/api/courses/${course1.id}/certificate`, { session: s2.session });
    assert.equal(certNotEnrolled.status, 403);

    const certTeacher = await api(`/api/courses/${course1.id}/certificate`, { session: t1.session });
    assert.equal(certTeacher.status, 403);

    const certMissingCourse = await api('/api/courses/999999999/certificate', { session: s1.session });
    assert.equal(certMissingCourse.status, 404);
});

test('T2.2: створення тесту — валідація, власність, атомарність', async () => {
    const foreignCreate = await api(`/api/quizzes/course/${course1.id}`, {
        method: 'POST',
        session: t2.session,
        json: { title: 'Foreign quiz', description: '', questions: [{ question_text: 'Q', options: ['A', 'B'], correct_option_index: 0 }] }
    });
    assert.equal(foreignCreate.status, 403);

    const studentCreate = await api(`/api/quizzes/course/${course1.id}`, {
        method: 'POST',
        session: s1.session,
        json: { title: 'Student quiz', description: '', questions: [{ question_text: 'Q', options: ['A', 'B'], correct_option_index: 0 }] }
    });
    assert.equal(studentCreate.status, 403);

    const missingCourse = await api('/api/quizzes/course/999999999', {
        method: 'POST',
        session: t1.session,
        json: { title: 'Missing course quiz', description: '', questions: [{ question_text: 'Q', options: ['A', 'B'], correct_option_index: 0 }] }
    });
    assert.equal(missingCourse.status, 404);

    const countBefore = await db.query('SELECT COUNT(*)::int AS count FROM quizzes WHERE course_id = $1', [course1.id]);

    const emptyQuestions = await api(`/api/quizzes/course/${course1.id}`, {
        method: 'POST',
        session: t1.session,
        json: { title: 'Empty quiz', description: '', questions: [] }
    });
    assert.equal(emptyQuestions.status, 400);

    const badPayloads = [
        { title: '', description: '', questions: [{ question_text: 'Q', options: ['A', 'B'], correct_option_index: 0 }] },
        { title: 'Bad options', description: '', questions: [{ question_text: 'Q', options: ['A'], correct_option_index: 0 }] },
        { title: 'Empty question', description: '', questions: [{ question_text: '   ', options: ['A', 'B'], correct_option_index: 0 }] },
        { title: 'Empty option', description: '', questions: [{ question_text: 'Q', options: ['A', '  '], correct_option_index: 0 }] },
        { title: 'Bad correct index', description: '', questions: [{ question_text: 'Q', options: ['A', 'B'], correct_option_index: 2 }] },
        {
            title: 'Partial invalid',
            description: '',
            questions: [
                { question_text: 'Valid', options: ['A', 'B'], correct_option_index: 1 },
                { question_text: 'Invalid', options: [], correct_option_index: 0 }
            ]
        }
    ];
    for (const payload of badPayloads) {
        const res = await api(`/api/quizzes/course/${course1.id}`, {
            method: 'POST',
            session: t1.session,
            json: payload
        });
        assert.equal(res.status, 400, `payload ${payload.title}`);
    }

    const countAfterInvalid = await db.query('SELECT COUNT(*)::int AS count FROM quizzes WHERE course_id = $1', [course1.id]);
    assert.equal(countAfterInvalid.rows[0].count, countBefore.rows[0].count);

    const create = await api(`/api/quizzes/course/${course1.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'ITest Quiz',
            description: 'Quiz description',
            questions: [
                { question_text: '2+2?', options: ['3', '4'], correct_option_index: 1 },
                { question_text: 'Capital of Ukraine?', options: ['Kyiv', 'Lviv', 'Odesa'], correct_option_index: 0 }
            ]
        }
    });
    assert.equal(create.status, 201, JSON.stringify(create.data));
    quiz1 = create.data.quizId;
    assert.ok(quiz1);

    const dbCounts = await db.query(`
        SELECT
            (SELECT COUNT(*)::int FROM questions WHERE quiz_id = $1) AS questions,
            (SELECT COUNT(*)::int FROM answers a JOIN questions q ON q.id = a.question_id WHERE q.quiz_id = $1) AS answers,
            (SELECT COUNT(*)::int FROM answers a JOIN questions q ON q.id = a.question_id WHERE q.quiz_id = $1 AND a.is_correct) AS correct
    `, [quiz1]);
    assert.deepEqual(dbCounts.rows[0], { questions: 2, answers: 5, correct: 2 });

    const adminCreate = await api(`/api/quizzes/course/${course1.id}`, {
        method: 'POST',
        session: adminSession,
        json: {
            title: 'ITest Admin Quiz',
            description: '',
            questions: [{ question_text: 'Admin question', options: ['Yes', 'No'], correct_option_index: 0 }]
        }
    });
    assert.equal(adminCreate.status, 201, JSON.stringify(adminCreate.data));
});

test('T2.2: отримання тесту, здача, оцінювання, заборона повторів і гонки', async () => {
    const quizRes = await api(`/api/quizzes/${quiz1}`, { session: s1.session });
    assert.equal(quizRes.status, 200);
    quiz1Questions = quizRes.data.questions;
    assert.equal(quiz1Questions.length, 2);
    for (const question of quiz1Questions) {
        for (const option of question.options) {
            assert.equal(Object.prototype.hasOwnProperty.call(option, 'is_correct'), false);
        }
    }

    const unenrolledGet = await api(`/api/quizzes/${quiz1}`, { session: s2.session });
    assert.equal(unenrolledGet.status, 403);

    const missingQuiz = await api('/api/quizzes/999999999', { session: s1.session });
    assert.equal(missingQuiz.status, 404);

    const q1 = quiz1Questions.find((q) => q.question_text === '2+2?');
    const q2 = quiz1Questions.find((q) => q.question_text === 'Capital of Ukraine?');
    const q1Correct = q1.options.find((o) => o.answer_text === '4').id;
    const q1Wrong = q1.options.find((o) => o.answer_text === '3').id;
    const q2Correct = q2.options.find((o) => o.answer_text === 'Kyiv').id;
    const q2Wrong = q2.options.find((o) => o.answer_text === 'Lviv').id;

    quiz1Answers = {
        [q1.id]: q1Correct,
        [q2.id]: q2Correct
    };

    const teacherSubmit = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: t1.session,
        json: { answers: quiz1Answers }
    });
    assert.equal(teacherSubmit.status, 403);

    const unenrolledSubmit = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: s2.session,
        json: { answers: quiz1Answers }
    });
    assert.equal(unenrolledSubmit.status, 403);

    const missingSubmit = await api('/api/quizzes/999999999/submit', {
        method: 'POST',
        session: s1.session,
        json: { answers: quiz1Answers }
    });
    assert.equal(missingSubmit.status, 404);

    const invalidSubmissions = [
        { answers: { [q1.id]: q1Correct } },
        { answers: { ...quiz1Answers, 999999999: q1Correct } },
        { answers: { [q1.id]: q2Correct, [q2.id]: q1Correct } },
        { answers: { [q1.id]: q1Correct, [q2.id]: q1Correct } },
        { answers: { [q1.id]: 'abc', [q2.id]: q2Correct } },
        { answers: [q1Correct, q2Correct] },
        { answers: null }
    ];
    for (const payload of invalidSubmissions) {
        const res = await api(`/api/quizzes/${quiz1}/submit`, {
            method: 'POST',
            session: s1.session,
            json: payload
        });
        assert.equal(res.status, 400, `invalid submit ${JSON.stringify(payload)}`);
    }

    const partial = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: s3.session,
        json: { answers: { [q1.id]: q1Correct, [q2.id]: q2Wrong } }
    });
    assert.equal(partial.status, 200, JSON.stringify(partial.data));
    assert.equal(partial.data.score, 50);

    const zero = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: s4.session,
        json: { answers: { [q1.id]: q1Wrong, [q2.id]: q2Wrong } }
    });
    assert.equal(zero.status, 200, JSON.stringify(zero.data));
    assert.equal(zero.data.score, 0);

    const full = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: s1.session,
        json: { answers: quiz1Answers }
    });
    assert.equal(full.status, 200, JSON.stringify(full.data));
    assert.equal(full.data.score, 100);

    const repeat = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: s1.session,
        json: { answers: quiz1Answers }
    });
    assert.equal(repeat.status, 400);

    // Гонка двох одночасних здач одним студентом: один 200, один 400, один запис
    const raceResults = await Promise.all([
        api(`/api/quizzes/${quiz1}/submit`, { method: 'POST', session: s5.session, json: { answers: quiz1Answers } }),
        api(`/api/quizzes/${quiz1}/submit`, { method: 'POST', session: s5.session, json: { answers: quiz1Answers } })
    ]);
    assert.deepEqual(raceResults.map((r) => r.status).sort((a, b) => a - b), [200, 400]);

    const dbResults = await db.query('SELECT student_id, score FROM quiz_results WHERE quiz_id = $1 ORDER BY student_id', [quiz1]);
    const byStudent = new Map(dbResults.rows.map((row) => [row.student_id, row.score]));
    assert.equal(byStudent.get(s1.id), 100);
    assert.equal(byStudent.get(s3.id), 50);
    assert.equal(byStudent.get(s4.id), 0);
    assert.equal(byStudent.get(s5.id), 100);
    assert.equal(dbResults.rows.filter((row) => row.student_id === s1.id).length, 1);
    assert.equal(dbResults.rows.filter((row) => row.student_id === s5.id).length, 1);
    assert.ok(dbResults.rows.every((row) => row.score >= 0 && row.score <= 100));

    // Тест без питань (legacy-запис у БД) не можна здати з 500
    const legacy = await db.query(
        "INSERT INTO quizzes (course_id, title, description) VALUES ($1, 'ITest Legacy Empty', '') RETURNING id",
        [course1.id]
    );
    const legacySubmit = await api(`/api/quizzes/${legacy.rows[0].id}/submit`, {
        method: 'POST',
        session: s1.session,
        json: { answers: {} }
    });
    assert.equal(legacySubmit.status, 400);

    // Результати тестів: лише власник курсу/адмін
    const resultsOwner = await api(`/api/quizzes/${quiz1}/results`, { session: t1.session });
    assert.equal(resultsOwner.status, 200);
    assert.ok(resultsOwner.data.some((row) => row.email === s1.email && row.score === 100));

    const resultsForeign = await api(`/api/quizzes/${quiz1}/results`, { session: t2.session });
    assert.equal(resultsForeign.status, 403);

    const resultsStudent = await api(`/api/quizzes/${quiz1}/results`, { session: s1.session });
    assert.equal(resultsStudent.status, 403);

    const resultsAdmin = await api(`/api/quizzes/${quiz1}/results`, { session: adminSession });
    assert.equal(resultsAdmin.status, 200);

    const resultsMissing = await api('/api/quizzes/999999999/results', { session: t1.session });
    assert.equal(resultsMissing.status, 404);
});

test('T2.4: withTransaction, ROLLBACK і обробка помилки idle-клієнта пулу', async () => {
    assert.equal(typeof db.withTransaction, 'function');
    assert.equal(typeof db.pool.connect, 'function');
    assert.ok(db.pool.listenerCount('error') > 0);

    // Симуляція помилки idle-клієнта не повинна валити процес
    let errorLogged = false;
    const originalConsoleError = console.error;
    console.error = (...args) => {
        errorLogged = true;
        originalConsoleError(...args);
    };
    try {
        db.pool.emit('error', new Error('simulated idle client error'));
    } finally {
        console.error = originalConsoleError;
    }
    assert.equal(errorLogged, true);

    const beforeCounts = await db.query(`
        SELECT
            (SELECT COUNT(*)::int FROM quizzes WHERE course_id = $1) AS quizzes,
            (SELECT COUNT(*)::int FROM questions q JOIN quizzes z ON z.id = q.quiz_id WHERE z.course_id = $1) AS questions,
            (SELECT COUNT(*)::int FROM answers a JOIN questions q ON q.id = a.question_id JOIN quizzes z ON z.id = q.quiz_id WHERE z.course_id = $1) AS answers
    `, [course2.id]);

    await assert.rejects(
        db.withTransaction(async (client) => {
            const quizRes = await client.query(
                'INSERT INTO quizzes (course_id, title, description) VALUES ($1, $2, $3) RETURNING id',
                [course2.id, 'ITest Rollback Quiz', 'Must disappear']
            );
            const questionRes = await client.query(
                'INSERT INTO questions (quiz_id, question_text) VALUES ($1, $2) RETURNING id',
                [quizRes.rows[0].id, 'Rollback question']
            );
            await client.query(
                'INSERT INTO answers (question_id, answer_text, is_correct) VALUES ($1, $2, $3)',
                [questionRes.rows[0].id, 'Rollback answer', true]
            );
            throw new Error('forced failure inside quiz creation');
        }),
        /forced failure inside quiz creation/
    );

    const afterCounts = await db.query(`
        SELECT
            (SELECT COUNT(*)::int FROM quizzes WHERE course_id = $1) AS quizzes,
            (SELECT COUNT(*)::int FROM questions q JOIN quizzes z ON z.id = q.quiz_id WHERE z.course_id = $1) AS questions,
            (SELECT COUNT(*)::int FROM answers a JOIN questions q ON q.id = a.question_id JOIN quizzes z ON z.id = q.quiz_id WHERE z.course_id = $1) AS answers
    `, [course2.id]);
    assert.deepEqual(afterCounts.rows[0], beforeCounts.rows[0]);

    const rollbackQuiz = await db.query("SELECT id FROM quizzes WHERE title = 'ITest Rollback Quiz'");
    assert.equal(rollbackQuiz.rows.length, 0);
    const rollbackQuestion = await db.query("SELECT id FROM questions WHERE question_text = 'Rollback question'");
    assert.equal(rollbackQuestion.rows.length, 0);

    // Пул і надалі працює (клієнт коректно звільнено після ROLLBACK)
    const alive = await db.query('SELECT 1 AS ok');
    assert.equal(alive.rows[0].ok, 1);
});

test('T2.5: оновлення профілю, валідація, унікальність email і захист від масового присвоєння', async () => {
    const original = await registerUser('profile', 'ITest Profile User', 'student');
    const session = await loginUser(original);
    const newName = 'ITest Profile Updated';
    const newEmail = makeEmail('profile.updated');

    const unauth = await api('/api/users/profile', {
        method: 'PUT',
        json: { name: 'ITest No Auth' }
    });
    assert.equal(unauth.status, 401);

    const updated = await api('/api/users/profile', {
        method: 'PUT',
        session,
        json: { name: `  ${newName}  `, email: ` ${newEmail} ` }
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.data));
    assert.equal(updated.data.message, 'Профіль успішно оновлено!');
    assert.equal(updated.data.user.id, original.id);
    assert.equal(updated.data.user.name, newName);
    assert.equal(updated.data.user.email, newEmail);
    assert.equal(updated.data.user.role, 'student');
    assert.equal(Object.prototype.hasOwnProperty.call(updated.data.user, 'password_hash'), false);

    const dbAfterUpdate = await db.query(
        'SELECT name, email, role, password_hash, avatar_url FROM users WHERE id = $1',
        [original.id]
    );
    assert.equal(dbAfterUpdate.rows[0].name, newName);
    assert.equal(dbAfterUpdate.rows[0].email, newEmail);
    assert.equal(dbAfterUpdate.rows[0].role, 'student');
    assert.equal(dbAfterUpdate.rows[0].avatar_url, null);
    const hashBefore = dbAfterUpdate.rows[0].password_hash;

    // Зайві поля не змінюють роль, id, пароль чи аватар
    const massAssignment = await api('/api/users/profile', {
        method: 'PUT',
        session,
        json: {
            name: 'ITest Still Student',
            role: 'admin',
            id: 1,
            password_hash: 'hacked-hash',
            avatar_url: '/uploads/hacked.png'
        }
    });
    assert.equal(massAssignment.status, 200, JSON.stringify(massAssignment.data));
    assert.equal(massAssignment.data.user.id, original.id);
    assert.equal(massAssignment.data.user.role, 'student');

    const dbAfterMass = await db.query(
        'SELECT name, email, role, password_hash, avatar_url FROM users WHERE id = $1',
        [original.id]
    );
    assert.equal(dbAfterMass.rows[0].name, 'ITest Still Student');
    assert.equal(dbAfterMass.rows[0].email, newEmail);
    assert.equal(dbAfterMass.rows[0].role, 'student');
    assert.equal(dbAfterMass.rows[0].password_hash, hashBefore);
    assert.equal(dbAfterMass.rows[0].avatar_url, null);

    // Лише зайві поля -> 400, змін немає
    const onlyExtras = await api('/api/users/profile', {
        method: 'PUT',
        session,
        json: { role: 'admin' }
    });
    assert.equal(onlyExtras.status, 400);

    const invalidPayloads = [
        { name: 'A' },
        { name: '   ' },
        { name: 'x'.repeat(51) },
        { name: 12345 },
        { email: 'not-an-email' },
        { email: 12345 },
        { email: `${'x'.repeat(250)}@example.test` },
        { name: null }
    ];
    for (const payload of invalidPayloads) {
        const res = await api('/api/users/profile', { method: 'PUT', session, json: payload });
        assert.equal(res.status, 400, `payload ${JSON.stringify(payload)}`);
    }

    const duplicateEmail = await api('/api/users/profile', {
        method: 'PUT',
        session,
        json: { email: s1.email }
    });
    assert.equal(duplicateEmail.status, 400);
    assert.match(duplicateEmail.data.error, /email/i);

    const dbAfterInvalid = await db.query('SELECT name, email, role FROM users WHERE id = $1', [original.id]);
    assert.deepEqual(dbAfterInvalid.rows[0], {
        name: 'ITest Still Student',
        email: newEmail,
        role: 'student'
    });

    // Пароль не змінився — вхід із новим email працює
    const loginNewEmail = await api('/api/auth/login', {
        method: 'POST',
        json: { email: newEmail, password: PASSWORD }
    });
    assert.equal(loginNewEmail.status, 200);

    // Оновлення лише імені зберігає email
    const nameOnly = await api('/api/users/profile', {
        method: 'PUT',
        session,
        json: { name: 'ITest Name Only' }
    });
    assert.equal(nameOnly.status, 200, JSON.stringify(nameOnly.data));
    assert.equal(nameOnly.data.user.name, 'ITest Name Only');
    assert.equal(nameOnly.data.user.email, newEmail);

    // Оновлення лише email зберігає ім'я
    const finalEmail = makeEmail('profile.final');
    const emailOnly = await api('/api/users/profile', {
        method: 'PUT',
        session,
        json: { email: finalEmail }
    });
    assert.equal(emailOnly.status, 200, JSON.stringify(emailOnly.data));
    assert.equal(emailOnly.data.user.name, 'ITest Name Only');
    assert.equal(emailOnly.data.user.email, finalEmail);
});

test('T2.6: сповіщення про коментар містить ім’я автора з БД', async () => {
    const notificationsRes = await api('/api/notifications', { session: t1.session });
    assert.equal(notificationsRes.status, 200);
    const commentNotif = notificationsRes.data.find(
        (n) => n.type === 'comment' && n.message.includes('ITest Assignment 1')
    );
    assert.ok(commentNotif, 'сповіщення про коментар має існувати');
    assert.equal(
        commentNotif.message,
        `Новий коментар від ${s1.name} до завдання "ITest Assignment 1"`
    );
    assert.equal(commentNotif.message.includes('undefined'), false);
    assert.equal(commentNotif.link, `/course/${course1.id}`);

    const dbNotif = await db.query(
        `SELECT message FROM notifications
         WHERE user_id = $1 AND type = 'comment'
         ORDER BY id DESC LIMIT 1`,
        [t1.id]
    );
    assert.equal(dbNotif.rows[0].message, commentNotif.message);

    // Жодне сповіщення тестових користувачів не містить undefined/порожній текст
    const broken = await db.query(`
        SELECT n.id, n.message
        FROM notifications n
        JOIN users u ON u.id = n.user_id
        WHERE u.email LIKE 'itest.%@example.test'
          AND (n.message ILIKE '%undefined%' OR btrim(n.message) = '')
    `);
    assert.deepEqual(broken.rows, []);
});

test('T2.7: єдиний прогрес, дати оцінок і межа дня для дедлайнів (UTC/Київ)', async () => {
    // s2 зарахований у course2 і здав assignment2 без оцінки: це не завершене завдання
    const progressS2 = await api('/api/users/my-progress', { session: s2.session });
    assert.equal(progressS2.status, 200);
    const rowS2 = progressS2.data.find((row) => Number(row.course_id) === course2.id);
    assert.ok(rowS2, 'має бути рядок прогресу course2');
    assert.equal(rowS2.total_tasks, 1);
    assert.equal(rowS2.completed_tasks, 0);
    assert.equal(rowS2.progress_percentage, 0);
    assert.equal(rowS2.is_complete, false);

    const certS2 = await api(`/api/courses/${course2.id}/certificate`, { session: s2.session });
    assert.equal(certS2.status, 403);

    // course1: 2 завдання + 3 тести (включно з legacy-тестом без питань);
    // s1 має 1 оцінене завдання + 1 пройдений тест
    const progressS1 = await api('/api/users/my-progress', { session: s1.session });
    assert.equal(progressS1.status, 200);
    const rowS1 = progressS1.data.find((row) => Number(row.course_id) === course1.id);
    assert.ok(rowS1);
    assert.equal(rowS1.total_tasks, 5);
    assert.equal(rowS1.completed_tasks, 2);
    assert.equal(rowS1.total_assignments, 2);
    assert.equal(rowS1.completed_assignments, 1);
    assert.equal(rowS1.total_quizzes, 3);
    assert.equal(rowS1.completed_quizzes, 1);
    assert.equal(rowS1.progress_percentage, 40);
    assert.equal(rowS1.progress_percentage, calculateProgressPercentage(2, 5));
    assert.equal(rowS1.is_complete, false);

    const directProgress = await getStudentProgress(db, s1.id, course1.id);
    assert.deepEqual(directProgress, rowS1);

    // Сертифікат недоступний, доки курс не завершено
    const certS1 = await api(`/api/courses/${course1.id}/certificate`, { session: s1.session });
    assert.equal(certS1.status, 403);

    // Дати в журналі оцінок: для завдання — дата оцінки, не due_date; для тесту — completed_at
    const gradesRes = await api('/api/users/my-grades', { session: s1.session });
    assert.equal(gradesRes.status, 200);
    const assignmentGrade = gradesRes.data.find(
        (row) => row.type === 'assignment' && row.item_title === 'ITest Assignment 1'
    );
    const quizGrade = gradesRes.data.find(
        (row) => row.type === 'quiz' && row.item_title === 'ITest Quiz'
    );
    assert.ok(assignmentGrade);
    assert.ok(quizGrade);

    const dbGrade = await db.query(
        'SELECT created_at FROM grades WHERE assignment_id = $1 AND student_id = $2',
        [assignment1.id, s1.id]
    );
    const dbQuiz = await db.query(
        'SELECT completed_at FROM quiz_results WHERE quiz_id = $1 AND student_id = $2',
        [quiz1, s1.id]
    );
    assert.equal(
        new Date(assignmentGrade.created_at).getTime(),
        new Date(dbGrade.rows[0].created_at).getTime()
    );
    assert.equal(
        new Date(quizGrade.created_at).getTime(),
        new Date(dbQuiz.rows[0].completed_at).getTime()
    );
    assert.notEqual(String(assignmentGrade.created_at).slice(0, 10), '2027-12-31');

    // Межа дня для my-deadlines: сьогодні (Київ) включається, вчора — ні
    const todayKyiv = getDateInTimeZone(new Date(), APP_TIME_ZONE);
    const yesterdayKyiv = addDaysToDateString(todayKyiv, -1);

    const dueToday = await api(`/api/courses/${course2.id}/assignments`, {
        method: 'POST',
        session: t2.session,
        form: makeForm({ title: 'ITest Due Today', description: 'today', due_date: todayKyiv })
    });
    assert.equal(dueToday.status, 201, JSON.stringify(dueToday.data));
    assert.equal(dueToday.data.assignment.due_date, todayKyiv);

    const dueYesterday = await api(`/api/courses/${course2.id}/assignments`, {
        method: 'POST',
        session: t2.session,
        form: makeForm({ title: 'ITest Due Yesterday', description: 'past', due_date: yesterdayKyiv })
    });
    assert.equal(dueYesterday.status, 201, JSON.stringify(dueYesterday.data));
    assert.equal(dueYesterday.data.assignment.due_date, yesterdayKyiv);

    const deadlinesRes = await api('/api/users/my-deadlines', { session: s2.session });
    assert.equal(deadlinesRes.status, 200);
    const todayDeadline = deadlinesRes.data.find((d) => d.id === dueToday.data.assignment.id);
    assert.ok(todayDeadline, 'дедлайн на сьогодні має бути у списку');
    assert.equal(todayDeadline.due_date, todayKyiv);
    assert.equal(
        deadlinesRes.data.some((d) => d.id === dueYesterday.data.assignment.id),
        false
    );

    const listAssignments = await api(`/api/courses/${course2.id}/assignments`, { session: s2.session });
    assert.equal(listAssignments.status, 200);
    for (const assignment of listAssignments.data) {
        if (assignment.id === dueToday.data.assignment.id || assignment.id === dueYesterday.data.assignment.id) {
            assert.equal(typeof assignment.due_date, 'string');
            assert.match(assignment.due_date, /^\d{4}-\d{2}-\d{2}$/);
        }
    }

    // Серверне визначення «сьогодні» в Europe/Kyiv (зима UTC+2, літо UTC+3)
    assert.equal(
        getDateInTimeZone(new Date('2027-12-31T21:59:59Z'), APP_TIME_ZONE),
        '2027-12-31'
    );
    assert.equal(
        getDateInTimeZone(new Date('2027-12-31T22:00:00Z'), APP_TIME_ZONE),
        '2028-01-01'
    );
    assert.equal(
        getDateInTimeZone(new Date('2027-07-31T20:59:59Z'), APP_TIME_ZONE),
        '2027-07-31'
    );
    assert.equal(
        getDateInTimeZone(new Date('2027-07-31T21:00:00Z'), APP_TIME_ZONE),
        '2027-08-01'
    );

    // Клієнтська логіка дедлайну: кінець дня в Europe/Kyiv, формат uk-UA
    const webDateUrl = pathToFileURL(
        path.join(__dirname, '..', '..', 'web', 'src', 'utils', 'date.js')
    ).href;
    const webDate = await import(webDateUrl);

    assert.equal(webDate.formatDateOnly('2027-12-31'), '31.12.2027');
    assert.equal(webDate.formatDateOnly('2027-02-30'), '');
    assert.deepEqual(webDate.getDeadlineInfo(null), {
        hasDeadline: false,
        isOverdue: false,
        daysLeft: null
    });

    // Зима: 31.12.2027 23:59:59.999 за Києвом = 21:59:59.999Z
    assert.equal(
        webDate.getDeadlineInfo('2027-12-31', new Date('2027-12-31T21:59:59.000Z')).isOverdue,
        false
    );
    assert.equal(
        webDate.getDeadlineInfo('2027-12-31', new Date('2027-12-31T22:00:00.000Z')).isOverdue,
        true
    );

    // Літо: 31.07.2027 23:59:59.999 за Києвом = 20:59:59.999Z
    assert.equal(
        webDate.getDeadlineInfo('2027-07-31', new Date('2027-07-31T20:59:59.000Z')).isOverdue,
        false
    );
    assert.equal(
        webDate.getDeadlineInfo('2027-07-31', new Date('2027-07-31T21:00:00.000Z')).isOverdue,
        true
    );

    // Календарні дні, що залишились (12:00 за Києвом 27.12.2027)
    const referenceNow = new Date('2027-12-27T10:00:00.000Z');
    assert.equal(webDate.getDeadlineInfo('2027-12-31', referenceNow).daysLeft, 4);
    assert.equal(webDate.getDeadlineInfo('2027-12-28', referenceNow).daysLeft, 1);
    assert.equal(webDate.getDeadlineInfo('2027-12-27', referenceNow).daysLeft, 0);
    assert.equal(webDate.getDeadlineInfo('2027-12-27', referenceNow).isOverdue, false);
});

test('T2.8: політика адміністратора узгоджена між API та UI-сценаріями', async () => {
    // Адмін створює власний курс (кнопка «Новий курс» доступна для admin)
    const adminCourseRes = await api('/api/courses', {
        method: 'POST',
        session: adminSession,
        json: { title: `ITest Admin Course ${stamp}`, description: 'Admin course' }
    });
    assert.equal(adminCourseRes.status, 201, JSON.stringify(adminCourseRes.data));
    assert.equal(adminCourseRes.data.course.teacher_id, admin.id);

    // Адмін коментує чужий курс (canManage для admin)
    const adminComment = await api(`/api/assignments/${assignment1.id}/comments`, {
        method: 'POST',
        session: adminSession,
        json: { text: 'ITest admin comment' }
    });
    assert.equal(adminComment.status, 201, JSON.stringify(adminComment.data));
    assert.equal(adminComment.data.comment.user_name, admin.name);

    // Адмін оцінює роботу в чужому курсі (submissions/grade доступні admin)
    const adminGrade = await api(`/api/assignments/${assignment2.id}/grade`, {
        method: 'POST',
        session: adminSession,
        json: { student_id: s2.id, score: 70, feedback: 'Admin graded' }
    });
    assert.equal(adminGrade.status, 201, JSON.stringify(adminGrade.data));

    // Студентські дії для адміна закриті, але й не показуються в UI
    const adminSubmit = await api(`/api/quizzes/${quiz1}/submit`, {
        method: 'POST',
        session: adminSession,
        json: { answers: quiz1Answers }
    });
    assert.equal(adminSubmit.status, 403);

    // Викладач-не-власник і студент не отримують адмін-доступ
    const teacherAdmin = await api('/api/admin/users', { session: t1.session });
    assert.equal(teacherAdmin.status, 403);
    const studentAdmin = await api('/api/admin/users', { session: s1.session });
    assert.equal(studentAdmin.status, 403);
    const foreignStudents = await api(`/api/courses/${course1.id}/students`, { session: t2.session });
    assert.equal(foreignStudents.status, 403);
    const studentCreateCourse = await api('/api/courses', {
        method: 'POST',
        session: s1.session,
        json: { title: 'ITest Student Course', description: 'no' }
    });
    assert.equal(studentCreateCourse.status, 403);

    // Адмін-маршрути: валідація ролі, 404, захист адмінів
    const adminList = await api('/api/admin/users', { session: adminSession });
    assert.equal(adminList.status, 200);
    assert.ok(adminList.data.some((u) => u.id === admin.id));

    const tmp = await registerUser('roletarget', 'ITest Role Target', 'student');
    const invalidRole = await api(`/api/admin/users/${tmp.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'superadmin' }
    });
    assert.equal(invalidRole.status, 400);
    const missingRole = await api(`/api/admin/users/${tmp.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: {}
    });
    assert.equal(missingRole.status, 400);
    const unchangedRole = await db.query('SELECT role FROM users WHERE id = $1', [tmp.id]);
    assert.equal(unchangedRole.rows[0].role, 'student');

    const missingUser = await api('/api/admin/users/999999999/role', {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(missingUser.status, 404);
    const badId = await api('/api/admin/users/not-a-number/role', {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(badId.status, 404);

    const validRole = await api(`/api/admin/users/${tmp.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(validRole.status, 200, JSON.stringify(validRole.data));
    assert.equal(validRole.data.user.role, 'teacher');

    const deleteAdmin = await api(`/api/admin/users/${admin.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteAdmin.status, 403);

    const deleteTemp = await api(`/api/admin/users/${tmp.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteTemp.status, 200);
    const tempGone = await db.query('SELECT id FROM users WHERE id = $1', [tmp.id]);
    assert.equal(tempGone.rows.length, 0);
});
