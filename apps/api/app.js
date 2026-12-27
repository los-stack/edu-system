require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const cookieParser = require('cookie-parser');

const app = express();

app.set('trust proxy', 1);

app.use(cors({
    origin: [
        'http://localhost:5173',
        'https://edu-systemf.vercel.app',
        'https://edu-system-6xs4ebnha-lroma7347-1814s-projects.vercel.app'
    ],
    credentials: true
}));

app.use(express.json());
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
    res.send('Привіт! Сервер інформаційної системи успішно працює!');
});

module.exports = app;
