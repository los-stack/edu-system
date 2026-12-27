const express = require('express');
const router = express.Router();
const db = require('../config/db');
const authMiddleware = require('../middlewares/authMiddleware'); 
const bcrypt = require('bcrypt'); 
const multer = require('multer'); 
const path = require('path');   
const { body, validationResult } = require('express-validator');
const { parseId } = require('../utils/access');
const { APP_TIME_ZONE, getDateInTimeZone } = require('../utils/dates');
const { getStudentProgress } = require('../utils/progress');

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'uploads/'); 
    },
    filename: function (req, file, cb) {
        cb(null, 'avatar-' + req.user.id + '-' + Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

router.get('/profile', authMiddleware, async (req, res) => {
    try {
        const userResult = await db.query(
            'SELECT id, name, email, role, avatar_url, created_at FROM users WHERE id = $1', 
            [req.user.id]
        );
        
        if (userResult.rows.length === 0) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        res.json(userResult.rows[0]);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
});

const validateProfileUpdate = [
    body('name')
        .optional()
        .isString().withMessage('Імʼя має бути рядком')
        .bail()
        .trim()
        .isLength({ min: 2, max: 50 }).withMessage('Імʼя має бути від 2 до 50 символів'),

    body('email')
        .optional()
        .isString().withMessage('Email має бути рядком')
        .bail()
        .trim()
        .isLength({ max: 255 }).withMessage('Email занадто довгий')
        .bail()
        .isEmail().withMessage('Некоректний формат email-адреси'),

    (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: errors.array()[0].msg });
        }

        const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        if (payload.name === undefined && payload.email === undefined) {
            return res.status(400).json({ error: 'Вкажіть імʼя або email для оновлення' });
        }

        req.body = payload;
        next();
    }
];

router.put('/profile', authMiddleware, validateProfileUpdate, async (req, res) => {
    try {
        const userId = req.user.id;
        const currentRes = await db.query(
            'SELECT id, name, email FROM users WHERE id = $1',
            [userId]
        );
        if (currentRes.rows.length === 0) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        const current = currentRes.rows[0];
        const nextName = req.body.name !== undefined ? req.body.name : current.name;
        const nextEmail = req.body.email !== undefined ? req.body.email : current.email;

        if (nextEmail !== current.email) {
            const duplicateRes = await db.query(
                'SELECT id FROM users WHERE email = $1 AND id <> $2',
                [nextEmail, userId]
            );
            if (duplicateRes.rows.length > 0) {
                return res.status(400).json({ error: 'Користувач з таким email вже існує' });
            }
        }

        const updatedRes = await db.query(
            `UPDATE users
             SET name = $1, email = $2
             WHERE id = $3
             RETURNING id, name, email, role, avatar_url, created_at`,
            [nextName, nextEmail, userId]
        );

        res.json({
            message: 'Профіль успішно оновлено!',
            user: updatedRes.rows[0]
        });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Користувач з таким email вже існує' });
        }
        console.error(error.message);
        res.status(500).json({ error: 'Помилка сервера при оновленні профілю' });
    }
});

router.get('/my-grades', authMiddleware, async (req, res) => {
    try {
        const studentId = req.user.id;

        const query = `
            SELECT 
                c.title as course_title, 
                a.title as item_title, 
                g.score, 
                g.feedback, 
                g.created_at as created_at,
                'assignment' as type
            FROM grades g
            JOIN assignments a ON g.assignment_id = a.id
            JOIN courses c ON a.course_id = c.id
            WHERE g.student_id = $1
            
            UNION ALL
            
            SELECT 
                c.title as course_title, 
                q.title as item_title, 
                qr.score, 
                NULL as feedback, 
                qr.completed_at as created_at, 
                'quiz' as type
            FROM quiz_results qr
            JOIN quizzes q ON qr.quiz_id = q.id
            JOIN courses c ON q.course_id = c.id
            WHERE qr.student_id = $1
            
            ORDER BY created_at DESC NULLS LAST
        `;
        
        const results = await db.query(query, [studentId]);
        res.json(results.rows);
    } catch (error) {
        console.error('Помилка при отриманні щоденника:', error);
        res.status(500).json({ error: 'Помилка сервера при формуванні щоденника' });
    }
});

router.get('/my-deadlines', authMiddleware, async (req, res) => {
    try {
        const studentId = req.user.id;
        const todayInAppZone = getDateInTimeZone(new Date(), APP_TIME_ZONE);

        const query = `
            SELECT a.id, a.title, a.due_date, c.title AS course_title
            FROM assignments a
            JOIN enrollments e ON a.course_id = e.course_id
            JOIN courses c ON a.course_id = c.id
            WHERE e.student_id = $1
              AND a.due_date IS NOT NULL
              AND a.due_date >= $2::date
            ORDER BY a.due_date ASC, a.id ASC
        `;

        const deadlines = await db.query(query, [studentId, todayInAppZone]);
        res.json(deadlines.rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при отриманні дедлайнів' });
    }
});

router.get('/my-enrollments', authMiddleware, async (req, res) => {
    try {
        const result = await db.query('SELECT course_id FROM enrollments WHERE student_id = $1', [req.user.id]);
        
        const enrolledIds = result.rows.map(row => row.course_id);
        
        res.json(enrolledIds);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Помилка отримання підписок' });
    }
});

router.get('/my-submissions', authMiddleware, async (req, res) => {
    try {
        const courseIdParam = req.query.courseId;
        let courseId = null;
        if (courseIdParam !== undefined && courseIdParam !== '') {
            courseId = parseId(courseIdParam);
            if (!courseId) {
                return res.status(400).json({ error: 'Некоректний ідентифікатор курсу' });
            }
        }

        const params = [req.user.id];
        let courseFilter = '';
        if (courseId) {
            params.push(courseId);
            courseFilter = 'AND a.course_id = $2';
        }

        const result = await db.query(`
            SELECT
                s.assignment_id,
                s.student_id,
                s.file_url,
                s.submitted_at,
                g.score,
                g.feedback,
                a.course_id
            FROM submissions s
            JOIN assignments a ON a.id = s.assignment_id
            LEFT JOIN grades g ON g.assignment_id = s.assignment_id AND g.student_id = s.student_id
            WHERE s.student_id = $1 ${courseFilter}
            ORDER BY s.submitted_at DESC
        `, params);

        res.json(result.rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при отриманні власних зданих робіт' });
    }
});

router.post('/avatar', authMiddleware, upload.single('avatar'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Файл не завантажено' });
    }
    
    const avatarUrl = `/uploads/${req.file.filename}`;
    
    try {
        await db.query('UPDATE users SET avatar_url = $1 WHERE id = $2', [avatarUrl, req.user.id]);
        res.json({ avatar_url: avatarUrl, message: 'Аватарку успішно оновлено!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Помилка бази даних при збереженні аватарки' });
    }
});

router.put('/password', authMiddleware, async (req, res) => {
    const { currentPassword, newPassword } = req.body;

    try {
        const userRes = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
        if (userRes.rows.length === 0) return res.status(404).json({ error: 'Користувача не знайдено' });
        
        const user = userRes.rows[0];
        let validPassword = false;

        try {
            validPassword = await bcrypt.compare(currentPassword, user.password_hash);
        } catch (compareErr) {
            validPassword = (currentPassword === user.password_hash);
        }

        if (!validPassword) {
            return res.status(400).json({ error: 'Неправильний поточний пароль' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashedPassword, req.user.id]);
        res.json({ message: 'Пароль успішно змінено!' });

    } catch (err) {
        console.error('Помилка зміни пароля:', err);
        res.status(500).json({ error: 'Помилка сервера при зміні пароля' });
    }
});

router.get('/my-progress', authMiddleware, async (req, res) => {
    try {
        const rows = await getStudentProgress(db, req.user.id);
        res.json(rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: 'Помилка при отриманні прогресу' });
    }
});

router.get('/', authMiddleware, async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Доступ дозволено лише адміністраторам' });
        }
        
        const query = `
            SELECT id, name, email, role, avatar_url, created_at 
            FROM users 
            ORDER BY created_at DESC
        `;
        const usersRes = await db.query(query);
        
        res.json(usersRes.rows);
    } catch (error) {
        console.error('Помилка при отриманні користувачів:', error);
        res.status(500).json({ error: 'Помилка сервера при отриманні користувачів' });
    }
});

module.exports = router;