'use strict';

const express = require('express');
const { body } = require('express-validator');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const requireCourseOwner = require('../middlewares/courseOwnerMiddleware');
const validate = require('../middlewares/validate');
const { uploadMaterialFile } = require('../config/cloudinary');
const { uploadLimiter } = require('../middlewares/rateLimit');
const courseController = require('../controllers/courseController');

const router = express.Router();

const courseBodyValidation = [
    body('title')
        .optional()
        .isString().withMessage('Назва курсу є обовʼязковою')
        .bail()
        .trim()
        .notEmpty().withMessage('Назва курсу є обовʼязковою')
        .bail()
        .isLength({ max: 255 }).withMessage('Назва курсу занадто довга'),
    body('description')
        .optional({ nullable: true })
        .isString().withMessage('Некоректний опис курсу')
        .bail()
        .isLength({ max: 50000 }).withMessage('Опис курсу занадто довгий'),
    validate
];

const createCourseValidation = [
    body('title').isString().withMessage('Назва курсу є обовʼязковою').trim().notEmpty().withMessage('Назва курсу є обовʼязковою').isLength({ max: 255 }).withMessage('Назва курсу занадто довга'),
    body('description').optional({ nullable: true }).isString().withMessage('Некоректний опис курсу').isLength({ max: 50000 }).withMessage('Опис курсу занадто довгий'),
    validate
];

router.get('/', authMiddleware, courseController.listCourses);
router.get('/:id', authMiddleware, courseController.getCourse);
router.post('/', authMiddleware, roleMiddleware, createCourseValidation, courseController.createCourse);
router.put('/:id', authMiddleware, roleMiddleware, requireCourseOwner, courseBodyValidation, courseController.updateCourse);
router.delete('/:id', authMiddleware, roleMiddleware, requireCourseOwner, courseController.deleteCourse);

router.post('/:id/enroll', authMiddleware, courseController.enroll);
router.post('/:id/assignments', authMiddleware, roleMiddleware, requireCourseOwner, uploadLimiter, uploadMaterialFile, courseController.createAssignment);
router.get('/:id/assignments', authMiddleware, courseController.listAssignments);

router.get('/:id/students', authMiddleware, requireCourseOwner, courseController.listStudents);
router.delete('/:id/students/:studentId', authMiddleware, roleMiddleware, requireCourseOwner, courseController.unenrollStudent);
router.get('/:id/submissions', authMiddleware, requireCourseOwner, courseController.listSubmissions);
router.get('/:id/comments', authMiddleware, requireCourseOwner, courseController.listComments);
router.get('/:id/analytics', authMiddleware, requireCourseOwner, courseController.getAnalytics);

router.get('/:id/certificate', authMiddleware, courseController.getCertificate);
router.get('/:id/certificates', authMiddleware, requireCourseOwner, courseController.listCertificates);
router.post('/:id/certificates/:certificateId/revoke', authMiddleware, roleMiddleware, requireCourseOwner, courseController.revokeCertificate);
router.post('/:id/certificates/:certificateId/reissue', authMiddleware, roleMiddleware, requireCourseOwner, courseController.reissueCertificate);

module.exports = router;
