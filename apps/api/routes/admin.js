'use strict';

const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const adminMiddleware = require('../middlewares/adminMiddleware');
const adminController = require('../controllers/adminController');

const router = express.Router();

router.get('/users', authMiddleware, adminMiddleware, adminController.listUsers);
router.get('/audit-logs', authMiddleware, adminMiddleware, adminController.listAuditLogs);
router.put('/users/:id/role', authMiddleware, adminMiddleware, adminController.updateUserRole);
router.delete('/users/:id', authMiddleware, adminMiddleware, adminController.deleteUser);
router.delete('/courses/:id', authMiddleware, adminMiddleware, adminController.deleteCourse);

module.exports = router;
