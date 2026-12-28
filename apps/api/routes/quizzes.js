'use strict';

const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const quizController = require('../controllers/quizController');

const router = express.Router();

router.post('/course/:courseId', authMiddleware, roleMiddleware, quizController.createQuiz);
router.get('/course/:courseId', authMiddleware, quizController.listCourseQuizzes);
router.get('/my-results/:courseId', authMiddleware, quizController.getMyResults);
router.get('/:quizId', authMiddleware, quizController.getQuiz);
router.put('/:quizId', authMiddleware, roleMiddleware, quizController.updateQuiz);
router.delete('/:quizId', authMiddleware, roleMiddleware, quizController.deleteQuiz);
router.post('/:quizId/submit', authMiddleware, quizController.submitQuiz);
router.get('/:quizId/results', authMiddleware, quizController.getQuizResults);

module.exports = router;
