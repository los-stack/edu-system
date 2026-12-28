'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { parseId } = require('../utils/access');
const userService = require('../services/userService');
const { deleteStoredFile } = require('../config/cloudinary');

const getProfile = asyncHandler(async (req, res) => {
    const user = await userService.getProfile(req.user.id);
    if (!user) {
        return res.status(404).json({ error: 'Користувача не знайдено' });
    }
    res.json(user);
});

const updateProfile = asyncHandler(async (req, res) => {
    const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const result = await userService.updateProfile(req.user.id, payload);
    return res.status(result.status).json(result.body);
});

const getMyGrades = asyncHandler(async (req, res) => {
    const rows = await userService.getMyGrades(req.user.id);
    res.json(rows);
});

const getMyDeadlines = asyncHandler(async (req, res) => {
    const rows = await userService.getMyDeadlines(req.user.id);
    res.json(rows);
});

const getMyEnrollments = asyncHandler(async (req, res) => {
    const rows = await userService.getMyEnrollments(req.user.id);
    res.json(rows);
});

const getMySubmissions = asyncHandler(async (req, res) => {
    const courseIdParam = req.query.courseId;
    let courseId = null;
    if (courseIdParam !== undefined && courseIdParam !== '') {
        courseId = parseId(courseIdParam);
        if (!courseId) {
            return res.status(400).json({ error: 'Некоректний ідентифікатор курсу' });
        }
    }

    const rows = await userService.getMySubmissions(req.user.id, courseId);
    res.json(rows);
});

const uploadAvatar = asyncHandler(async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Файл не завантажено' });
    }

    let result;
    try {
        result = await userService.uploadAvatar(req.user.id, req.file.path);
    } catch (error) {
        await deleteStoredFile(req.file.path);
        throw error;
    }
    return res.status(result.status).json(result.body);
});

const deleteAvatar = asyncHandler(async (req, res) => {
    const result = await userService.deleteAvatar(req.user.id);
    return res.status(result.status).json(result.body);
});

const changePassword = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { currentPassword, newPassword } = body;

    if (typeof currentPassword !== 'string' || !currentPassword) {
        return res.status(400).json({ error: 'Введіть поточний пароль' });
    }

    const result = await userService.changePassword(req.user.id, currentPassword, newPassword);
    return res.status(result.status).json(result.body);
});

const getMyCertificates = asyncHandler(async (req, res) => {
    const rows = await userService.getMyCertificates(req.user.id);
    res.json(rows);
});

const getMyProgress = asyncHandler(async (req, res) => {
    const rows = await userService.getMyProgress(req.user.id);
    res.json(rows);
});

const listUsers = asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Доступ дозволено лише адміністраторам' });
    }
    const users = await userService.listUsers();
    res.json(users);
});

module.exports = {
    getProfile,
    updateProfile,
    getMyGrades,
    getMyDeadlines,
    getMyEnrollments,
    getMySubmissions,
    uploadAvatar,
    deleteAvatar,
    changePassword,
    getMyCertificates,
    getMyProgress,
    listUsers
};
