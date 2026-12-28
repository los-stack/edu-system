'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { parseId } = require('../utils/access');
const adminService = require('../services/adminService');

const ALLOWED_ROLES = ['student', 'teacher', 'admin'];

const listUsers = asyncHandler(async (req, res) => {
    const users = await adminService.listUsers();
    res.json(users);
});

const updateUserRole = asyncHandler(async (req, res) => {
    const userId = parseId(req.params.id);
    if (!userId) {
        return res.status(404).json({ error: 'Користувача не знайдено' });
    }

    const role = req.body && typeof req.body === 'object' ? req.body.role : undefined;
    if (typeof role !== 'string' || !ALLOWED_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Некоректна роль. Допустимі ролі: student, teacher, admin.' });
    }

    const outcome = await adminService.updateUserRole({ actorId: req.user.id, userId, role });
    return res.status(outcome.status).json(outcome.body);
});

const deleteUser = asyncHandler(async (req, res) => {
    const userId = parseId(req.params.id);
    if (!userId) {
        return res.status(404).json({ error: 'Користувача не знайдено' });
    }

    const outcome = await adminService.deleteUser({ actorId: req.user.id, userId });
    return res.status(outcome.status).json(outcome.body);
});

const deleteCourse = asyncHandler(async (req, res) => {
    const courseId = parseId(req.params.id);
    if (!courseId) {
        return res.status(404).json({ error: 'Курс не знайдено' });
    }

    const outcome = await adminService.deleteCourse(courseId);
    return res.status(outcome.status).json(outcome.body);
});

module.exports = { listUsers, updateUserRole, deleteUser, deleteCourse };
