'use strict';

const asyncHandler = require('../utils/asyncHandler');
const notificationService = require('../services/notificationService');

const listMyNotifications = asyncHandler(async (req, res) => {
    const notifications = await notificationService.listForUser(req.user.id);
    res.json(notifications);
});

const markAllRead = asyncHandler(async (req, res) => {
    await notificationService.markAllRead(req.user.id);
    res.json({ message: 'Усі сповіщення позначено як прочитані' });
});

module.exports = { listMyNotifications, markAllRead };
