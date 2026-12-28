'use strict';

const env = require('./config/env');
const express = require('express');
const cors = require('cors');
const path = require('path');
const cookieParser = require('cookie-parser');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.set('trust proxy', env.trustProxy);

app.use(cors({
    origin: env.corsOrigins,
    credentials: true
}));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const authRoutes = require('./routes/auth');
app.use('/api/auth', authRoutes);

const userRoutes = require('./routes/users');
app.use('/api/users', userRoutes);

const courseRoutes = require('./routes/courses');
app.use('/api/courses', courseRoutes);

const assignmentRoutes = require('./routes/assignments');
app.use('/api/assignments', assignmentRoutes);

const adminRoutes = require('./routes/admin');
app.use('/api/admin', adminRoutes);

const quizRoutes = require('./routes/quizzes');
app.use('/api/quizzes', quizRoutes);

const notificationRoutes = require('./routes/notifications');
app.use('/api/notifications', notificationRoutes);

const publicRoutes = require('./routes/public');
app.use('/api/public', publicRoutes);

app.get('/', (req, res) => {
    res.json({ status: 'ok', message: 'EPlatform API працює.' });
});

app.use(notFound);
app.use(errorHandler);

module.exports = app;
