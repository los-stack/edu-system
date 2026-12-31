'use strict';

const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { uploadLimiter } = require('../middlewares/rateLimit');
const { uploadMaterialFile, uploadSubmissionFile } = require('../config/cloudinary');
const assignmentController = require('../controllers/assignmentController');

const router = express.Router();

router.post('/:id/submit', authMiddleware, assignmentController.requireEnrolledStudentForAssignment, uploadLimiter, uploadSubmissionFile, assignmentController.submitAssignment);
router.put('/:id', authMiddleware, roleMiddleware, uploadLimiter, uploadMaterialFile, assignmentController.updateAssignment);
router.delete('/:id', authMiddleware, roleMiddleware, assignmentController.deleteAssignment);
router.post('/:id/grade', authMiddleware, roleMiddleware, assignmentController.gradeAssignment);
router.put('/:id/grade', authMiddleware, roleMiddleware, assignmentController.updateGrade);
router.get('/:id/grade-history', authMiddleware, roleMiddleware, assignmentController.getGradeHistory);
router.post('/:id/comments', authMiddleware, assignmentController.addComment);

module.exports = router;
