'use strict';

const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const notificationController = require('../controllers/notificationController');

const router = express.Router();

router.get('/', authMiddleware, notificationController.listMyNotifications);
router.put('/read-all', authMiddleware, notificationController.markAllRead);

module.exports = router;
