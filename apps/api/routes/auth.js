'use strict';

const express = require('express');
const { body } = require('express-validator');
const authMiddleware = require('../middlewares/authMiddleware');
const validate = require('../middlewares/validate');
const { authLimiter } = require('../middlewares/rateLimit');
const { csrfTokenHandler } = require('../middlewares/csrfProtection');
const authController = require('../controllers/authController');

const router = express.Router();

const registerValidation = [
    body('name')
        .trim()
        .notEmpty().withMessage("Ім'я є обов'язковим")
        .isLength({ min: 2, max: 50 }).withMessage("Ім'я має бути від 2 до 50 символів")
        .escape(),
    body('email')
        .trim()
        .notEmpty().withMessage("Email є обов'язковим")
        .isEmail().withMessage('Некоректний формат email-адреси')
        .normalizeEmail(),
    body('password')
        .notEmpty().withMessage("Пароль є обов'язковим")
        .isLength({ min: 6 }).withMessage('Пароль має містити мінімум 6 символів')
        .isLength({ max: 128 }).withMessage('Пароль занадто довгий')
        .matches(/\d/).withMessage('Пароль має містити хоча б одну цифру'),
    body('role')
        .optional()
        .isIn(['student', 'teacher']).withMessage('Вказана недопустима роль'),
    validate
];

const loginValidation = [
    body('email')
        .trim()
        .notEmpty().withMessage('Введіть email')
        .isEmail().withMessage('Некоректний формат email')
        .normalizeEmail(),
    body('password')
        .notEmpty().withMessage('Введіть пароль'),
    validate
];

const forgotPasswordValidation = [
    body('email')
        .trim()
        .notEmpty().withMessage('Введіть email')
        .isEmail().withMessage('Некоректний формат email')
        .normalizeEmail(),
    validate
];

router.get('/csrf', csrfTokenHandler);
router.post('/register', authLimiter, registerValidation, authController.register);
router.post('/login', authLimiter, loginValidation, authController.login);
router.post('/logout', authController.logout);
router.post('/forgot-password', authLimiter, forgotPasswordValidation, authController.forgotPassword);
router.post('/reset-password', authLimiter, authController.resetPassword);
router.post('/verify-email', authLimiter, authController.verifyEmail);
router.post('/resend-verification', authLimiter, authMiddleware, authController.resendVerification);

module.exports = router;
