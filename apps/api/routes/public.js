'use strict';

const express = require('express');
const publicController = require('../controllers/publicController');

const router = express.Router();

router.get('/courses', publicController.listCourses);
router.get('/courses/:id', publicController.getCourse);
router.get('/certificates/:code', publicController.verifyCertificate);

module.exports = router;
