'use strict';

const env = require('./config/env');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const cookieParser = require('cookie-parser');
const { notFound, errorHandler } = require('./middlewares/errorHandler');
const { ensureCsrfCookie, csrfProtection } = require('./middlewares/csrfProtection');

const app = express();

app.set('trust proxy', env.trustProxy);
app.disable('x-powered-by');

app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

app.use(cors({
    origin: env.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token']
}));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(ensureCsrfCookie);
app.use(csrfProtection);

const uploadsDirectory = path.join(__dirname, 'uploads');
const INLINE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

app.use('/uploads', express.static(uploadsDirectory, {
    dotfiles: 'deny',
    index: false,
    redirect: false,
    setHeaders: (res, filePath) => {
        const extension = path.extname(filePath).toLowerCase();
        const disposition = INLINE_EXTENSIONS.has(extension) ? 'inline' : 'attachment';
        const filename = path.basename(filePath).replace(/[^A-Za-z0-9._-]/g, '_');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    }
}));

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
