'use strict';

/**
 * Інтеграційні тести T2.1–T4.1.
 *
 * Запускають Express-застосунок у процесі на випадковому порту. `npm test`
 * створює ізольовану тестову БД (`<name>_test`), застосовує міграції та видаляє
 * її після прогону; dev/prod база з apps/api/.env не використовується.
 * Тестові дані мають email-префікс itest. і додатково прибираються у after().
 *
 * Листи під час тестів ніколи не надсилаються реальним SMTP: SMTP_HOST
 * прибирається для процесу, а доставка перевіряється через тестовий транспорт.
 *
 * Команда: npm run test:api (або npm test у apps/api).
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

process.env.NODE_ENV = 'test';
delete process.env.SMTP_HOST;

const app = require('../app');
const db = require('../config/db');
const mailer = require('../config/mailer');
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

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function fetchCsrfToken(session) {
    const headers = {};
    if (session && session.cookieHeader()) {
        headers.Cookie = session.cookieHeader();
    }
    const response = await fetch(`${baseUrl}/api/auth/csrf`, {
        headers,
        signal: AbortSignal.timeout(20000)
    });
    if (session) session.absorb(response);
    return session ? session.cookies.get('csrf_token') : null;
}

async function csrfHeaders(extra = {}) {
    const jar = new Session();
    const token = await fetchCsrfToken(jar);
    return {
        ...extra,
        Cookie: `csrf_token=${token}`,
        'X-CSRF-Token': token
    };
}

async function api(pathname, options = {}) {
    const { method = 'GET', session, json, form } = options;
    const headers = {};
    const jar = session || new Session();
    const unsafe = !SAFE_METHODS.has(String(method).toUpperCase());
    if (unsafe) {
        let token = jar.cookies.get('csrf_token');
        if (!token) token = await fetchCsrfToken(jar);
        headers['X-CSRF-Token'] = token;
    }
    if (jar.cookieHeader()) {
        headers.Cookie = jar.cookieHeader();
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
    jar.absorb(response);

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
        form.append(
            file.field || 'file',
            new Blob([file.content || 'test file'], { type: file.type || 'text/plain' }),
            file.name
        );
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

    await db.query("DELETE FROM admin_audit_log WHERE actor_email LIKE 'itest.%@example.test' OR details::text ILIKE '%itest.%@example.test%' OR details::text ILIKE '%ITest %'");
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
        await db.query("DELETE FROM admin_audit_log WHERE actor_email LIKE 'itest.%@example.test' OR details::text ILIKE '%itest.%@example.test%' OR details::text ILIKE '%ITest %'");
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

test('T3.1: керування ролями, захист останнього адміна й миттєве оновлення прав', async () => {
    // Адмін не може понизити або видалити самого себе
    const selfDemote = await api(`/api/admin/users/${admin.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'student' }
    });
    assert.equal(selfDemote.status, 403);
    const adminAfterSelfDemote = await db.query('SELECT role FROM users WHERE id = $1', [admin.id]);
    assert.equal(adminAfterSelfDemote.rows[0].role, 'admin');

    const selfDelete = await api(`/api/admin/users/${admin.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(selfDelete.status, 403);

    const adminCountBefore = await db.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'");
    assert.ok(adminCountBefore.rows[0].count >= 1);

    // Другий адмін: сам себе понизити не може навіть коли адмінів > 1
    const admin2 = await registerUser('admin2', 'ITest Admin Two', 'student');
    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin2.id]);
    admin2.role = 'admin';
    const admin2Session = await loginUser(admin2);

    const admin2SelfDemote = await api(`/api/admin/users/${admin2.id}/role`, {
        method: 'PUT',
        session: admin2Session,
        json: { role: 'teacher' }
    });
    assert.equal(admin2SelfDemote.status, 403);

    // Інший адмін може понизити адміна2; його стара сесія інвалідується
    const demoteAdmin2 = await api(`/api/admin/users/${admin2.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(demoteAdmin2.status, 200, JSON.stringify(demoteAdmin2.data));
    assert.equal(demoteAdmin2.data.user.role, 'teacher');

    const admin2Users = await api('/api/admin/users', { session: admin2Session });
    assert.equal(admin2Users.status, 401);
    const admin2Profile = await api('/api/users/profile', { session: admin2Session });
    assert.equal(admin2Profile.status, 401);
    const admin2Relogin = await loginUser(admin2);
    const admin2UsersAfterRelogin = await api('/api/admin/users', { session: admin2Relogin });
    assert.equal(admin2UsersAfterRelogin.status, 403);
    const admin2ProfileAfterRelogin = await api('/api/users/profile', { session: admin2Relogin });
    assert.equal(admin2ProfileAfterRelogin.status, 200);
    assert.equal(admin2ProfileAfterRelogin.data.role, 'teacher');

    // Видаляти адміністраторів не можна; некоректний id → 404
    const admin3 = await registerUser('admin3', 'ITest Admin Three', 'student');
    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin3.id]);
    const deleteOtherAdmin = await api(`/api/admin/users/${admin3.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteOtherAdmin.status, 403);
    const deleteBadId = await api('/api/admin/users/not-a-number', {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteBadId.status, 404);

    // Пониження адміна3 залишає одного адміна; останнього адміна понизити неможливо
    const demoteAdmin3 = await api(`/api/admin/users/${admin3.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(demoteAdmin3.status, 200, JSON.stringify(demoteAdmin3.data));
    const adminCountAfter = await db.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'");
    assert.equal(adminCountAfter.rows[0].count, 1);

    const lastAdminDemote = await api(`/api/admin/users/${admin.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(lastAdminDemote.status, 403);

    // Зміна ролі інвалідує стару сесію; нова сесія одразу має нові права
    const roleTarget = await registerUser('roleeffect', 'ITest Role Effect', 'student');
    const roleSession = await loginUser(roleTarget);

    const beforePromotion = await api('/api/courses', {
        method: 'POST',
        session: roleSession,
        json: { title: 'ITest Before Promotion', description: '' }
    });
    assert.equal(beforePromotion.status, 403);

    const promote = await api(`/api/admin/users/${roleTarget.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(promote.status, 200, JSON.stringify(promote.data));

    const profileAfterPromotion = await api('/api/users/profile', { session: roleSession });
    assert.equal(profileAfterPromotion.status, 401);
    const promotedSession = await loginUser(roleTarget);
    const promotedProfile = await api('/api/users/profile', { session: promotedSession });
    assert.equal(promotedProfile.status, 200);
    assert.equal(promotedProfile.data.role, 'teacher');

    const afterPromotion = await api('/api/courses', {
        method: 'POST',
        session: promotedSession,
        json: { title: `ITest Promoted Course ${stamp}`, description: '' }
    });
    assert.equal(afterPromotion.status, 201, JSON.stringify(afterPromotion.data));

    const demoteTarget = await api(`/api/admin/users/${roleTarget.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'student' }
    });
    assert.equal(demoteTarget.status, 200, JSON.stringify(demoteTarget.data));

    const afterDemotion = await api('/api/courses', {
        method: 'POST',
        session: promotedSession,
        json: { title: 'ITest After Demotion', description: '' }
    });
    assert.equal(afterDemotion.status, 401);

    const deleteRoleTarget = await api(`/api/admin/users/${roleTarget.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteRoleTarget.status, 200);

    const staleSessionProfile = await api('/api/users/profile', { session: roleSession });
    assert.equal(staleSessionProfile.status, 401);
});

test('T3.2: завантаження, заміна та видалення аватара з валідацією файлу', async () => {
    const avatarUser = await registerUser('avatar', 'ITest Avatar User', 'student');
    const avatarSession = await loginUser(avatarUser);
    const minimalPng = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64'
    );

    const unauthUpload = await api('/api/users/avatar', {
        method: 'POST',
        form: makeForm({}, { field: 'avatar', name: 'avatar.png', content: minimalPng, type: 'image/png' })
    });
    assert.equal(unauthUpload.status, 401);

    const uploadsBefore = uploadListing().length;

    const invalidFiles = [
        { name: 'notes.txt', content: 'not an image', type: 'text/plain' },
        { name: 'animated.gif', content: minimalPng, type: 'image/gif' },
        { name: 'vector.svg', content: '<svg></svg>', type: 'image/svg+xml' },
        { name: 'disguised.png', content: 'not an image', type: 'text/plain' }
    ];
    for (const file of invalidFiles) {
        const res = await api('/api/users/avatar', {
            method: 'POST',
            session: avatarSession,
            form: makeForm({}, { field: 'avatar', ...file })
        });
        assert.equal(res.status, 400, `invalid avatar ${file.name}: ${JSON.stringify(res.data)}`);
    }
    assert.equal(uploadListing().length, uploadsBefore);

    const oversized = await api('/api/users/avatar', {
        method: 'POST',
        session: avatarSession,
        form: makeForm({}, {
            field: 'avatar',
            name: 'too-big.png',
            content: Buffer.alloc(2 * 1024 * 1024 + 1, 0),
            type: 'image/png'
        })
    });
    assert.equal(oversized.status, 400);
    assert.equal(uploadListing().length, uploadsBefore);

    const uploadPng = await api('/api/users/avatar', {
        method: 'POST',
        session: avatarSession,
        form: makeForm({}, { field: 'avatar', name: 'avatar.png', content: minimalPng, type: 'image/png' })
    });
    assert.equal(uploadPng.status, 200, JSON.stringify(uploadPng.data));
    assert.match(uploadPng.data.avatar_url, /^\/uploads\/avatar-\d+-[A-Za-z0-9-]+\.png$/);
    trackUpload(uploadPng.data.avatar_url);
    const firstAvatarFile = path.join(UPLOADS_DIR, path.basename(uploadPng.data.avatar_url));
    assert.equal(fs.existsSync(firstAvatarFile), true);

    const profileWithAvatar = await api('/api/users/profile', { session: avatarSession });
    assert.equal(profileWithAvatar.status, 200);
    assert.equal(profileWithAvatar.data.avatar_url, uploadPng.data.avatar_url);

    const servedAvatar = await fetch(`${baseUrl}${uploadPng.data.avatar_url}`);
    assert.equal(servedAvatar.status, 200);
    assert.match(servedAvatar.headers.get('content-type') || '', /^image\/png/);

    const uploadJpg = await api('/api/users/avatar', {
        method: 'POST',
        session: avatarSession,
        form: makeForm({}, { field: 'avatar', name: 'NEW.JPG', content: minimalPng, type: 'image/jpeg' })
    });
    assert.equal(uploadJpg.status, 200, JSON.stringify(uploadJpg.data));
    assert.match(uploadJpg.data.avatar_url, /^\/uploads\/avatar-\d+-[A-Za-z0-9-]+\.jpg$/);
    trackUpload(uploadJpg.data.avatar_url);
    const secondAvatarFile = path.join(UPLOADS_DIR, path.basename(uploadJpg.data.avatar_url));
    assert.equal(fs.existsSync(secondAvatarFile), true);
    assert.equal(fs.existsSync(firstAvatarFile), false);

    const uploadWebp = await api('/api/users/avatar', {
        method: 'POST',
        session: avatarSession,
        form: makeForm({}, { field: 'avatar', name: 'avatar.webp', content: minimalPng, type: 'image/webp' })
    });
    assert.equal(uploadWebp.status, 200, JSON.stringify(uploadWebp.data));
    assert.match(uploadWebp.data.avatar_url, /^\/uploads\/avatar-\d+-[A-Za-z0-9-]+\.webp$/);
    trackUpload(uploadWebp.data.avatar_url);
    const thirdAvatarFile = path.join(UPLOADS_DIR, path.basename(uploadWebp.data.avatar_url));
    assert.equal(fs.existsSync(thirdAvatarFile), true);
    assert.equal(fs.existsSync(secondAvatarFile), false);

    // Невдале завантаження не видаляє поточний аватар
    const failedReplace = await api('/api/users/avatar', {
        method: 'POST',
        session: avatarSession,
        form: makeForm({}, { field: 'avatar', name: 'bad.txt', content: 'nope', type: 'text/plain' })
    });
    assert.equal(failedReplace.status, 400);
    const profileAfterFailed = await api('/api/users/profile', { session: avatarSession });
    assert.equal(profileAfterFailed.data.avatar_url, uploadWebp.data.avatar_url);
    assert.equal(fs.existsSync(thirdAvatarFile), true);

    const deleteAvatar = await api('/api/users/avatar', {
        method: 'DELETE',
        session: avatarSession
    });
    assert.equal(deleteAvatar.status, 200, JSON.stringify(deleteAvatar.data));
    assert.equal(deleteAvatar.data.avatar_url, null);
    assert.equal(fs.existsSync(thirdAvatarFile), false);
    const profileAfterDelete = await api('/api/users/profile', { session: avatarSession });
    assert.equal(profileAfterDelete.data.avatar_url, null);

    const deleteAgain = await api('/api/users/avatar', { method: 'DELETE', session: avatarSession });
    assert.equal(deleteAgain.status, 200);
    assert.equal(deleteAgain.data.avatar_url, null);

    const unauthDelete = await api('/api/users/avatar', { method: 'DELETE' });
    assert.equal(unauthDelete.status, 401);
});

test('T3.3: аналітика курсу узгоджена з прогресом і недоступна студентам', async () => {
    const analyticsCourseRes = await api('/api/courses', {
        method: 'POST',
        session: t2.session,
        json: { title: `ITest Analytics Course ${stamp}`, description: '<p>Analytics</p>' }
    });
    assert.equal(analyticsCourseRes.status, 201, JSON.stringify(analyticsCourseRes.data));
    const analyticsCourse = analyticsCourseRes.data.course;

    for (const student of [s4, s5]) {
        const enroll = await api(`/api/courses/${analyticsCourse.id}/enroll`, {
            method: 'POST',
            session: student.session
        });
        assert.equal(enroll.status, 201, JSON.stringify(enroll.data));
    }

    const analyticsAssignmentRes = await api(`/api/courses/${analyticsCourse.id}/assignments`, {
        method: 'POST',
        session: t2.session,
        form: makeForm({ title: 'ITest Analytics Assignment', description: 'x', due_date: '2027-12-31' })
    });
    assert.equal(analyticsAssignmentRes.status, 201, JSON.stringify(analyticsAssignmentRes.data));
    const analyticsAssignment = analyticsAssignmentRes.data.assignment;

    const initial = await api(`/api/courses/${analyticsCourse.id}/analytics`, { session: t2.session });
    assert.equal(initial.status, 200);
    assert.deepEqual(initial.data, {
        enrolledStudents: 2,
        pendingReviews: 0,
        cohortProgress: 0
    });

    const submit = await api(`/api/assignments/${analyticsAssignment.id}/submit`, {
        method: 'POST',
        session: s4.session,
        form: makeForm({}, { field: 'file', name: 'analytics.txt', content: 'analytics work' })
    });
    assert.equal(submit.status, 200, JSON.stringify(submit.data));
    trackUpload(submit.data.submission?.file_url);

    const pending = await api(`/api/courses/${analyticsCourse.id}/analytics`, { session: t2.session });
    assert.equal(pending.status, 200);
    assert.deepEqual(pending.data, {
        enrolledStudents: 2,
        pendingReviews: 1,
        cohortProgress: 0
    });

    const grade = await api(`/api/assignments/${analyticsAssignment.id}/grade`, {
        method: 'POST',
        session: t2.session,
        json: { student_id: s4.id, score: 80, feedback: 'Good' }
    });
    assert.equal(grade.status, 201, JSON.stringify(grade.data));

    const afterGrade = await api(`/api/courses/${analyticsCourse.id}/analytics`, { session: t2.session });
    assert.equal(afterGrade.status, 200);
    assert.deepEqual(afterGrade.data, {
        enrolledStudents: 2,
        pendingReviews: 0,
        cohortProgress: 50
    });

    const adminAnalytics = await api(`/api/courses/${analyticsCourse.id}/analytics`, { session: adminSession });
    assert.equal(adminAnalytics.status, 200);
    assert.deepEqual(adminAnalytics.data, afterGrade.data);

    const ownerStudents = await api(`/api/courses/${analyticsCourse.id}/students`, { session: t2.session });
    assert.equal(ownerStudents.status, 200);
    assert.equal(ownerStudents.data.length, afterGrade.data.enrolledStudents);

    const studentAnalytics = await api(`/api/courses/${analyticsCourse.id}/analytics`, { session: s4.session });
    assert.equal(studentAnalytics.status, 403);
    const otherTeacherAnalytics = await api(`/api/courses/${analyticsCourse.id}/analytics`, { session: t1.session });
    assert.equal(otherTeacherAnalytics.status, 403);
});

test('T3.4: сертифікат генерується з локальних шрифтів без мережі та без завислих заголовків', async () => {
    const fontsDir = path.join(__dirname, '..', 'assets', 'fonts');
    const regularFontPath = path.join(fontsDir, 'Roboto-Regular.ttf');
    const boldFontPath = path.join(fontsDir, 'Roboto-Bold.ttf');
    assert.equal(fs.existsSync(regularFontPath), true);
    assert.equal(fs.existsSync(boldFontPath), true);
    assert.ok(fs.statSync(regularFontPath).size > 10000);
    assert.ok(fs.statSync(boldFontPath).size > 10000);

    const certUser = await registerUser('cert', 'ITest Cert Student', 'student');
    const certSession = await loginUser(certUser);

    const certCourseRes = await api('/api/courses', {
        method: 'POST',
        session: t1.session,
        json: { title: `ITest Cert Course ${stamp}`, description: '<p>Certificate course</p>' }
    });
    assert.equal(certCourseRes.status, 201, JSON.stringify(certCourseRes.data));
    const certCourse = certCourseRes.data.course;

    const enroll = await api(`/api/courses/${certCourse.id}/enroll`, { method: 'POST', session: certSession });
    assert.equal(enroll.status, 201);

    const certAssignmentRes = await api(`/api/courses/${certCourse.id}/assignments`, {
        method: 'POST',
        session: t1.session,
        form: makeForm({ title: 'ITest Cert Assignment', description: 'Work', due_date: '2027-12-31' })
    });
    assert.equal(certAssignmentRes.status, 201, JSON.stringify(certAssignmentRes.data));
    const certAssignment = certAssignmentRes.data.assignment;

    const submit = await api(`/api/assignments/${certAssignment.id}/submit`, {
        method: 'POST',
        session: certSession,
        form: makeForm({}, { field: 'file', name: 'cert.txt', content: 'cert work' })
    });
    assert.equal(submit.status, 200, JSON.stringify(submit.data));
    trackUpload(submit.data.submission?.file_url);

    const grade = await api(`/api/assignments/${certAssignment.id}/grade`, {
        method: 'POST',
        session: t1.session,
        json: { student_id: certUser.id, score: 90, feedback: 'Great' }
    });
    assert.equal(grade.status, 201, JSON.stringify(grade.data));

    const certQuizRes = await api(`/api/quizzes/course/${certCourse.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'ITest Cert Quiz',
            description: '',
            questions: [{ question_text: '2+2?', options: ['4', '5'], correct_option_index: 0 }]
        }
    });
    assert.equal(certQuizRes.status, 201, JSON.stringify(certQuizRes.data));
    const certQuiz = await api(`/api/quizzes/${certQuizRes.data.quizId}`, { session: certSession });
    assert.equal(certQuiz.status, 200);
    const certQuestion = certQuiz.data.questions[0];
    const certSubmit = await api(`/api/quizzes/${certQuizRes.data.quizId}/submit`, {
        method: 'POST',
        session: certSession,
        json: { answers: { [certQuestion.id]: certQuestion.options[0].id } }
    });
    assert.equal(certSubmit.status, 200, JSON.stringify(certSubmit.data));
    assert.equal(certSubmit.data.score, 100);

    const fetchCertificate = () => fetch(`${baseUrl}/api/courses/${certCourse.id}/certificate`, {
        headers: { Cookie: certSession.cookieHeader() },
        signal: AbortSignal.timeout(20000)
    });

    const pdfResponse = await fetchCertificate();
    assert.equal(pdfResponse.status, 200);
    assert.match(pdfResponse.headers.get('content-type') || '', /^application\/pdf/);
    const disposition = pdfResponse.headers.get('content-disposition') || '';
    assert.match(disposition, /^attachment;/);
    assert.match(disposition, new RegExp(`filename="Certificate_${certCourse.id}\\.pdf"`));
    assert.match(disposition, /filename\*=UTF-8''Certificate_/);
    assert.equal(pdfResponse.headers.get('x-content-type-options'), 'nosniff');
    const pdfBuffer = Buffer.from(await pdfResponse.arrayBuffer());
    assert.equal(pdfResponse.headers.get('content-length'), String(pdfBuffer.length));
    assert.ok(pdfBuffer.length > 5000, `PDF size ${pdfBuffer.length}`);
    assert.equal(pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');

    const notEnrolled = await api(`/api/courses/${certCourse.id}/certificate`, { session: s1.session });
    assert.equal(notEnrolled.status, 403);

    // Імітація помилки читання локального шрифту: JSON 500 без PDF-заголовків
    const originalReadFile = fs.promises.readFile;
    fs.promises.readFile = async (filePath, ...args) => {
        if (String(filePath).includes('Roboto-')) {
            throw new Error('Simulated font read failure');
        }
        return originalReadFile.call(fs.promises, filePath, ...args);
    };
    try {
        const failedResponse = await fetchCertificate();
        assert.equal(failedResponse.status, 500);
        assert.match(failedResponse.headers.get('content-type') || '', /^application\/json/);
        assert.equal(failedResponse.headers.get('content-disposition'), null);
        const failedBody = await failedResponse.json();
        assert.equal(failedBody.error, 'Помилка при генерації сертифіката');
    } finally {
        fs.promises.readFile = originalReadFile;
    }

    // Після помилки генерація знову працює
    const retryResponse = await fetchCertificate();
    assert.equal(retryResponse.status, 200);
    assert.match(retryResponse.headers.get('content-type') || '', /^application\/pdf/);
    const retryBuffer = Buffer.from(await retryResponse.arrayBuffer());
    assert.equal(retryBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
});

test('T3.5: редагування та видалення курсів, завдань і тестів із перевіркою прав', async () => {
    const owner = await registerUser('t35owner', 'ITest T35 Owner', 'teacher');
    const ownerSession = await loginUser(owner);
    const outsider = await registerUser('t35other', 'ITest T35 Other', 'teacher');
    const outsiderSession = await loginUser(outsider);
    const student = await registerUser('t35student', 'ITest T35 Student', 'student');
    const studentSession = await loginUser(student);

    // --- Редагування курсу ---
    const createCourse = await api('/api/courses', {
        method: 'POST',
        session: ownerSession,
        json: { title: `ITest T35 Course ${stamp}`, description: '<p>Початковий опис</p>' }
    });
    assert.equal(createCourse.status, 201, JSON.stringify(createCourse.data));
    const course = createCourse.data.course;

    const noData = await api(`/api/courses/${course.id}`, { method: 'PUT', session: ownerSession, json: {} });
    assert.equal(noData.status, 400);
    const emptyTitle = await api(`/api/courses/${course.id}`, { method: 'PUT', session: ownerSession, json: { title: '   ' } });
    assert.equal(emptyTitle.status, 400);
    const studentUpdate = await api(`/api/courses/${course.id}`, { method: 'PUT', session: studentSession, json: { title: 'Hack' } });
    assert.equal(studentUpdate.status, 403);
    const outsiderUpdate = await api(`/api/courses/${course.id}`, { method: 'PUT', session: outsiderSession, json: { title: 'Hack' } });
    assert.equal(outsiderUpdate.status, 403);
    const missingCourseUpdate = await api('/api/courses/999999999', { method: 'PUT', session: ownerSession, json: { title: 'Missing' } });
    assert.equal(missingCourseUpdate.status, 404);

    const descOnly = await api(`/api/courses/${course.id}`, {
        method: 'PUT',
        session: ownerSession,
        json: { description: '<p>Новий опис</p>' }
    });
    assert.equal(descOnly.status, 200, JSON.stringify(descOnly.data));
    assert.equal(descOnly.data.course.title, course.title);
    assert.equal(descOnly.data.course.description, '<p>Новий опис</p>');

    const renamedTitle = `ITest T35 Renamed ${stamp}`;
    const renamed = await api(`/api/courses/${course.id}`, {
        method: 'PUT',
        session: ownerSession,
        json: { title: renamedTitle }
    });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
    assert.equal(renamed.data.course.title, renamedTitle);
    assert.equal(renamed.data.course.description, '<p>Новий опис</p>');

    const adminUpdate = await api(`/api/courses/${course.id}`, {
        method: 'PUT',
        session: adminSession,
        json: { description: '<p>Admin edit</p>' }
    });
    assert.equal(adminUpdate.status, 200, JSON.stringify(adminUpdate.data));
    assert.equal(adminUpdate.data.course.description, '<p>Admin edit</p>');

    const enroll = await api(`/api/courses/${course.id}/enroll`, { method: 'POST', session: studentSession });
    assert.equal(enroll.status, 201, JSON.stringify(enroll.data));

    // --- Редагування завдання та файлів ---
    const createAssignment = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: ownerSession,
        form: makeForm(
            { title: 'ITest T35 Assignment', description: 'Опис', due_date: '2027-12-31' },
            { field: 'file', name: 'task-v1.txt', content: 'task v1' }
        )
    });
    assert.equal(createAssignment.status, 201, JSON.stringify(createAssignment.data));
    const assignment = createAssignment.data.assignment;
    assert.match(assignment.file_url, /^\/uploads\//);
    trackUpload(assignment.file_url);
    const firstFilePath = path.join(UPLOADS_DIR, path.basename(assignment.file_url));
    assert.equal(fs.existsSync(firstFilePath), true);

    const foreignAssignmentUpdate = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: outsiderSession,
        form: makeForm({ title: 'Hack' })
    });
    assert.equal(foreignAssignmentUpdate.status, 403);
    const studentAssignmentUpdate = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: studentSession,
        form: makeForm({ title: 'Hack' })
    });
    assert.equal(studentAssignmentUpdate.status, 403);
    const emptyAssignmentUpdate = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: ownerSession,
        form: makeForm({})
    });
    assert.equal(emptyAssignmentUpdate.status, 400);
    const badDueDate = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: ownerSession,
        form: makeForm({ due_date: '2027-13-40' })
    });
    assert.equal(badDueDate.status, 400);

    const dueNotifBefore = await db.query(
        "SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND type = 'assignment_updated'",
        [student.id]
    );
    const partialAssignmentUpdate = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: ownerSession,
        form: makeForm({ title: 'ITest T35 Assignment Updated', description: 'Новий опис завдання' })
    });
    assert.equal(partialAssignmentUpdate.status, 200, JSON.stringify(partialAssignmentUpdate.data));
    assert.equal(partialAssignmentUpdate.data.assignment.title, 'ITest T35 Assignment Updated');
    assert.equal(partialAssignmentUpdate.data.assignment.due_date, '2027-12-31');
    assert.equal(partialAssignmentUpdate.data.assignment.file_url, assignment.file_url);
    const dueNotifAfterPartial = await db.query(
        "SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND type = 'assignment_updated'",
        [student.id]
    );
    assert.equal(dueNotifAfterPartial.rows[0].count, dueNotifBefore.rows[0].count);

    const replaceUpload = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: ownerSession,
        form: makeForm(
            { due_date: '2028-01-15' },
            { field: 'file', name: 'task-v2.txt', content: 'task v2' }
        )
    });
    assert.equal(replaceUpload.status, 200, JSON.stringify(replaceUpload.data));
    assert.notEqual(replaceUpload.data.assignment.file_url, assignment.file_url);
    assert.equal(replaceUpload.data.assignment.due_date, '2028-01-15');
    trackUpload(replaceUpload.data.assignment.file_url);
    const secondFilePath = path.join(UPLOADS_DIR, path.basename(replaceUpload.data.assignment.file_url));
    assert.equal(fs.existsSync(firstFilePath), false, 'старий файл завдання має бути видалено');
    assert.equal(fs.existsSync(secondFilePath), true);

    const dueNotifications = await api('/api/notifications', { session: studentSession });
    assert.equal(dueNotifications.status, 200);
    const dueNotice = dueNotifications.data.find(
        (n) => n.type === 'assignment_updated' && n.message.includes('2028-01-15')
    );
    assert.ok(dueNotice, 'студент має отримати сповіщення про зміну дедлайну');
    assert.equal(dueNotice.link, `/course/${course.id}`);

    const submit = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: studentSession,
        form: makeForm({}, { field: 'file', name: 'submission.txt', content: 'student work' })
    });
    assert.equal(submit.status, 200, JSON.stringify(submit.data));
    trackUpload(submit.data.submission.file_url);
    const submissionFilePath = path.join(UPLOADS_DIR, path.basename(submit.data.submission.file_url));
    assert.equal(fs.existsSync(submissionFilePath), true);

    const removeFile = await api(`/api/assignments/${assignment.id}`, {
        method: 'PUT',
        session: ownerSession,
        form: makeForm({ remove_file: 'true' })
    });
    assert.equal(removeFile.status, 200, JSON.stringify(removeFile.data));
    assert.equal(removeFile.data.assignment.file_url, null);
    assert.equal(fs.existsSync(secondFilePath), false, 'файл завдання має бути видалено при remove_file');

    const submissionsRes = await api(`/api/courses/${course.id}/submissions`, { session: ownerSession });
    assert.equal(submissionsRes.status, 200);
    const submissionRow = submissionsRes.data.find(
        (row) => row.assignment_id === assignment.id && row.student_id === student.id
    );
    assert.ok(submissionRow);
    assert.ok(submissionRow.submitted_at);
    assert.equal(submissionRow.assignment_title, 'ITest T35 Assignment Updated');

    const foreignAssignmentDelete = await api(`/api/assignments/${assignment.id}`, { method: 'DELETE', session: outsiderSession });
    assert.equal(foreignAssignmentDelete.status, 403);
    const studentAssignmentDelete = await api(`/api/assignments/${assignment.id}`, { method: 'DELETE', session: studentSession });
    assert.equal(studentAssignmentDelete.status, 403);
    const deleteAssignment = await api(`/api/assignments/${assignment.id}`, { method: 'DELETE', session: ownerSession });
    assert.equal(deleteAssignment.status, 200, JSON.stringify(deleteAssignment.data));
    assert.equal(fs.existsSync(submissionFilePath), false, 'файл здачі має бути видалено разом із завданням');
    const assignmentsAfterDelete = await api(`/api/courses/${course.id}/assignments`, { session: ownerSession });
    assert.equal(assignmentsAfterDelete.data.some((a) => a.id === assignment.id), false);
    const deleteAssignmentAgain = await api(`/api/assignments/${assignment.id}`, { method: 'DELETE', session: ownerSession });
    assert.equal(deleteAssignmentAgain.status, 404);

    // --- Тести: правильні відповіді лише власнику/адміну, редагування, 409 після спроб ---
    const createQuiz = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: ownerSession,
        json: {
            title: 'ITest T35 Quiz',
            description: 'Опис тесту',
            questions: [
                { question_text: '2+2?', options: ['4', '5', '6'], correct_option_index: 0 },
                { question_text: '3+3?', options: ['5', '6'], correct_option_index: 1 }
            ]
        }
    });
    assert.equal(createQuiz.status, 201, JSON.stringify(createQuiz.data));
    const quizId = createQuiz.data.quizId;

    const ownerQuiz = await api(`/api/quizzes/${quizId}`, { session: ownerSession });
    assert.equal(ownerQuiz.status, 200, JSON.stringify(ownerQuiz.data));
    assert.equal(ownerQuiz.data.questions.length, 2);
    assert.equal(ownerQuiz.data.questions[0].options[0].is_correct, true);
    assert.equal(ownerQuiz.data.questions[0].options[1].is_correct, false);
    assert.equal(ownerQuiz.data.questions[0].correct_option_index, 0);
    assert.equal(ownerQuiz.data.questions[1].correct_option_index, 1);
    assert.equal(ownerQuiz.data.attempts_count, 0);

    const adminQuiz = await api(`/api/quizzes/${quizId}`, { session: adminSession });
    assert.equal(adminQuiz.status, 200);
    assert.equal(adminQuiz.data.questions[0].options[0].is_correct, true);

    const studentQuiz = await api(`/api/quizzes/${quizId}`, { session: studentSession });
    assert.equal(studentQuiz.status, 200);
    for (const question of studentQuiz.data.questions) {
        assert.equal(Object.prototype.hasOwnProperty.call(question, 'correct_option_index'), false);
        for (const option of question.options) {
            assert.equal(Object.prototype.hasOwnProperty.call(option, 'is_correct'), false);
        }
    }

    const outsiderQuiz = await api(`/api/quizzes/${quizId}`, { session: outsiderSession });
    assert.equal(outsiderQuiz.status, 403);
    const outsiderQuizUpdate = await api(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        session: outsiderSession,
        json: { title: 'Hack' }
    });
    assert.equal(outsiderQuizUpdate.status, 403);

    const emptyQuizUpdate = await api(`/api/quizzes/${quizId}`, { method: 'PUT', session: ownerSession, json: {} });
    assert.equal(emptyQuizUpdate.status, 400);
    const invalidQuizQuestions = await api(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        session: ownerSession,
        json: { title: 'ITest T35 Quiz', description: '', questions: [] }
    });
    assert.equal(invalidQuizQuestions.status, 400);

    const updateQuizQuestions = await api(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        session: ownerSession,
        json: {
            title: 'ITest T35 Quiz Edited',
            description: 'Новий опис тесту',
            questions: [{ question_text: 'Столиця України?', options: ['Київ', 'Львів'], correct_option_index: 0 }]
        }
    });
    assert.equal(updateQuizQuestions.status, 200, JSON.stringify(updateQuizQuestions.data));
    const afterQuestionsUpdate = await api(`/api/quizzes/${quizId}`, { session: ownerSession });
    assert.equal(afterQuestionsUpdate.data.title, 'ITest T35 Quiz Edited');
    assert.equal(afterQuestionsUpdate.data.description, 'Новий опис тесту');
    assert.equal(afterQuestionsUpdate.data.questions.length, 1);
    assert.equal(afterQuestionsUpdate.data.questions[0].question_text, 'Столиця України?');

    const partialQuizUpdate = await api(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        session: ownerSession,
        json: { title: 'ITest T35 Quiz Final' }
    });
    assert.equal(partialQuizUpdate.status, 200, JSON.stringify(partialQuizUpdate.data));
    assert.equal(partialQuizUpdate.data.quiz.title, 'ITest T35 Quiz Final');
    assert.equal(partialQuizUpdate.data.quiz.description, 'Новий опис тесту');

    const quizForStudent = await api(`/api/quizzes/${quizId}`, { session: studentSession });
    const quizQuestion = quizForStudent.data.questions[0];
    const submitQuiz = await api(`/api/quizzes/${quizId}/submit`, {
        method: 'POST',
        session: studentSession,
        json: { answers: { [quizQuestion.id]: quizQuestion.options[0].id } }
    });
    assert.equal(submitQuiz.status, 200, JSON.stringify(submitQuiz.data));
    assert.equal(submitQuiz.data.score, 100);
    const submitQuizAgain = await api(`/api/quizzes/${quizId}/submit`, {
        method: 'POST',
        session: studentSession,
        json: { answers: { [quizQuestion.id]: quizQuestion.options[0].id } }
    });
    assert.equal(submitQuizAgain.status, 400);

    const lockedQuizUpdate = await api(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        session: ownerSession,
        json: {
            title: 'ITest T35 Locked',
            description: 'x',
            questions: [{ question_text: 'Нове питання', options: ['A', 'B'], correct_option_index: 0 }]
        }
    });
    assert.equal(lockedQuizUpdate.status, 409);
    assert.equal(
        lockedQuizUpdate.data.error,
        'Тест уже містить спроби студентів, тому редагування питань недоступне. Можна змінити лише назву та опис.'
    );

    const metaUpdateAfterAttempt = await api(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        session: ownerSession,
        json: { title: 'ITest T35 Quiz After Attempt', description: 'Оновлений опис' }
    });
    assert.equal(metaUpdateAfterAttempt.status, 200, JSON.stringify(metaUpdateAfterAttempt.data));
    assert.equal(metaUpdateAfterAttempt.data.quiz.title, 'ITest T35 Quiz After Attempt');
    const quizAfterAttempt = await api(`/api/quizzes/${quizId}`, { session: ownerSession });
    assert.equal(quizAfterAttempt.data.questions.length, 1);
    assert.equal(quizAfterAttempt.data.questions[0].question_text, 'Столиця України?');
    assert.equal(quizAfterAttempt.data.attempts_count, 1);

    const courseQuizzes = await api(`/api/quizzes/course/${course.id}`, { session: ownerSession });
    assert.equal(courseQuizzes.status, 200);
    const listedQuiz = courseQuizzes.data.find((q) => q.id === quizId);
    assert.ok(listedQuiz);
    assert.equal(listedQuiz.attempts_count, 1);

    const studentQuizDelete = await api(`/api/quizzes/${quizId}`, { method: 'DELETE', session: studentSession });
    assert.equal(studentQuizDelete.status, 403);
    const outsiderQuizDelete = await api(`/api/quizzes/${quizId}`, { method: 'DELETE', session: outsiderSession });
    assert.equal(outsiderQuizDelete.status, 403);
    const ownerQuizDelete = await api(`/api/quizzes/${quizId}`, { method: 'DELETE', session: ownerSession });
    assert.equal(ownerQuizDelete.status, 200, JSON.stringify(ownerQuizDelete.data));
    const deletedQuiz = await api(`/api/quizzes/${quizId}`, { session: ownerSession });
    assert.equal(deletedQuiz.status, 404);
    const quizResultsLeft = await db.query('SELECT COUNT(*)::int AS count FROM quiz_results WHERE quiz_id = $1', [quizId]);
    assert.equal(quizResultsLeft.rows[0].count, 0);

    // --- Видалення курсу прибирає файли завдань і каскадно контент ---
    const courseToDeleteRes = await api('/api/courses', {
        method: 'POST',
        session: ownerSession,
        json: { title: `ITest T35 Course To Delete ${stamp}`, description: 'x' }
    });
    assert.equal(courseToDeleteRes.status, 201, JSON.stringify(courseToDeleteRes.data));
    const courseToDelete = courseToDeleteRes.data.course;
    const fileAssignment = await api(`/api/courses/${courseToDelete.id}/assignments`, {
        method: 'POST',
        session: ownerSession,
        form: makeForm(
            { title: 'ITest T35 File To Delete', description: 'x' },
            { field: 'file', name: 'course-delete.txt', content: 'delete me' }
        )
    });
    assert.equal(fileAssignment.status, 201, JSON.stringify(fileAssignment.data));
    const courseDeleteFileUrl = fileAssignment.data.assignment.file_url;
    trackUpload(courseDeleteFileUrl);
    const courseDeleteFilePath = path.join(UPLOADS_DIR, path.basename(courseDeleteFileUrl));
    assert.equal(fs.existsSync(courseDeleteFilePath), true);

    assert.equal((await api(`/api/courses/${courseToDelete.id}`, { method: 'DELETE', session: studentSession })).status, 403);
    assert.equal((await api(`/api/courses/${courseToDelete.id}`, { method: 'DELETE', session: outsiderSession })).status, 403);
    const deleteCourse = await api(`/api/courses/${courseToDelete.id}`, { method: 'DELETE', session: ownerSession });
    assert.equal(deleteCourse.status, 200, JSON.stringify(deleteCourse.data));
    assert.equal(fs.existsSync(courseDeleteFilePath), false, 'файл завдання видаленого курсу має бути прибрано');
    const deletedCourse = await api(`/api/courses/${courseToDelete.id}`, { session: ownerSession });
    assert.equal(deletedCourse.status, 404);
    const orphanAssignments = await db.query('SELECT COUNT(*)::int AS count FROM assignments WHERE course_id = $1', [courseToDelete.id]);
    assert.equal(orphanAssignments.rows[0].count, 0);
});

test('T3.5: переоцінка з історією, відрахування студента та email-сповіщення', async () => {
    const teacher = await registerUser('t35grade', 'ITest T35 Grade Teacher', 'teacher');
    const teacherSession = await loginUser(teacher);
    const otherTeacher = await registerUser('t35gradeother', 'ITest T35 Grade Other', 'teacher');
    const otherTeacherSession = await loginUser(otherTeacher);
    const student = await registerUser('t35gradestudent', 'ITest T35 Grade Student', 'student');
    const studentSession = await loginUser(student);
    const ungradedStudent = await registerUser('t35ungraded', 'ITest T35 Ungraded', 'student');

    const courseRes = await api('/api/courses', {
        method: 'POST',
        session: teacherSession,
        json: { title: `ITest T35 Grade Course ${stamp}`, description: '' }
    });
    assert.equal(courseRes.status, 201, JSON.stringify(courseRes.data));
    const course = courseRes.data.course;
    const enroll = await api(`/api/courses/${course.id}/enroll`, { method: 'POST', session: studentSession });
    assert.equal(enroll.status, 201, JSON.stringify(enroll.data));

    const assignmentRes = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: teacherSession,
        form: makeForm({ title: 'ITest T35 Graded', description: 'x', due_date: '2027-12-31' })
    });
    assert.equal(assignmentRes.status, 201, JSON.stringify(assignmentRes.data));
    const assignment = assignmentRes.data.assignment;

    const submit = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: studentSession,
        form: makeForm({}, { field: 'file', name: 'graded.txt', content: 'graded work' })
    });
    assert.equal(submit.status, 200, JSON.stringify(submit.data));
    trackUpload(submit.data.submission.file_url);
    const submissionFilePath = path.join(UPLOADS_DIR, path.basename(submit.data.submission.file_url));

    const sent = [];
    mailer.setTransportForTesting({
        sendMail: async (message) => {
            sent.push(message);
            return { messageId: `grade-${sent.length}` };
        }
    });
    try {
        const firstGrade = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'POST',
            session: teacherSession,
            json: { student_id: student.id, score: 80, feedback: 'Добре' }
        });
        assert.equal(firstGrade.status, 201, JSON.stringify(firstGrade.data));
        assert.equal(firstGrade.data.grade.score, 80);
        const gradeEmail = sent.find((m) => m.to === student.email && m.subject.includes('Оцінка за завдання'));
        assert.ok(gradeEmail, 'лист про оцінку має бути надіслано');
        assert.match(gradeEmail.text, /80\/100/);
        assert.match(gradeEmail.text, new RegExp(`/course/${course.id}`));

        // Контракт T2.3/D7: повторний POST оцінки -> 400
        const duplicateGrade = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'POST',
            session: teacherSession,
            json: { student_id: student.id, score: 70, feedback: 'Дубль' }
        });
        assert.equal(duplicateGrade.status, 400);

        const putNoGrade = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'PUT',
            session: teacherSession,
            json: { student_id: ungradedStudent.id, score: 90 }
        });
        assert.equal(putNoGrade.status, 404);
        const badScore = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'PUT',
            session: teacherSession,
            json: { student_id: student.id, score: 101 }
        });
        assert.equal(badScore.status, 400);
        const otherPut = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'PUT',
            session: otherTeacherSession,
            json: { student_id: student.id, score: 90 }
        });
        assert.equal(otherPut.status, 403);
        const studentPut = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'PUT',
            session: studentSession,
            json: { student_id: student.id, score: 100 }
        });
        assert.equal(studentPut.status, 403);

        const regrade = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'PUT',
            session: teacherSession,
            json: { student_id: student.id, score: 95, feedback: 'Відмінно' }
        });
        assert.equal(regrade.status, 200, JSON.stringify(regrade.data));
        assert.equal(regrade.data.grade.score, 95);
        assert.equal(regrade.data.grade.feedback, 'Відмінно');
        const regradeEmail = sent.find((m) => m.to === student.email && m.subject.includes('Оцінку оновлено'));
        assert.ok(regradeEmail, 'лист про оновлення оцінки має бути надіслано');
        assert.match(regradeEmail.text, /80 → 95\/100/);

        const secondRegrade = await api(`/api/assignments/${assignment.id}/grade`, {
            method: 'PUT',
            session: teacherSession,
            json: { student_id: student.id, score: 85, feedback: 'Доопрацьовано' }
        });
        assert.equal(secondRegrade.status, 200, JSON.stringify(secondRegrade.data));

        const history = await api(`/api/assignments/${assignment.id}/grade-history`, { session: teacherSession });
        assert.equal(history.status, 200, JSON.stringify(history.data));
        assert.equal(history.data.length, 2);
        assert.equal(history.data[0].new_score, 85);
        assert.equal(history.data[0].old_score, 95);
        assert.equal(history.data[0].new_feedback, 'Доопрацьовано');
        assert.equal(history.data[0].old_feedback, 'Відмінно');
        assert.equal(history.data[0].student_name, student.name);
        assert.equal(history.data[0].changed_by_name, teacher.name);
        assert.equal(history.data[1].new_score, 95);
        assert.equal(history.data[1].old_score, 80);
        assert.ok(history.data[0].changed_at);

        const otherHistory = await api(`/api/assignments/${assignment.id}/grade-history`, { session: otherTeacherSession });
        assert.equal(otherHistory.status, 403);
        const studentHistory = await api(`/api/assignments/${assignment.id}/grade-history`, { session: studentSession });
        assert.equal(studentHistory.status, 403);

        const myGrades = await api('/api/users/my-grades', { session: studentSession });
        assert.equal(myGrades.status, 200);
        const gradedRow = myGrades.data.find((row) => row.type === 'assignment' && row.item_title === 'ITest T35 Graded');
        assert.ok(gradedRow);
        assert.equal(gradedRow.score, 85);
        assert.equal(gradedRow.feedback, 'Доопрацьовано');

        const dueUpdate = await api(`/api/assignments/${assignment.id}`, {
            method: 'PUT',
            session: teacherSession,
            form: makeForm({ due_date: '2028-02-20' })
        });
        assert.equal(dueUpdate.status, 200, JSON.stringify(dueUpdate.data));
        const dueEmail = sent.find((m) => m.to === student.email && m.subject.includes('Змінено дедлайн'));
        assert.ok(dueEmail, 'лист про зміну дедлайну має бути надіслано');
        assert.match(dueEmail.text, /2028-02-20/);

        const otherRevoke = await api(`/api/courses/${course.id}/students/${student.id}`, {
            method: 'DELETE',
            session: otherTeacherSession
        });
        assert.equal(otherRevoke.status, 403);
        const studentRevoke = await api(`/api/courses/${course.id}/students/${student.id}`, {
            method: 'DELETE',
            session: studentSession
        });
        assert.equal(studentRevoke.status, 403);
        const revoke = await api(`/api/courses/${course.id}/students/${student.id}`, {
            method: 'DELETE',
            session: teacherSession
        });
        assert.equal(revoke.status, 200, JSON.stringify(revoke.data));
        assert.equal(revoke.data.message, 'Студента відраховано з курсу.');
        assert.deepEqual(revoke.data.revoked_certificates, []);
        assert.equal(fs.existsSync(submissionFilePath), false, 'файл здачі має бути видалено при відрахуванні');

        const enrollmentRows = await db.query(
            'SELECT 1 FROM enrollments WHERE student_id = $1 AND course_id = $2',
            [student.id, course.id]
        );
        assert.equal(enrollmentRows.rows.length, 0);
        const submissionRows = await db.query(
            'SELECT 1 FROM submissions WHERE student_id = $1 AND assignment_id = $2',
            [student.id, assignment.id]
        );
        assert.equal(submissionRows.rows.length, 0);
        const gradeRows = await db.query(
            'SELECT 1 FROM grades WHERE student_id = $1 AND assignment_id = $2',
            [student.id, assignment.id]
        );
        assert.equal(gradeRows.rows.length, 0);
        const historyRows = await db.query('SELECT COUNT(*)::int AS count FROM grade_history WHERE assignment_id = $1', [assignment.id]);
        assert.equal(historyRows.rows[0].count, 0);

        const revokeEmail = sent.find((m) => m.to === student.email && m.subject.includes('Відрахування з курсу'));
        assert.ok(revokeEmail, 'лист про відрахування має бути надіслано');
        const revokeNotice = await db.query(
            "SELECT * FROM notifications WHERE user_id = $1 AND type = 'enrollment' ORDER BY id DESC LIMIT 1",
            [student.id]
        );
        assert.equal(revokeNotice.rows.length, 1);
        assert.match(revokeNotice.rows[0].message, /відраховано/i);

        const revokeAgain = await api(`/api/courses/${course.id}/students/${student.id}`, {
            method: 'DELETE',
            session: teacherSession
        });
        assert.equal(revokeAgain.status, 404);
        const submitAfterRevoke = await api(`/api/assignments/${assignment.id}/submit`, {
            method: 'POST',
            session: studentSession,
            form: makeForm({}, { field: 'file', name: 'again.txt', content: 'x' })
        });
        assert.equal(submitAfterRevoke.status, 403);
    } finally {
        mailer.setTransportForTesting(null);
    }
});

test('T3.5: підтвердження email, скидання пароля і SMTP-доставка листів', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalSmtpHost = process.env.SMTP_HOST;
    process.env.NODE_ENV = 'test';
    delete process.env.SMTP_HOST;
    mailer.setTransportForTesting(null);

    try {
        const weakShort = await api('/api/auth/register', {
            method: 'POST',
            json: { name: 'ITest Weak Short', email: makeEmail('weakshort'), password: 'a1', role: 'student' }
        });
        assert.equal(weakShort.status, 400);
        const weakNoDigit = await api('/api/auth/register', {
            method: 'POST',
            json: { name: 'ITest Weak NoDigit', email: makeEmail('weaknodigit'), password: 'abcdef', role: 'student' }
        });
        assert.equal(weakNoDigit.status, 400);

        // Реєстрація: email не підтверджено, dev-посилання замість листа
        const email = makeEmail('verify');
        const registerRes = await api('/api/auth/register', {
            method: 'POST',
            json: { name: 'ITest Verify Flow', email, password: PASSWORD, role: 'student' }
        });
        assert.equal(registerRes.status, 201, JSON.stringify(registerRes.data));
        assert.equal(registerRes.data.user.email_verified, false);
        assert.equal(registerRes.data.email_verification.sent, false);
        assert.match(registerRes.data.email_verification.dev_token, /^[a-f0-9]{64}$/);
        assert.ok(registerRes.data.email_verification.dev_url.includes('/verify-email?token='));
        const userId = registerRes.data.user.id;
        const session = await loginUser({ email, password: PASSWORD });

        const tokenRows = await db.query(
            "SELECT token_hash FROM user_tokens WHERE user_id = $1 AND purpose = 'email_verification' AND used_at IS NULL",
            [userId]
        );
        assert.equal(tokenRows.rows.length, 1);
        assert.match(tokenRows.rows[0].token_hash, /^[a-f0-9]{64}$/);
        assert.notEqual(tokenRows.rows[0].token_hash, registerRes.data.email_verification.dev_token);

        const badVerify = await api('/api/auth/verify-email', { method: 'POST', json: { token: 'not-a-token' } });
        assert.equal(badVerify.status, 400);
        const missingVerify = await api('/api/auth/verify-email', { method: 'POST', json: {} });
        assert.equal(missingVerify.status, 400);
        const unauthResend = await api('/api/auth/resend-verification', { method: 'POST' });
        assert.equal(unauthResend.status, 401);

        const resend = await api('/api/auth/resend-verification', { method: 'POST', session });
        assert.equal(resend.status, 200, JSON.stringify(resend.data));
        assert.equal(resend.data.sent, false);
        assert.match(resend.data.dev_verify_token, /^[a-f0-9]{64}$/);
        assert.notEqual(resend.data.dev_verify_token, registerRes.data.email_verification.dev_token);
        const staleVerify = await api('/api/auth/verify-email', {
            method: 'POST',
            json: { token: registerRes.data.email_verification.dev_token }
        });
        assert.equal(staleVerify.status, 400);

        const verify = await api('/api/auth/verify-email', { method: 'POST', json: { token: resend.data.dev_verify_token } });
        assert.equal(verify.status, 200, JSON.stringify(verify.data));
        const verifyAgain = await api('/api/auth/verify-email', { method: 'POST', json: { token: resend.data.dev_verify_token } });
        assert.equal(verifyAgain.status, 400);
        const profileVerified = await api('/api/users/profile', { session });
        assert.equal(profileVerified.data.email_verified, true);
        const resendWhenVerified = await api('/api/auth/resend-verification', { method: 'POST', session });
        assert.equal(resendWhenVerified.status, 400);

        // Зміна email: одразу працює новий email (сумісність T2.5/P2), статус знову false
        const newEmail = makeEmail('verify.changed');
        const profileUpdate = await api('/api/users/profile', {
            method: 'PUT',
            session,
            json: { email: newEmail }
        });
        assert.equal(profileUpdate.status, 200, JSON.stringify(profileUpdate.data));
        assert.equal(profileUpdate.data.user.email, newEmail);
        assert.equal(profileUpdate.data.user.email_verified, false);
        assert.equal(profileUpdate.data.email_verification.sent, false);
        assert.match(profileUpdate.data.email_verification.dev_token, /^[a-f0-9]{64}$/);

        const loginNew = await api('/api/auth/login', { method: 'POST', json: { email: newEmail, password: PASSWORD } });
        assert.equal(loginNew.status, 200);
        const loginOld = await api('/api/auth/login', { method: 'POST', json: { email, password: PASSWORD } });
        assert.equal(loginOld.status, 401);

        const newerEmail = makeEmail('verify.changed2');
        const profileChange2 = await api('/api/users/profile', {
            method: 'PUT',
            session,
            json: { email: newerEmail }
        });
        assert.equal(profileChange2.status, 200, JSON.stringify(profileChange2.data));
        const outdatedVerify = await api('/api/auth/verify-email', {
            method: 'POST',
            json: { token: profileUpdate.data.email_verification.dev_token }
        });
        assert.equal(outdatedVerify.status, 400);
        const verifyNewer = await api('/api/auth/verify-email', {
            method: 'POST',
            json: { token: profileChange2.data.email_verification.dev_token }
        });
        assert.equal(verifyNewer.status, 200, JSON.stringify(verifyNewer.data));

        const renameOnly = await api('/api/users/profile', {
            method: 'PUT',
            session,
            json: { name: 'ITest Verify Renamed' }
        });
        assert.equal(renameOnly.status, 200);
        assert.equal(renameOnly.data.user.email_verified, true);
        assert.equal(Object.prototype.hasOwnProperty.call(renameOnly.data, 'email_verification'), false);

        // Забутий пароль: однакова generic-відповідь для наявного й відсутнього email
        const unknownForgot = await api('/api/auth/forgot-password', {
            method: 'POST',
            json: { email: makeEmail('nouser') }
        });
        assert.equal(unknownForgot.status, 200);
        assert.ok(unknownForgot.data.message);
        assert.equal(Object.prototype.hasOwnProperty.call(unknownForgot.data, 'dev_reset_token'), false);
        const forgotBadEmail = await api('/api/auth/forgot-password', { method: 'POST', json: { email: 'not-an-email' } });
        assert.equal(forgotBadEmail.status, 400);

        const forgot = await api('/api/auth/forgot-password', { method: 'POST', json: { email: newerEmail } });
        assert.equal(forgot.status, 200, JSON.stringify(forgot.data));
        assert.equal(forgot.data.message, unknownForgot.data.message);
        assert.match(forgot.data.dev_reset_token, /^[a-f0-9]{64}$/);
        assert.ok(forgot.data.dev_reset_url.includes('/reset-password?token='));

        const resetNoToken = await api('/api/auth/reset-password', { method: 'POST', json: { newPassword: 'NewPass123' } });
        assert.equal(resetNoToken.status, 400);
        const resetWeak = await api('/api/auth/reset-password', {
            method: 'POST',
            json: { token: forgot.data.dev_reset_token, newPassword: 'abcdef' }
        });
        assert.equal(resetWeak.status, 400);
        const resetBadToken = await api('/api/auth/reset-password', {
            method: 'POST',
            json: { token: 'f'.repeat(64), newPassword: 'NewPass123' }
        });
        assert.equal(resetBadToken.status, 400);
        const newPassword = 'NewPass456!';
        const reset = await api('/api/auth/reset-password', {
            method: 'POST',
            json: { token: forgot.data.dev_reset_token, newPassword }
        });
        assert.equal(reset.status, 200, JSON.stringify(reset.data));
        // Скидання пароля інвалідує активні сесії користувача (T6.1)
        const staleAfterReset = await api('/api/users/profile', { session });
        assert.equal(staleAfterReset.status, 401);
        const resetAgain = await api('/api/auth/reset-password', {
            method: 'POST',
            json: { token: forgot.data.dev_reset_token, newPassword: 'Another789' }
        });
        assert.equal(resetAgain.status, 400);
        const loginOldPass = await api('/api/auth/login', { method: 'POST', json: { email: newerEmail, password: PASSWORD } });
        assert.equal(loginOldPass.status, 401);
        const newPassSession = new Session();
        const loginNewPass = await api('/api/auth/login', {
            method: 'POST',
            session: newPassSession,
            json: { email: newerEmail, password: newPassword }
        });
        assert.equal(loginNewPass.status, 200);

        const forgot1 = await api('/api/auth/forgot-password', { method: 'POST', json: { email: newerEmail } });
        const forgot2 = await api('/api/auth/forgot-password', { method: 'POST', json: { email: newerEmail } });
        assert.equal(forgot2.status, 200);
        assert.notEqual(forgot1.data.dev_reset_token, forgot2.data.dev_reset_token);
        const oldResetToken = await api('/api/auth/reset-password', {
            method: 'POST',
            json: { token: forgot1.data.dev_reset_token, newPassword: 'Other789!' }
        });
        assert.equal(oldResetToken.status, 400);

        const weakChange = await api('/api/users/password', {
            method: 'PUT',
            session: newPassSession,
            json: { currentPassword: newPassword, newPassword: 'abcdef' }
        });
        assert.equal(weakChange.status, 400);
        assert.match(weakChange.data.error, /цифр/);
        const validChange = await api('/api/users/password', {
            method: 'PUT',
            session: newPassSession,
            json: { currentPassword: newPassword, newPassword: 'Changed789!' }
        });
        assert.equal(validChange.status, 200, JSON.stringify(validChange.data));
        // Зміна пароля також інвалідує попередню сесію (T6.1)
        const staleAfterChange = await api('/api/users/profile', { session: newPassSession });
        assert.equal(staleAfterChange.status, 401);
        const loginChanged = await api('/api/auth/login', {
            method: 'POST',
            json: { email: newerEmail, password: 'Changed789!' }
        });
        assert.equal(loginChanged.status, 200);

        // Налаштований SMTP (тестовий транспорт): dev-токенів немає, листи містять робочі посилання
        const sent = [];
        mailer.setTransportForTesting({
            sendMail: async (message) => {
                sent.push(message);
                return { messageId: `auth-${sent.length}` };
            }
        });

        const smtpEmail = makeEmail('smtpflow');
        const smtpRegister = await api('/api/auth/register', {
            method: 'POST',
            json: { name: 'ITest SMTP Flow', email: smtpEmail, password: PASSWORD, role: 'student' }
        });
        assert.equal(smtpRegister.status, 201, JSON.stringify(smtpRegister.data));
        assert.equal(smtpRegister.data.email_verification.sent, true);
        assert.equal(Object.prototype.hasOwnProperty.call(smtpRegister.data.email_verification, 'dev_token'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(smtpRegister.data.email_verification, 'dev_url'), false);
        assert.equal(sent.length, 1);
        assert.equal(sent[0].to, smtpEmail);
        assert.match(sent[0].subject, /Підтвердження email/);
        const verifyTokenMatch = sent[0].text.match(/\/verify-email\?token=([a-f0-9]{64})/);
        assert.ok(verifyTokenMatch, 'лист має містити посилання підтвердження');
        const smtpVerify = await api('/api/auth/verify-email', { method: 'POST', json: { token: verifyTokenMatch[1] } });
        assert.equal(smtpVerify.status, 200, JSON.stringify(smtpVerify.data));

        const smtpForgot = await api('/api/auth/forgot-password', { method: 'POST', json: { email: smtpEmail } });
        assert.equal(smtpForgot.status, 200, JSON.stringify(smtpForgot.data));
        assert.equal(Object.prototype.hasOwnProperty.call(smtpForgot.data, 'dev_reset_token'), false);
        assert.equal(sent.length, 2);
        assert.match(sent[1].subject, /Скидання пароля/);
        const resetTokenMatch = sent[1].text.match(/\/reset-password\?token=([a-f0-9]{64})/);
        assert.ok(resetTokenMatch, 'лист має містити посилання скидання пароля');
        const smtpReset = await api('/api/auth/reset-password', {
            method: 'POST',
            json: { token: resetTokenMatch[1], newPassword: 'SmtpPass789!' }
        });
        assert.equal(smtpReset.status, 200, JSON.stringify(smtpReset.data));
        const smtpLogin = await api('/api/auth/login', { method: 'POST', json: { email: smtpEmail, password: 'SmtpPass789!' } });
        assert.equal(smtpLogin.status, 200);

        // Помилка транспорту не валить реєстрацію
        mailer.setTransportForTesting({
            sendMail: async () => {
                throw new Error('SMTP down');
            }
        });
        const downEmail = makeEmail('smtpdown');
        const downRegister = await api('/api/auth/register', {
            method: 'POST',
            json: { name: 'ITest SMTP Down', email: downEmail, password: PASSWORD, role: 'student' }
        });
        assert.equal(downRegister.status, 201, JSON.stringify(downRegister.data));
        assert.equal(downRegister.data.email_verification.sent, false);
        assert.equal(Object.prototype.hasOwnProperty.call(downRegister.data.email_verification, 'dev_token'), false);
        const downUser = await db.query('SELECT id FROM users WHERE email = $1', [downEmail]);
        assert.equal(downUser.rows.length, 1);
    } finally {
        mailer.setTransportForTesting(null);
        if (originalSmtpHost === undefined) {
            delete process.env.SMTP_HOST;
        } else {
            process.env.SMTP_HOST = originalSmtpHost;
        }
        process.env.NODE_ENV = originalNodeEnv;
    }
});

test('T3.5: публічний каталог і реєстр сертифікатів (перевірка, анулювання, перевипуск)', async () => {
    const teacher = await registerUser('t35certteacher', 'ITest T35 Cert Teacher', 'teacher');
    const teacherSession = await loginUser(teacher);
    const otherTeacher = await registerUser('t35certother', 'ITest T35 Cert Other', 'teacher');
    const otherTeacherSession = await loginUser(otherTeacher);
    const student = await registerUser('t35certstudent', 'ITest T35 Cert Student', 'student');
    const studentSession = await loginUser(student);
    const incompleteStudent = await registerUser('t35certincomplete', 'ITest T35 Cert Incomplete', 'student');
    const incompleteSession = await loginUser(incompleteStudent);

    const courseRes = await api('/api/courses', {
        method: 'POST',
        session: teacherSession,
        json: { title: `ITest T35 Cert Course ${stamp}`, description: '<p>Публічний опис курсу</p>' }
    });
    assert.equal(courseRes.status, 201, JSON.stringify(courseRes.data));
    const course = courseRes.data.course;

    const assignmentRes = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: teacherSession,
        form: makeForm({ title: 'ITest T35 Cert Work', description: 'x', due_date: '2027-12-31' })
    });
    assert.equal(assignmentRes.status, 201, JSON.stringify(assignmentRes.data));
    const assignment = assignmentRes.data.assignment;

    const quizRes = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: teacherSession,
        json: {
            title: 'ITest T35 Cert Quiz',
            description: '',
            questions: [{ question_text: '1+1?', options: ['2', '3'], correct_option_index: 0 }]
        }
    });
    assert.equal(quizRes.status, 201, JSON.stringify(quizRes.data));
    const quizId = quizRes.data.quizId;

    for (const [session, label] of [[studentSession, 'student'], [incompleteSession, 'incomplete']]) {
        const enroll = await api(`/api/courses/${course.id}/enroll`, { method: 'POST', session });
        assert.equal(enroll.status, 201, `enroll ${label}: ${JSON.stringify(enroll.data)}`);
    }

    // Публічний каталог без авторизації
    const catalog = await api('/api/public/courses');
    assert.equal(catalog.status, 200);
    assert.ok(Array.isArray(catalog.data));
    const catalogItem = catalog.data.find((c) => c.id === course.id);
    assert.ok(catalogItem, 'створений курс має бути в публічному каталозі');
    assert.equal(catalogItem.title, course.title);
    assert.equal(catalogItem.description, '<p>Публічний опис курсу</p>');
    assert.equal(catalogItem.teacher_name, teacher.name);
    assert.equal(catalogItem.assignments_count, 1);
    assert.equal(catalogItem.quizzes_count, 1);
    assert.equal(catalogItem.students_count, 2);
    assert.ok(catalogItem.created_at);
    assert.equal(Object.prototype.hasOwnProperty.call(catalogItem, 'teacher_id'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(catalogItem, 'email'), false);

    const publicCourse = await api(`/api/public/courses/${course.id}`);
    assert.equal(publicCourse.status, 200);
    assert.equal(publicCourse.data.id, course.id);
    assert.equal(publicCourse.data.teacher_name, teacher.name);
    assert.equal(publicCourse.data.students_count, 2);
    assert.equal((await api('/api/public/courses/999999999')).status, 404);
    assert.equal((await api('/api/public/courses/not-an-id')).status, 404);

    // Сертифікат недоступний до завершення курсу
    assert.equal((await api(`/api/courses/${course.id}/certificate`, { session: studentSession })).status, 403);
    assert.equal((await api('/api/public/certificates/EP-2026-ABCDEF12')).status, 404);
    assert.equal((await api('/api/public/certificates/bad')).status, 404);

    // Завершуємо курс основним студентом
    const submit = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: studentSession,
        form: makeForm({}, { field: 'file', name: 'cert-work.txt', content: 'work' })
    });
    assert.equal(submit.status, 200, JSON.stringify(submit.data));
    trackUpload(submit.data.submission.file_url);
    const grade = await api(`/api/assignments/${assignment.id}/grade`, {
        method: 'POST',
        session: teacherSession,
        json: { student_id: student.id, score: 92, feedback: 'Ok' }
    });
    assert.equal(grade.status, 201, JSON.stringify(grade.data));
    const quizForStudent = await api(`/api/quizzes/${quizId}`, { session: studentSession });
    const quizQuestion = quizForStudent.data.questions[0];
    const submitQuiz = await api(`/api/quizzes/${quizId}/submit`, {
        method: 'POST',
        session: studentSession,
        json: { answers: { [quizQuestion.id]: quizQuestion.options[0].id } }
    });
    assert.equal(submitQuiz.status, 200, JSON.stringify(submitQuiz.data));

    assert.equal((await api(`/api/courses/${course.id}/certificate`, { session: incompleteSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificate`, { session: teacherSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificate`, { session: s1.session })).status, 403);

    const fetchCertificatePdf = () => fetch(`${baseUrl}/api/courses/${course.id}/certificate`, {
        headers: { Cookie: studentSession.cookieHeader() },
        signal: AbortSignal.timeout(20000)
    });

    const pdf1 = await fetchCertificatePdf();
    assert.equal(pdf1.status, 200);
    assert.match(pdf1.headers.get('content-type') || '', /^application\/pdf/);
    const pdf1Buffer = Buffer.from(await pdf1.arrayBuffer());
    assert.equal(pdf1Buffer.subarray(0, 5).toString('ascii'), '%PDF-');

    const registry1 = await api(`/api/courses/${course.id}/certificates`, { session: teacherSession });
    assert.equal(registry1.status, 200, JSON.stringify(registry1.data));
    assert.equal(registry1.data.length, 1);
    const cert = registry1.data[0];
    assert.match(cert.certificate_code, /^EP-\d{4}-[A-F0-9]{8}$/);
    assert.equal(cert.student_id, student.id);
    assert.equal(cert.student_email, student.email);
    assert.equal(cert.student_name, student.name);
    assert.equal(cert.course_title, course.title);
    assert.equal(cert.status, 'active');
    assert.equal(cert.revoked_at, null);
    assert.equal(cert.revoked_by, null);
    assert.equal(cert.reissued_from_id, null);

    // Повторний запит PDF використовує той самий активний сертифікат
    const pdf2 = await fetchCertificatePdf();
    assert.equal(pdf2.status, 200);
    await pdf2.arrayBuffer();
    const registryStillOne = await api(`/api/courses/${course.id}/certificates`, { session: teacherSession });
    assert.equal(registryStillOne.data.length, 1);
    assert.equal(registryStillOne.data[0].certificate_code, cert.certificate_code);

    assert.equal((await api(`/api/courses/${course.id}/certificates`, { session: studentSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificates`, { session: otherTeacherSession })).status, 403);

    const myCerts = await api('/api/users/my-certificates', { session: studentSession });
    assert.equal(myCerts.status, 200);
    assert.equal(myCerts.data.length, 1);
    assert.equal(myCerts.data[0].certificate_code, cert.certificate_code);
    assert.equal(myCerts.data[0].course_id, course.id);
    assert.equal(myCerts.data[0].course_title, course.title);
    assert.equal(myCerts.data[0].student_name, student.name);
    assert.equal(myCerts.data[0].status, 'active');
    assert.equal(myCerts.data[0].revoked_at, null);

    // Публічна перевірка сертифіката
    const publicVerify = await api(`/api/public/certificates/${cert.certificate_code}`);
    assert.equal(publicVerify.status, 200);
    assert.equal(publicVerify.data.valid, true);
    assert.deepEqual(
        Object.keys(publicVerify.data.certificate).sort(),
        ['code', 'course_title', 'issued_at', 'revoked_at', 'status', 'student_name']
    );
    assert.equal(publicVerify.data.certificate.code, cert.certificate_code);
    assert.equal(publicVerify.data.certificate.student_name, student.name);
    assert.equal(publicVerify.data.certificate.course_title, course.title);
    assert.equal(publicVerify.data.certificate.status, 'active');
    const publicVerifyLower = await api(`/api/public/certificates/${cert.certificate_code.toLowerCase()}`);
    assert.equal(publicVerifyLower.status, 200);
    assert.equal(publicVerifyLower.data.valid, true);

    // Анулювання сертифіката
    assert.equal((await api(`/api/courses/${course.id}/certificates/${cert.id}/revoke`, { method: 'POST', session: studentSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificates/${cert.id}/revoke`, { method: 'POST', session: otherTeacherSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificates/999999999/revoke`, { method: 'POST', session: teacherSession })).status, 404);
    const revoke = await api(`/api/courses/${course.id}/certificates/${cert.id}/revoke`, {
        method: 'POST',
        session: teacherSession
    });
    assert.equal(revoke.status, 200, JSON.stringify(revoke.data));
    assert.equal(revoke.data.certificate.status, 'revoked');
    assert.equal(revoke.data.certificate.revoked_by, teacher.id);
    assert.ok(revoke.data.certificate.revoked_at);
    const revokeAgain = await api(`/api/courses/${course.id}/certificates/${cert.id}/revoke`, {
        method: 'POST',
        session: teacherSession
    });
    assert.equal(revokeAgain.status, 400);

    const publicVerifyRevoked = await api(`/api/public/certificates/${cert.certificate_code}`);
    assert.equal(publicVerifyRevoked.status, 200);
    assert.equal(publicVerifyRevoked.data.valid, false);
    assert.equal(publicVerifyRevoked.data.certificate.status, 'revoked');
    assert.ok(publicVerifyRevoked.data.certificate.revoked_at);

    const revokedPdf = await fetchCertificatePdf();
    assert.equal(revokedPdf.status, 403);
    const revokedPdfData = await revokedPdf.json();
    assert.match(revokedPdfData.error, /анульовано/i);

    const myCertsAfterRevoke = await api('/api/users/my-certificates', { session: studentSession });
    assert.equal(myCertsAfterRevoke.data.find((c) => c.certificate_code === cert.certificate_code).status, 'revoked');
    const registryAfterRevoke = await api(`/api/courses/${course.id}/certificates`, { session: teacherSession });
    assert.equal(registryAfterRevoke.data[0].revoked_by, teacher.id);

    // Перевипуск сертифіката
    assert.equal((await api(`/api/courses/${course.id}/certificates/${cert.id}/reissue`, { method: 'POST', session: studentSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificates/${cert.id}/reissue`, { method: 'POST', session: otherTeacherSession })).status, 403);
    assert.equal((await api(`/api/courses/${course.id}/certificates/999999999/reissue`, { method: 'POST', session: teacherSession })).status, 404);

    const reissue = await api(`/api/courses/${course.id}/certificates/${cert.id}/reissue`, {
        method: 'POST',
        session: teacherSession
    });
    assert.equal(reissue.status, 201, JSON.stringify(reissue.data));
    const reissued = reissue.data.certificate;
    assert.match(reissued.certificate_code, /^EP-\d{4}-[A-F0-9]{8}$/);
    assert.notEqual(reissued.certificate_code, cert.certificate_code);
    assert.equal(reissued.reissued_from_id, cert.id);
    assert.equal(reissued.status, 'active');

    const publicReissued = await api(`/api/public/certificates/${reissued.certificate_code}`);
    assert.equal(publicReissued.status, 200);
    assert.equal(publicReissued.data.valid, true);
    const oldStillRevoked = await api(`/api/public/certificates/${cert.certificate_code}`);
    assert.equal(oldStillRevoked.data.valid, false);

    const registryAfterReissue = await api(`/api/courses/${course.id}/certificates`, { session: teacherSession });
    assert.equal(registryAfterReissue.data.length, 2);
    assert.equal(registryAfterReissue.data.filter((c) => c.status === 'active').length, 1);
    assert.equal(registryAfterReissue.data.find((c) => c.id === reissued.id).reissued_from_id, cert.id);

    // Перевипуск активного сертифіката: старий анулюється, новий стає єдиним активним
    const reissueActive = await api(`/api/courses/${course.id}/certificates/${reissued.id}/reissue`, {
        method: 'POST',
        session: teacherSession
    });
    assert.equal(reissueActive.status, 201, JSON.stringify(reissueActive.data));
    const third = reissueActive.data.certificate;
    assert.equal(third.reissued_from_id, reissued.id);
    const registryAfterActiveReissue = await api(`/api/courses/${course.id}/certificates`, { session: teacherSession });
    assert.equal(registryAfterActiveReissue.data.length, 3);
    const activeCerts = registryAfterActiveReissue.data.filter((c) => c.status === 'active');
    assert.equal(activeCerts.length, 1);
    assert.equal(activeCerts[0].id, third.id);
    const oldActiveRevoked = await api(`/api/public/certificates/${reissued.certificate_code}`);
    assert.equal(oldActiveRevoked.data.valid, false);
    const newActiveValid = await api(`/api/public/certificates/${third.certificate_code}`);
    assert.equal(newActiveValid.data.valid, true);

    const certNotifications = await db.query(
        "SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND type = 'certificate'",
        [student.id]
    );
    assert.equal(certNotifications.rows[0].count, 3);

    // Відрахування студента анулює активний сертифікат; перевипуск стає неможливим
    const unenroll = await api(`/api/courses/${course.id}/students/${student.id}`, {
        method: 'DELETE',
        session: teacherSession
    });
    assert.equal(unenroll.status, 200, JSON.stringify(unenroll.data));
    assert.deepEqual(unenroll.data.revoked_certificates, [third.certificate_code]);
    const publicAfterUnenroll = await api(`/api/public/certificates/${third.certificate_code}`);
    assert.equal(publicAfterUnenroll.data.valid, false);
    const myCertsAfterUnenroll = await api('/api/users/my-certificates', { session: studentSession });
    assert.equal(myCertsAfterUnenroll.data.length, 3);
    assert.equal(myCertsAfterUnenroll.data.every((c) => c.status === 'revoked'), true);
    const reissueAfterUnenroll = await api(`/api/courses/${course.id}/certificates/${third.id}/reissue`, {
        method: 'POST',
        session: teacherSession
    });
    assert.equal(reissueAfterUnenroll.status, 400);
    assert.match(reissueAfterUnenroll.data.error, /не зарахований/);

    const catalogAfterUnenroll = await api(`/api/public/courses/${course.id}`);
    assert.equal(catalogAfterUnenroll.status, 200);
    assert.equal(catalogAfterUnenroll.data.students_count, 1);
});

test('T4.1: валідація вхідних даних API повертає 400/404 без 500', async () => {
    const assertJsonError = async (responsePromise, status, pattern) => {
        const res = await responsePromise;
        assert.equal(res.status, status, `expected ${status}, got ${res.status}: ${JSON.stringify(res.data)}`);
        assert.equal(res.data && typeof res.data.error, 'string', `missing error string: ${JSON.stringify(res.data)}`);
        if (pattern) assert.match(res.data.error, pattern);
        return res;
    };

    // Сире тіло запиту: некоректний JSON, завеликий payload і непідтримуване кодування
    const badJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: await csrfHeaders({ 'Content-Type': 'application/json' }),
        body: '{"email": '
    });
    assert.equal(badJsonRes.status, 400);
    const badJson = await badJsonRes.json();
    assert.equal(typeof badJson.error, 'string');

    const hugeBody = JSON.stringify({ email: 'a'.repeat(1100000), password: 'x' });
    const hugeRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: await csrfHeaders({ 'Content-Type': 'application/json' }),
        body: hugeBody
    });
    assert.equal(hugeRes.status, 413);
    const hugeData = await hugeRes.json();
    assert.equal(typeof hugeData.error, 'string');

    const charsetRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: await csrfHeaders({ 'Content-Type': 'application/json; charset=iso-8859-1' }),
        body: '{}'
    });
    assert.equal(charsetRes.status, 415);
    const charsetData = await charsetRes.json();
    assert.equal(typeof charsetData.error, 'string');

    // Без тіла запиту auth-контролери не падають з 500
    for (const endpoint of ['/api/auth/register', '/api/auth/login', '/api/auth/forgot-password']) {
        const res = await fetch(`${baseUrl}${endpoint}`, {
            method: 'POST',
            headers: await csrfHeaders()
        });
        assert.equal(res.status, 400, `${endpoint} without body`);
        const data = await res.json();
        assert.equal(typeof data.error, 'string');
    }

    // 404 у JSON для невідомих маршрутів (API і поза API)
    await assertJsonError(api('/api/no-such-route'), 404, /не знайдено/i);
    await assertJsonError(api('/no-such-route'), 404, /не знайдено/i);

    // Реєстрація та вхід: некоректні дані
    await assertJsonError(api('/api/auth/register', { method: 'POST', json: {} }), 400);
    await assertJsonError(api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest Bad', email: 'not-an-email', password: PASSWORD }
    }), 400, /email/i);
    await assertJsonError(api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest Bad', email: makeEmail('badpass'), password: 'short' }
    }), 400, /пароль/i);
    await assertJsonError(api('/api/auth/login', { method: 'POST', json: {} }), 400);

    // Окремі користувачі для перевірки валідації на захищених маршрутах
    const vTeacher = await registerUser('vteacher', 'ITest Validation Teacher', 'teacher');
    const vStudent = await registerUser('vstudent', 'ITest Validation Student', 'student');
    const teacherSession = await loginUser(vTeacher);
    const studentSession = await loginUser(vStudent);

    // Курси
    await assertJsonError(api('/api/courses', { method: 'POST', session: teacherSession, json: { title: '   ' } }), 400);
    await assertJsonError(api('/api/courses', { method: 'POST', session: teacherSession, json: { title: 123 } }), 400);
    await assertJsonError(api('/api/courses', {
        method: 'POST',
        session: teacherSession,
        json: { title: 'x'.repeat(256) }
    }), 400);
    await assertJsonError(api('/api/courses', {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Bad Description', description: 42 }
    }), 400);
    await assertJsonError(api('/api/courses/abc', { session: teacherSession }), 404);

    const createdCourse = await api('/api/courses', {
        method: 'POST',
        session: teacherSession,
        json: { title: `ITest Validation Course ${stamp}`, description: 'valid' }
    });
    assert.equal(createdCourse.status, 201, JSON.stringify(createdCourse.data));
    const validationCourse = createdCourse.data.course;

    await assertJsonError(api(`/api/courses/${validationCourse.id}`, {
        method: 'PUT', session: teacherSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/courses/${validationCourse.id}`, {
        method: 'PUT', session: teacherSession, json: { title: '  ' }
    }), 400);
    await assertJsonError(api(`/api/courses/${validationCourse.id}`, {
        method: 'PUT', session: teacherSession, json: { description: [] }
    }), 400);
    await assertJsonError(api('/api/courses/abc', {
        method: 'PUT', session: teacherSession, json: { title: 'Valid' }
    }), 404);

    const enroll = await api(`/api/courses/${validationCourse.id}/enroll`, {
        method: 'POST', session: studentSession
    });
    assert.equal(enroll.status, 201, JSON.stringify(enroll.data));

    // Завдання
    await assertJsonError(api(`/api/courses/${validationCourse.id}/assignments`, {
        method: 'POST', session: teacherSession, json: { title: '   ' }
    }), 400);
    await assertJsonError(api(`/api/courses/${validationCourse.id}/assignments`, {
        method: 'POST', session: teacherSession, json: { title: 'ITest Bad Due', due_date: '2026-02-30' }
    }), 400, /дата/i);
    await assertJsonError(api(`/api/courses/${validationCourse.id}/assignments`, {
        method: 'POST', session: teacherSession, json: { title: 'ITest Bad Due', due_date: '31.12.2026' }
    }), 400, /формат/i);
    await assertJsonError(api(`/api/courses/${validationCourse.id}/assignments`, {
        method: 'POST', session: teacherSession, json: { title: 'ITest Bad Desc', description: 10 }
    }), 400);

    const createdAssignment = await api(`/api/courses/${validationCourse.id}/assignments`, {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Validation Assignment', description: 'desc', due_date: '2026-12-31' }
    });
    assert.equal(createdAssignment.status, 201, JSON.stringify(createdAssignment.data));
    const validationAssignment = createdAssignment.data.assignment;

    await assertJsonError(api(`/api/assignments/${validationAssignment.id}`, {
        method: 'PUT', session: teacherSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}`, {
        method: 'PUT', session: teacherSession, json: { title: '  ' }
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}`, {
        method: 'PUT', session: teacherSession, json: { description: 12 }
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}`, {
        method: 'PUT', session: teacherSession, json: { due_date: '2026-13-01' }
    }), 400);
    await assertJsonError(api('/api/assignments/abc', {
        method: 'PUT', session: teacherSession, json: { title: 'Valid title' }
    }), 404);

    // Оцінювання
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
        method: 'POST', session: teacherSession, json: {}
    }), 400, /студент/i);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
        method: 'POST', session: teacherSession, json: { student_id: 'abc', score: 50 }
    }), 400);
    for (const badScore of [101, -1, 50.5, 'not-a-number']) {
        await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
            method: 'POST', session: teacherSession, json: { student_id: vStudent.id, score: badScore }
        }), 400, /Оцінка/);
    }
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
        method: 'POST',
        session: teacherSession,
        json: { student_id: vStudent.id, score: 50, feedback: { bad: true } }
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
        method: 'POST',
        session: teacherSession,
        json: { student_id: vStudent.id, score: 50, feedback: 'x'.repeat(5001) }
    }), 400);
    await assertJsonError(api('/api/assignments/abc/grade', {
        method: 'POST', session: teacherSession, json: { student_id: vStudent.id, score: 50 }
    }), 404);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
        method: 'PUT', session: teacherSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/grade`, {
        method: 'PUT', session: teacherSession, json: { student_id: vStudent.id, score: 50 }
    }), 404);

    // Коментарі
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/comments`, {
        method: 'POST', session: studentSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/comments`, {
        method: 'POST', session: studentSession, json: { text: '   ' }
    }), 400);
    await assertJsonError(api(`/api/assignments/${validationAssignment.id}/comments`, {
        method: 'POST', session: studentSession, json: { text: 'x'.repeat(5001) }
    }), 400);
    await assertJsonError(api('/api/assignments/abc/comments', {
        method: 'POST', session: studentSession, json: { text: 'hello' }
    }), 404);

    // Тести
    await assertJsonError(api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST', session: teacherSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST', session: teacherSession, json: { title: 'ITest Quiz', questions: [] }
    }), 400);
    await assertJsonError(api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST', session: teacherSession, json: { title: 'ITest Quiz', questions: [null] }
    }), 400);
    await assertJsonError(api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Quiz', questions: [{ question_text: 'Q', options: ['only one'], correct_option_index: 0 }] }
    }), 400);
    await assertJsonError(api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Quiz', questions: [{ question_text: '', options: ['a', 'b'], correct_option_index: 0 }] }
    }), 400);
    await assertJsonError(api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Quiz', questions: [{ question_text: 'Q', options: ['a', 'b'], correct_option_index: 2 }] }
    }), 400);
    await assertJsonError(api('/api/quizzes/course/abc', {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Quiz', questions: [{ question_text: 'Q', options: ['a', 'b'], correct_option_index: 0 }] }
    }), 404);

    const createdQuiz = await api(`/api/quizzes/course/${validationCourse.id}`, {
        method: 'POST',
        session: teacherSession,
        json: { title: 'ITest Validation Quiz', questions: [{ question_text: 'Q1', options: ['Yes', 'No'], correct_option_index: 0 }] }
    });
    assert.equal(createdQuiz.status, 201, JSON.stringify(createdQuiz.data));
    const validationQuizId = createdQuiz.data.quizId;

    await assertJsonError(api(`/api/quizzes/${validationQuizId}`, {
        method: 'PUT', session: teacherSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}`, {
        method: 'PUT', session: teacherSession, json: { title: '   ' }
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}`, {
        method: 'PUT', session: teacherSession, json: { description: 5 }
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}`, {
        method: 'PUT', session: teacherSession, json: { questions: [] }
    }), 400);
    await assertJsonError(api('/api/quizzes/abc', { session: teacherSession }), 404);

    const quizForSubmit = await api(`/api/quizzes/${validationQuizId}`, { session: teacherSession });
    assert.equal(quizForSubmit.status, 200, JSON.stringify(quizForSubmit.data));
    const questionId = quizForSubmit.data.questions[0].id;

    await assertJsonError(api(`/api/quizzes/${validationQuizId}/submit`, {
        method: 'POST', session: studentSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}/submit`, {
        method: 'POST', session: studentSession, json: { answers: [] }
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}/submit`, {
        method: 'POST', session: studentSession, json: { answers: {} }
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}/submit`, {
        method: 'POST', session: studentSession, json: { answers: { 999999: 1 } }
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}/submit`, {
        method: 'POST', session: studentSession, json: { answers: { [questionId]: 'abc' } }
    }), 400);
    await assertJsonError(api(`/api/quizzes/${validationQuizId}/submit`, {
        method: 'POST', session: studentSession, json: { answers: { [questionId]: 999999999 } }
    }), 400);

    // Профіль і пароль
    await assertJsonError(api('/api/users/profile', { method: 'PUT', session: studentSession, json: {} }), 400);
    await assertJsonError(api('/api/users/profile', { method: 'PUT', session: studentSession, json: { name: '  ' } }), 400);
    await assertJsonError(api('/api/users/profile', {
        method: 'PUT', session: studentSession, json: { name: 'Valid Name', email: 'bad' }
    }), 400);
    await assertJsonError(api('/api/users/profile', {
        method: 'PUT', session: studentSession, json: { email: 42 }
    }), 400);
    await assertJsonError(api('/api/users/my-submissions?courseId=abc', { session: studentSession }), 400);
    await assertJsonError(api('/api/users/password', { method: 'PUT', session: studentSession, json: {} }), 400);
    await assertJsonError(api('/api/users/password', {
        method: 'PUT', session: studentSession, json: { currentPassword: PASSWORD, newPassword: 'short' }
    }), 400);
    await assertJsonError(api('/api/users/password', {
        method: 'PUT', session: studentSession, json: { currentPassword: PASSWORD, newPassword: 'abcdefgh' }
    }), 400);
    await assertJsonError(api('/api/users/password', {
        method: 'PUT', session: studentSession, json: { currentPassword: 'WrongPass1', newPassword: 'GoodPass123' }
    }), 400);

    // Адміністрування
    await assertJsonError(api('/api/admin/users/abc/role', {
        method: 'PUT', session: adminSession, json: { role: 'teacher' }
    }), 404);
    await assertJsonError(api(`/api/admin/users/${vStudent.id}/role`, {
        method: 'PUT', session: adminSession, json: {}
    }), 400);
    await assertJsonError(api(`/api/admin/users/${vStudent.id}/role`, {
        method: 'PUT', session: adminSession, json: { role: 'superadmin' }
    }), 400);
    await assertJsonError(api('/api/admin/users/abc', { method: 'DELETE', session: adminSession }), 404);
    await assertJsonError(api('/api/admin/courses/abc', { method: 'DELETE', session: adminSession }), 404);

    // Публічні маршрути
    await assertJsonError(api('/api/public/courses/abc'), 404);
    await assertJsonError(api('/api/public/certificates/!bad!'), 404);
});

test('T4.1: errorHandler мапит SQL-помилки, приховує деталі та не логує секрети', async () => {
    const express = require('express');
    const { errorHandler } = require('../middlewares/errorHandler');
    const testApp = express();
    testApp.get('/db/:code', (req, res, next) => {
        const error = new Error(`db failure ${req.query.token || ''}`);
        error.code = req.params.code;
        next(error);
    });
    testApp.get('/boom', (req, res, next) => {
        next(new Error('super-secret-password from body'));
    });
    testApp.use(errorHandler);

    const testServer = testApp.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        testServer.once('listening', resolve);
        testServer.once('error', reject);
    });
    const testBase = `http://127.0.0.1:${testServer.address().port}`;
    const originalError = console.error;
    const logs = [];
    console.error = (...args) => {
        logs.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    };

    try {
        const expectations = [
            ['23505', 409, /вже існує/i],
            ['23503', 400, /Повʼязаний запис/i],
            ['23514', 400, /вимогам/i],
            ['23502', 400, /вимогам/i],
            ['22P02', 400, /формат/i],
            ['22001', 400, /формат/i]
        ];
        for (const [code, status, pattern] of expectations) {
            const response = await fetch(`${testBase}/db/${code}?token=query-secret-value`);
            assert.equal(response.status, status, `SQL code ${code}`);
            const body = await response.json();
            assert.match(body.error, pattern);
            assert.equal(JSON.stringify(body).includes('query-secret-value'), false);
        }

        const boom = await fetch(`${testBase}/boom?token=query-secret-value`);
        assert.equal(boom.status, 500);
        const boomBody = await boom.json();
        assert.equal(boomBody.error, 'Внутрішня помилка сервера.');
        assert.equal(JSON.stringify(boomBody).includes('super-secret-password'), false);
        assert.equal(JSON.stringify(boomBody).includes('query-secret-value'), false);

        const logText = logs.join('\n');
        assert.match(logText, /Unhandled server error/);
        assert.match(logText, /"path":"\/boom"/);
        assert.equal(logText.includes('super-secret-password'), false);
        assert.equal(logText.includes('query-secret-value'), false);
        assert.equal(logText.includes('db failure'), false);
    } finally {
        console.error = originalError;
        testServer.closeAllConnections?.();
        await new Promise((resolve) => testServer.close(resolve));
    }
});

test('T4.1: перевірка env і відмова старту з небезпечною production-конфігурацією', async () => {
    const { validateEnv, buildConfig } = require('../config/env');
    const { spawnSync } = require('child_process');
    const apiDir = path.join(__dirname, '..');

    const devErrors = validateEnv({});
    assert.ok(devErrors.some((error) => /JWT_SECRET is not defined/.test(error)));
    assert.ok(devErrors.some((error) => /DATABASE_URL is not defined/.test(error)));

    assert.deepEqual(validateEnv({ NODE_ENV: 'test' }), []);

    const prodErrors = validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@localhost:5432/edu',
        JWT_SECRET: 'secretkey',
        CORS_ORIGINS: 'https://edu.example'
    });
    assert.ok(prodErrors.some((error) => /unsafe default/.test(error)));
    assert.ok(prodErrors.some((error) => /at least 32/.test(error)));

    const missingCors = validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@localhost:5432/edu',
        JWT_SECRET: 'a'.repeat(40)
    });
    assert.ok(missingCors.some((error) => /CORS_ORIGINS is required/.test(error)));

    const testConfig = buildConfig({ NODE_ENV: 'test' });
    assert.deepEqual(testConfig.errors, []);
    assert.equal(testConfig.config.jwtSecret, 'test-jwt-secret');
    assert.ok(testConfig.config.corsOrigins.includes('http://localhost:5173'));
    assert.equal(testConfig.config.trustProxy, 1);

    const customConfig = buildConfig({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://user:pass@localhost:5432/edu',
        JWT_SECRET: 'dev-secret-value',
        CORS_ORIGINS: 'https://a.example, https://b.example',
        TRUST_PROXY: 'false'
    });
    assert.deepEqual(customConfig.errors, []);
    assert.deepEqual(customConfig.config.corsOrigins, ['https://a.example', 'https://b.example']);
    assert.equal(customConfig.config.trustProxy, false);
    assert.equal(buildConfig({ TRUST_PROXY: '2' }).config.trustProxy, 2);
    assert.equal(buildConfig({ TRUST_PROXY: '0' }).config.trustProxy, false);
    assert.equal(buildConfig({ TRUST_PROXY: 'true' }).config.trustProxy, 1);
    assert.equal(buildConfig({ TRUST_PROXY: '' }).config.trustProxy, 1);

    const runEnvProbe = (overrides) => spawnSync(
        process.execPath,
        ['-e', "require('./config/env')"],
        {
            cwd: apiDir,
            env: {
                ...process.env,
                NODE_ENV: 'production',
                DATABASE_URL: 'postgres://u:p@localhost:5432/edu',
                ...overrides
            },
            encoding: 'utf8'
        }
    );

    const refusedUnsafe = runEnvProbe({
        JWT_SECRET: 'secretkey',
        CORS_ORIGINS: 'https://edu.example'
    });
    assert.equal(refusedUnsafe.status, 1);
    assert.match(refusedUnsafe.stderr, /FATAL ERROR/);
    assert.match(refusedUnsafe.stderr, /JWT_SECRET/);
    assert.equal(refusedUnsafe.stderr.includes('secretkey'), false);

    const refusedCors = runEnvProbe({
        JWT_SECRET: 'a'.repeat(40),
        CORS_ORIGINS: ''
    });
    assert.equal(refusedCors.status, 1);
    assert.match(refusedCors.stderr, /CORS_ORIGINS/);

    const refusedMissingSecret = runEnvProbe({
        JWT_SECRET: '   ',
        CORS_ORIGINS: 'https://edu.example'
    });
    assert.equal(refusedMissingSecret.status, 1);
    assert.match(refusedMissingSecret.stderr, /JWT_SECRET is not defined/);

    const safeProduction = runEnvProbe({
        JWT_SECRET: 'a'.repeat(48),
        CORS_ORIGINS: 'https://edu.example'
    });
    assert.equal(safeProduction.status, 0, safeProduction.stderr);
});

test('T6.1: політика пароля, версія сесії та атрибути cookie', async () => {
    const authService = require('../services/authService');
    const jwt = require('jsonwebtoken');
    const env = require('../config/env');

    // Політика пароля перевіряється і на рівні сервісу, не лише express-validator
    const serviceWeak = await authService.register({
        name: 'ITest T61 Service Weak',
        email: makeEmail('t61serviceweak'),
        password: 'abcdef',
        role: 'student'
    });
    assert.equal(serviceWeak.status, 400);
    assert.match(serviceWeak.body.error, /цифр/);

    const tooLong = await api('/api/auth/register', {
        method: 'POST',
        json: {
            name: 'ITest T61 Too Long',
            email: makeEmail('t61toolong'),
            password: `a1${'x'.repeat(130)}`,
            role: 'student'
        }
    });
    assert.equal(tooLong.status, 400);

    const email = makeEmail('t61session');
    const registerRes = await api('/api/auth/register', {
        method: 'POST',
        json: { name: 'ITest T61 Session', email, password: PASSWORD, role: 'student' }
    });
    assert.equal(registerRes.status, 201, JSON.stringify(registerRes.data));
    const userId = registerRes.data.user.id;

    // Після реєстрації token_version = 0; логін виставляє безпечні cookie
    const jar = new Session();
    const csrfToken = await fetchCsrfToken(jar);
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Cookie: jar.cookieHeader(),
            'X-CSRF-Token': csrfToken
        },
        body: JSON.stringify({ email, password: PASSWORD }),
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(loginRes.status, 200);
    const tokenSetCookie = loginRes.headers.getSetCookie().find((cookie) => cookie.startsWith('token='));
    assert.ok(tokenSetCookie, 'cookie token має бути встановлена');
    assert.match(tokenSetCookie, /HttpOnly/i);
    assert.match(tokenSetCookie, /SameSite=Lax/i);
    assert.match(tokenSetCookie, /Path=\//i);
    assert.match(tokenSetCookie, /Max-Age=86400/i);
    jar.absorb(loginRes);

    const decoded = jwt.verify(jar.cookies.get('token'), env.jwtSecret);
    assert.equal(decoded.id, userId);
    assert.equal(decoded.tv, 0);

    const profileOk = await api('/api/users/profile', { session: jar });
    assert.equal(profileOk.status, 200);

    // JWT без версії сесії або з іншою версією відхиляється
    const legacyToken = jwt.sign({ id: userId, role: 'student' }, env.jwtSecret, { expiresIn: '1h' });
    const legacyProfile = await fetch(`${baseUrl}/api/users/profile`, {
        headers: { Cookie: `token=${legacyToken}` },
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(legacyProfile.status, 401);

    const staleVersionToken = jwt.sign({ id: userId, role: 'student', tv: 99 }, env.jwtSecret, { expiresIn: '1h' });
    const staleVersionProfile = await fetch(`${baseUrl}/api/users/profile`, {
        headers: { Cookie: `token=${staleVersionToken}` },
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(staleVersionProfile.status, 401);

    // Зміна пароля інкрементує token_version і інвалідує попередню сесію
    const newPassword = 'Changed456!';
    const changeRes = await api('/api/users/password', {
        method: 'PUT',
        session: jar,
        json: { currentPassword: PASSWORD, newPassword }
    });
    assert.equal(changeRes.status, 200, JSON.stringify(changeRes.data));

    const staleAfterChange = await api('/api/users/profile', { session: jar });
    assert.equal(staleAfterChange.status, 401);

    const oldPassLogin = await api('/api/auth/login', {
        method: 'POST',
        json: { email, password: PASSWORD }
    });
    assert.equal(oldPassLogin.status, 401);

    const newJar = new Session();
    const newLogin = await api('/api/auth/login', {
        method: 'POST',
        session: newJar,
        json: { email, password: newPassword }
    });
    assert.equal(newLogin.status, 200);
    const newDecoded = jwt.verify(newJar.cookies.get('token'), env.jwtSecret);
    assert.equal(newDecoded.tv, 1);

    const logoutRes = await api('/api/auth/logout', { method: 'POST', session: newJar });
    assert.equal(logoutRes.status, 200);
    assert.equal(newJar.cookies.has('token'), false);
});

test('T6.2: security headers, CSRF, CORS і rate limiting', async () => {
    const express = require('express');
    const { createRateLimiter } = require('../middlewares/rateLimit');
    const { buildConfig } = require('../config/env');

    // Helmet і CSRF-cookie
    const csrfJar = new Session();
    const csrfRes = await fetch(`${baseUrl}/api/auth/csrf`, {
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(csrfRes.status, 200);
    const csrfBody = await csrfRes.json();
    assert.match(csrfBody.csrfToken, /^[a-f0-9]{64}$/);
    assert.equal(csrfRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csrfRes.headers.get('x-powered-by'), null);
    assert.equal(csrfRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.ok(csrfRes.headers.get('content-security-policy'));
    const csrfCookie = csrfRes.headers.getSetCookie().find((cookie) => cookie.startsWith('csrf_token='));
    assert.ok(csrfCookie);
    assert.match(csrfCookie, /HttpOnly/i);
    assert.match(csrfCookie, /SameSite=Lax/i);
    csrfJar.absorb(csrfRes);
    const csrfToken = csrfJar.cookies.get('csrf_token');
    assert.equal(csrfToken, csrfBody.csrfToken);

    // POST без CSRF-токена або з чужим токеном відхиляється
    const loginBody = JSON.stringify({ email: s1.email, password: PASSWORD });
    const noCsrf = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `csrf_token=${csrfToken}` },
        body: loginBody,
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(noCsrf.status, 403);
    assert.equal((await noCsrf.json()).code, 'CSRF_INVALID');

    const wrongCsrf = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Cookie: `csrf_token=${csrfToken}`,
            'X-CSRF-Token': 'f'.repeat(64)
        },
        body: loginBody,
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(wrongCsrf.status, 403);
    assert.equal((await wrongCsrf.json()).code, 'CSRF_INVALID');

    const validCsrf = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Cookie: `csrf_token=${csrfToken}`,
            'X-CSRF-Token': csrfToken
        },
        body: loginBody,
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(validCsrf.status, 200);

    // CORS дозволяє лише налаштований origin
    const allowedOrigin = buildConfig({ NODE_ENV: 'test' }).config.corsOrigins[0];
    assert.equal(allowedOrigin, 'http://localhost:5173');
    const corsAllowed = await fetch(`${baseUrl}/api/auth/csrf`, {
        headers: { Origin: allowedOrigin },
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(corsAllowed.headers.get('access-control-allow-origin'), allowedOrigin);
    assert.equal(corsAllowed.headers.get('access-control-allow-credentials'), 'true');
    const corsDenied = await fetch(`${baseUrl}/api/auth/csrf`, {
        headers: { Origin: 'https://evil.example' },
        signal: AbortSignal.timeout(20000)
    });
    assert.equal(corsDenied.headers.get('access-control-allow-origin'), null);

    // Дефолтні CORS-домени більше не містять production Vercel-адрес
    const testConfig = buildConfig({ NODE_ENV: 'test' });
    assert.deepEqual(testConfig.config.corsOrigins, ['http://localhost:5173']);
    assert.ok(testConfig.config.rateLimit.authMax > 0);
    assert.ok(testConfig.config.rateLimit.uploadMax > 0);

    const customConfig = buildConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@localhost:5432/edu',
        JWT_SECRET: 'a'.repeat(48),
        CORS_ORIGINS: 'https://edu.example',
        RATE_LIMIT_AUTH_MAX: '7',
        RATE_LIMIT_UPLOAD_MAX: '9'
    });
    assert.deepEqual(customConfig.errors, []);
    assert.deepEqual(customConfig.config.corsOrigins, ['https://edu.example']);
    assert.equal(customConfig.config.rateLimit.authMax, 7);
    assert.equal(customConfig.config.rateLimit.uploadMax, 9);

    // Rate limiter повертає 429 після вичерпання ліміту
    const limiterApp = express();
    limiterApp.use(createRateLimiter({
        windowMs: 60 * 1000,
        limit: 2,
        message: 'Занадто багато спроб.'
    }));
    limiterApp.get('/ping', (req, res) => res.json({ ok: true }));
    const limiterServer = limiterApp.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        limiterServer.once('listening', resolve);
        limiterServer.once('error', reject);
    });
    try {
        const limiterUrl = `http://127.0.0.1:${limiterServer.address().port}/ping`;
        const first = await fetch(limiterUrl);
        const second = await fetch(limiterUrl);
        const third = await fetch(limiterUrl);
        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        assert.equal(third.status, 429);
        assert.equal((await third.json()).error, 'Занадто багато спроб.');
        await Promise.all([first.arrayBuffer(), second.arrayBuffer()]);
    } finally {
        limiterServer.closeAllConnections?.();
        await new Promise((resolve) => limiterServer.close(resolve));
    }
});

test('T6.3: санітизація HTML, обмеження довжин і текстовий рендер', async () => {
    const xssPayload = '<p>Допустимий <strong>текст</strong></p><script>alert(1)</script>'
        + '<img src="https://example.com/a.png" onerror="alert(2)">'
        + '<a href="javascript:alert(3)">bad</a>'
        + '<a href="https://example.com" target="_blank">ok</a>'
        + '<iframe src="https://evil.example"></iframe><svg onload="alert(4)"></svg>';

    const createdCourse = await api('/api/courses', {
        method: 'POST',
        session: t1.session,
        json: { title: `ITest T63 Course ${stamp}`, description: xssPayload }
    });
    assert.equal(createdCourse.status, 201, JSON.stringify(createdCourse.data));
    const course = createdCourse.data.course;
    assert.match(course.description, /<p>Допустимий <strong>текст<\/strong><\/p>/);
    assert.equal(course.description.includes('<script'), false);
    assert.equal(course.description.includes('alert(1)'), false);
    assert.equal(course.description.includes('onerror'), false);
    assert.equal(course.description.includes('javascript:'), false);
    assert.equal(course.description.includes('<iframe'), false);
    assert.equal(course.description.includes('<svg'), false);
    assert.match(course.description, /href="https:\/\/example\.com"/);
    assert.match(course.description, /rel="noopener noreferrer"/);

    const fetchedCourse = await api(`/api/courses/${course.id}`, { session: t1.session });
    assert.equal(fetchedCourse.status, 200);
    assert.equal(fetchedCourse.data.description, course.description);

    const updatedCourse = await api(`/api/courses/${course.id}`, {
        method: 'PUT',
        session: t1.session,
        json: { description: '<p>Оновлено</p><img src="x" onerror="alert(5)">' }
    });
    assert.equal(updatedCourse.status, 200, JSON.stringify(updatedCourse.data));
    assert.equal(updatedCourse.data.course.description.includes('onerror'), false);
    assert.match(updatedCourse.data.course.description, /<p>Оновлено<\/p>/);

    const longCourseTitle = await api('/api/courses', {
        method: 'POST',
        session: t1.session,
        json: { title: 'a'.repeat(256), description: '' }
    });
    assert.equal(longCourseTitle.status, 400);
    const longCourseDescription = await api('/api/courses', {
        method: 'POST',
        session: t1.session,
        json: { title: `ITest T63 Long Course ${stamp}`, description: 'd'.repeat(50001) }
    });
    assert.equal(longCourseDescription.status, 400);

    const createdAssignment = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: t1.session,
        form: makeForm({
            title: 'ITest T63 Assignment',
            description: '<p>Опис завдання</p><script>alert(6)</script><img src="x" onerror="alert(7)">',
            due_date: '2027-12-31'
        })
    });
    assert.equal(createdAssignment.status, 201, JSON.stringify(createdAssignment.data));
    const assignment = createdAssignment.data.assignment;
    assert.match(assignment.description, /<p>Опис завдання<\/p>/);
    assert.equal(assignment.description.includes('<script'), false);
    assert.equal(assignment.description.includes('onerror'), false);

    const longAssignmentTitle = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: t1.session,
        form: makeForm({ title: 't'.repeat(256), description: '', due_date: '2027-12-31' })
    });
    assert.equal(longAssignmentTitle.status, 400);
    const longAssignmentDescription = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: t1.session,
        form: makeForm({
            title: 'ITest T63 Long Assignment',
            description: 'd'.repeat(50001),
            due_date: '2027-12-31'
        })
    });
    assert.equal(longAssignmentDescription.status, 400);

    const createdQuiz = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'ITest T63 Quiz',
            description: '<p>Опис тесту</p><img src="x" onerror="alert(8)">',
            questions: [{ question_text: '1+1?', options: ['2', '3'], correct_option_index: 0 }]
        }
    });
    assert.equal(createdQuiz.status, 201, JSON.stringify(createdQuiz.data));
    const fetchedQuiz = await api(`/api/quizzes/${createdQuiz.data.quizId}`, { session: t1.session });
    assert.equal(fetchedQuiz.status, 200);
    assert.match(fetchedQuiz.data.description, /<p>Опис тесту<\/p>/);
    assert.equal(fetchedQuiz.data.description.includes('onerror'), false);

    const quizUpdate = await api(`/api/quizzes/${createdQuiz.data.quizId}`, {
        method: 'PUT',
        session: t1.session,
        json: { description: '<p>Новий опис</p><script>alert(9)</script>' }
    });
    assert.equal(quizUpdate.status, 200, JSON.stringify(quizUpdate.data));
    assert.match(quizUpdate.data.quiz.description, /<p>Новий опис<\/p>/);
    assert.equal(quizUpdate.data.quiz.description.includes('<script'), false);

    const quizLongTitle = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'q'.repeat(256),
            description: '',
            questions: [{ question_text: '1+1?', options: ['2', '3'], correct_option_index: 0 }]
        }
    });
    assert.equal(quizLongTitle.status, 400);
    const quizLongQuestion = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'ITest T63 Long Question',
            description: '',
            questions: [{ question_text: 'q'.repeat(2001), options: ['2', '3'], correct_option_index: 0 }]
        }
    });
    assert.equal(quizLongQuestion.status, 400);
    const quizLongOption = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'ITest T63 Long Option',
            description: '',
            questions: [{ question_text: '1+1?', options: ['o'.repeat(1001), '3'], correct_option_index: 0 }]
        }
    });
    assert.equal(quizLongOption.status, 400);
    const quizLongDescription = await api(`/api/quizzes/course/${course.id}`, {
        method: 'POST',
        session: t1.session,
        json: {
            title: 'ITest T63 Long Description',
            description: 'd'.repeat(50001),
            questions: [{ question_text: '1+1?', options: ['2', '3'], correct_option_index: 0 }]
        }
    });
    assert.equal(quizLongDescription.status, 400);

    // Коментар зберігається й повертається як текст (React рендерить його як текст, не HTML)
    const rawComment = '<script>alert(10)</script> & <b>bold</b>';
    const commentRes = await api(`/api/assignments/${assignment.id}/comments`, {
        method: 'POST',
        session: t1.session,
        json: { text: rawComment }
    });
    assert.equal(commentRes.status, 201, JSON.stringify(commentRes.data));
    assert.equal(commentRes.data.comment.text, rawComment);
    const commentsList = await api(`/api/courses/${course.id}/comments`, { session: t1.session });
    assert.equal(commentsList.status, 200);
    assert.equal(commentsList.data.find((item) => item.id === commentRes.data.comment.id).text, rawComment);
});

test('T6.4: уніфіковані ліміти/типи завантажень, безпечна віддача та очищення файлів', async () => {
    const {
        MATERIAL_MAX_SIZE_BYTES,
        SUBMISSION_MAX_SIZE_BYTES,
        AVATAR_MAX_SIZE_BYTES
    } = require('../config/cloudinary');
    assert.equal(MATERIAL_MAX_SIZE_BYTES, 10 * 1024 * 1024);
    assert.equal(SUBMISSION_MAX_SIZE_BYTES, 5 * 1024 * 1024);
    assert.equal(AVATAR_MAX_SIZE_BYTES, 2 * 1024 * 1024);

    const teacher = await registerUser('t64teacher', 'ITest T64 Teacher', 'teacher');
    const teacherSession = await loginUser(teacher);
    const student = await registerUser('t64student', 'ITest T64 Student', 'student');
    const studentSession = await loginUser(student);

    const courseRes = await api('/api/courses', {
        method: 'POST',
        session: teacherSession,
        json: { title: `ITest T64 Course ${stamp}`, description: '' }
    });
    assert.equal(courseRes.status, 201, JSON.stringify(courseRes.data));
    const course = courseRes.data.course;
    const enrollRes = await api(`/api/courses/${course.id}/enroll`, {
        method: 'POST',
        session: studentSession
    });
    assert.equal(enrollRes.status, 201, JSON.stringify(enrollRes.data));

    const assignmentRes = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: teacherSession,
        form: makeForm({ title: 'ITest T64 Work', description: 'x', due_date: '2027-12-31' })
    });
    assert.equal(assignmentRes.status, 201, JSON.stringify(assignmentRes.data));
    const assignment = assignmentRes.data.assignment;

    const uploadsBeforeInvalid = uploadListing().length;
    const invalidFiles = [
        { name: 'evil.html', content: '<html></html>', type: 'text/html' },
        { name: 'script.js', content: 'alert(1)', type: 'application/javascript' },
        { name: 'shell.php', content: '<?php echo 1;', type: 'application/x-php' },
        { name: 'vector.svg', content: '<svg></svg>', type: 'image/svg+xml' },
        { name: 'archive.exe', content: 'MZ', type: 'application/octet-stream' },
        { name: 'double.pdf.exe', content: 'MZ', type: 'application/pdf' },
        { name: 'double.html.zip', content: 'PK', type: 'application/zip' },
        { name: 'disguised.pdf', content: 'not a pdf', type: 'image/png' }
    ];
    for (const file of invalidFiles) {
        const res = await api(`/api/courses/${course.id}/assignments`, {
            method: 'POST',
            session: teacherSession,
            form: makeForm(
                { title: `ITest T64 Bad ${file.name}`, description: 'x', due_date: '2027-12-31' },
                { field: 'file', ...file }
            )
        });
        assert.equal(res.status, 400, `invalid material ${file.name}: ${JSON.stringify(res.data)}`);
        assert.equal(typeof res.data.error, 'string');
    }
    for (const file of [
        { name: 'page.html', content: '<html></html>', type: 'text/html' },
        { name: 'run.exe', content: 'MZ', type: 'application/octet-stream' },
        { name: 'double.html.pdf', content: 'x', type: 'application/pdf' }
    ]) {
        const res = await api(`/api/assignments/${assignment.id}/submit`, {
            method: 'POST',
            session: studentSession,
            form: makeForm({}, { field: 'file', ...file })
        });
        assert.equal(res.status, 400, `invalid submission ${file.name}: ${JSON.stringify(res.data)}`);
    }
    assert.equal(uploadListing().length, uploadsBeforeInvalid);

    const oversizedMaterial = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: teacherSession,
        form: makeForm(
            { title: 'ITest T64 Big Material', description: 'x', due_date: '2027-12-31' },
            {
                field: 'file',
                name: 'big-material.pdf',
                content: Buffer.alloc(MATERIAL_MAX_SIZE_BYTES + 1, 0),
                type: 'application/pdf'
            }
        )
    });
    assert.equal(oversizedMaterial.status, 400);
    assert.match(oversizedMaterial.data.error, /10 МБ/);

    const oversizedSubmission = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: studentSession,
        form: makeForm({}, {
            field: 'file',
            name: 'big-work.pdf',
            content: Buffer.alloc(SUBMISSION_MAX_SIZE_BYTES + 1, 0),
            type: 'application/pdf'
        })
    });
    assert.equal(oversizedSubmission.status, 400);
    assert.match(oversizedSubmission.data.error, /5 МБ/);
    assert.equal(uploadListing().length, uploadsBeforeInvalid);

    // Валідний матеріал віддається з безпечними заголовками
    const materialRes = await api(`/api/courses/${course.id}/assignments`, {
        method: 'POST',
        session: teacherSession,
        form: makeForm(
            { title: 'ITest T64 Material', description: 'pdf', due_date: '2027-12-31' },
            { field: 'file', name: 'lesson.PDF', content: '%PDF-1.4 test', type: 'application/pdf' }
        )
    });
    assert.equal(materialRes.status, 201, JSON.stringify(materialRes.data));
    const materialUrl = materialRes.data.assignment.file_url;
    assert.match(materialUrl, /^\/uploads\/[A-Za-z0-9._-]+\.pdf$/);
    trackUpload(materialUrl);
    assert.equal(fs.existsSync(path.join(UPLOADS_DIR, path.basename(materialUrl))), true);

    const servedMaterial = await fetch(`${baseUrl}${materialUrl}`);
    assert.equal(servedMaterial.status, 200);
    assert.equal(servedMaterial.headers.get('x-content-type-options'), 'nosniff');
    assert.match(servedMaterial.headers.get('content-disposition') || '', /^attachment;/);
    assert.match(servedMaterial.headers.get('content-type') || '', /^application\/pdf/);
    assert.match(servedMaterial.headers.get('content-security-policy') || '', /sandbox/);
    await servedMaterial.arrayBuffer();

    // Повторна здача роботи прибирає попередній файл студента
    const firstSubmit = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: studentSession,
        form: makeForm({}, { field: 'file', name: 'first.txt', content: 'first work', type: 'text/plain' })
    });
    assert.equal(firstSubmit.status, 200, JSON.stringify(firstSubmit.data));
    const firstUrl = firstSubmit.data.submission.file_url;
    trackUpload(firstUrl);
    const firstPath = path.join(UPLOADS_DIR, path.basename(firstUrl));
    assert.equal(fs.existsSync(firstPath), true);

    const secondSubmit = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: studentSession,
        form: makeForm({}, { field: 'file', name: 'second.txt', content: 'second work', type: 'text/plain' })
    });
    assert.equal(secondSubmit.status, 200, JSON.stringify(secondSubmit.data));
    const secondUrl = secondSubmit.data.submission.file_url;
    trackUpload(secondUrl);
    assert.notEqual(secondUrl, firstUrl);
    assert.equal(fs.existsSync(firstPath), false);
    assert.equal(fs.existsSync(path.join(UPLOADS_DIR, path.basename(secondUrl))), true);

    // Видалення користувача адміністратором прибирає його аватар і файли робіт
    const cleanupUser = await registerUser('t64cleanup', 'ITest T64 Cleanup', 'student');
    const cleanupSession = await loginUser(cleanupUser);
    const minimalPng = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64'
    );
    const avatarRes = await api('/api/users/avatar', {
        method: 'POST',
        session: cleanupSession,
        form: makeForm({}, { field: 'avatar', name: 'avatar.png', content: minimalPng, type: 'image/png' })
    });
    assert.equal(avatarRes.status, 200, JSON.stringify(avatarRes.data));
    trackUpload(avatarRes.data.avatar_url);
    const avatarPath = path.join(UPLOADS_DIR, path.basename(avatarRes.data.avatar_url));
    assert.equal(fs.existsSync(avatarPath), true);

    const cleanupEnroll = await api(`/api/courses/${course.id}/enroll`, {
        method: 'POST',
        session: cleanupSession
    });
    assert.equal(cleanupEnroll.status, 201, JSON.stringify(cleanupEnroll.data));
    const cleanupSubmit = await api(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        session: cleanupSession,
        form: makeForm({}, { field: 'file', name: 'cleanup.txt', content: 'cleanup', type: 'text/plain' })
    });
    assert.equal(cleanupSubmit.status, 200, JSON.stringify(cleanupSubmit.data));
    trackUpload(cleanupSubmit.data.submission.file_url);
    const cleanupFilePath = path.join(UPLOADS_DIR, path.basename(cleanupSubmit.data.submission.file_url));
    assert.equal(fs.existsSync(cleanupFilePath), true);

    const deleteUserRes = await api(`/api/admin/users/${cleanupUser.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteUserRes.status, 200, JSON.stringify(deleteUserRes.data));
    assert.equal(fs.existsSync(avatarPath), false);
    assert.equal(fs.existsSync(cleanupFilePath), false);
});

test('T6.5: журнал адмін-аудиту та перевірка прав на admin-маршрутах', async () => {
    const adminEndpoints = [
        ['GET', '/api/admin/users'],
        ['GET', '/api/admin/audit-logs'],
        ['PUT', '/api/admin/users/999999999/role', { role: 'teacher' }],
        ['DELETE', '/api/admin/users/999999999'],
        ['DELETE', '/api/admin/courses/999999999']
    ];
    for (const [method, pathname, json] of adminEndpoints) {
        const unauth = await api(pathname, { method, json });
        assert.equal(unauth.status, 401, `unauth ${method} ${pathname}`);
        const asTeacher = await api(pathname, { method, session: t1.session, json });
        assert.equal(asTeacher.status, 403, `teacher ${method} ${pathname}`);
        const asStudent = await api(pathname, { method, session: s1.session, json });
        assert.equal(asStudent.status, 403, `student ${method} ${pathname}`);
    }

    const tempUser = await registerUser('t65role', 'ITest T65 Role', 'student');
    const invalidRole = await api(`/api/admin/users/${tempUser.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'superadmin' }
    });
    assert.equal(invalidRole.status, 400);
    const missingRole = await api(`/api/admin/users/${tempUser.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: {}
    });
    assert.equal(missingRole.status, 400);

    const selfRole = await api(`/api/admin/users/${admin.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(selfRole.status, 403);
    const selfDelete = await api(`/api/admin/users/${admin.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(selfDelete.status, 403);

    const promote = await api(`/api/admin/users/${tempUser.id}/role`, {
        method: 'PUT',
        session: adminSession,
        json: { role: 'teacher' }
    });
    assert.equal(promote.status, 200, JSON.stringify(promote.data));

    const logsRes = await api('/api/admin/audit-logs?limit=50', { session: adminSession });
    assert.equal(logsRes.status, 200);
    assert.ok(Array.isArray(logsRes.data));
    const roleLog = logsRes.data.find((log) => log.action === 'user.role.update' && log.target_id === tempUser.id);
    assert.ok(roleLog, 'audit log user.role.update має існувати');
    assert.equal(roleLog.actor_id, admin.id);
    assert.equal(roleLog.actor_email, admin.email);
    assert.equal(roleLog.actor_role, 'admin');
    assert.equal(roleLog.target_type, 'user');
    assert.equal(roleLog.details.old_role, 'student');
    assert.equal(roleLog.details.new_role, 'teacher');
    assert.equal(roleLog.details.email, tempUser.email);
    assert.ok(roleLog.created_at);
    for (let i = 1; i < logsRes.data.length; i++) {
        assert.ok(new Date(logsRes.data[i - 1].created_at) >= new Date(logsRes.data[i].created_at));
    }
    const limitedLogs = await api('/api/admin/audit-logs?limit=2', { session: adminSession });
    assert.equal(limitedLogs.status, 200);
    assert.equal(limitedLogs.data.length, 2);

    const deleteUserRes = await api(`/api/admin/users/${tempUser.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteUserRes.status, 200, JSON.stringify(deleteUserRes.data));
    const logsAfterDelete = await api('/api/admin/audit-logs?limit=20', { session: adminSession });
    const deleteLog = logsAfterDelete.data.find((log) => log.action === 'user.delete' && log.target_id === tempUser.id);
    assert.ok(deleteLog, 'audit log user.delete має існувати');
    assert.equal(deleteLog.actor_email, admin.email);
    assert.equal(deleteLog.details.email, tempUser.email);
    assert.equal(deleteLog.details.role, 'teacher');

    const tempCourseRes = await api('/api/courses', {
        method: 'POST',
        session: t1.session,
        json: { title: `ITest T65 Delete ${stamp}`, description: '' }
    });
    assert.equal(tempCourseRes.status, 201, JSON.stringify(tempCourseRes.data));
    const tempCourse = tempCourseRes.data.course;
    const deleteCourseRes = await api(`/api/admin/courses/${tempCourse.id}`, {
        method: 'DELETE',
        session: adminSession
    });
    assert.equal(deleteCourseRes.status, 200, JSON.stringify(deleteCourseRes.data));
    const logsAfterCourse = await api('/api/admin/audit-logs?limit=20', { session: adminSession });
    const courseLog = logsAfterCourse.data.find((log) => log.action === 'course.delete' && log.target_id === tempCourse.id);
    assert.ok(courseLog, 'audit log course.delete має існувати');
    assert.equal(courseLog.actor_email, admin.email);
    assert.equal(courseLog.target_type, 'course');
    assert.equal(courseLog.details.title, tempCourse.title);
    assert.equal(courseLog.details.teacher_id, t1.id);
});
