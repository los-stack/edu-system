'use strict';

const express = require('express');
const { body, validationResult } = require('express-validator');
const authMiddleware = require('../middlewares/authMiddleware');
const { uploadLimiter, passwordLimiter } = require('../middlewares/rateLimit');
const { uploadAvatarFile } = require('../config/cloudinary');
const userController = require('../controllers/userController');

const router = express.Router();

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

router.get('/profile', authMiddleware, userController.getProfile);
router.put('/profile', authMiddleware, validateProfileUpdate, userController.updateProfile);
router.get('/my-grades', authMiddleware, userController.getMyGrades);
router.get('/my-deadlines', authMiddleware, userController.getMyDeadlines);
router.get('/my-enrollments', authMiddleware, userController.getMyEnrollments);
router.get('/my-submissions', authMiddleware, userController.getMySubmissions);
router.post('/avatar', authMiddleware, uploadLimiter, uploadAvatarFile, userController.uploadAvatar);
router.delete('/avatar', authMiddleware, userController.deleteAvatar);
router.put('/password', authMiddleware, passwordLimiter, userController.changePassword);
router.get('/my-certificates', authMiddleware, userController.getMyCertificates);
router.get('/my-progress', authMiddleware, userController.getMyProgress);
router.get('/', authMiddleware, userController.listUsers);

module.exports = router;
