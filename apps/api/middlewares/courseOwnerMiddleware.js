const db = require('../config/db');
const { findCourse, canManageCourse } = require('../utils/access');

module.exports = async function requireCourseOwner(req, res, next) {
    try {
        const rawCourseId = req.params.courseId !== undefined ? req.params.courseId : req.params.id;
        const course = await findCourse(rawCourseId, db);

        if (!course) {
            return res.status(404).json({ error: 'Курс не знайдено' });
        }

        if (!canManageCourse(req.user, course)) {
            return res.status(403).json({
                error: 'Доступ заборонено. Керувати курсом може лише його викладач або адміністратор.'
            });
        }

        req.course = course;
        next();
    } catch (error) {
        console.error('Помилка перевірки доступу до курсу:', error.message);
        res.status(500).json({ error: 'Помилка перевірки доступу до курсу' });
    }
};
