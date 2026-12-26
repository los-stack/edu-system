# EPlatform API

REST API системи EPlatform (Express 5, PostgreSQL, JWT у HttpOnly cookie, Multer, pdfkit).

- Точка входу: `server.js`
- Схема БД: `database/schema.sql` (12 таблиць, індекси, CHECK/UNIQUE)
- Маршрути: `routes/` (`/api/auth`, `/api/users`, `/api/courses`, `/api/assignments`, `/api/quizzes`, `/api/notifications`, `/api/admin`)
- Середовище: див. `.env.example`; локальні `.env` генерує `npm run setup` з кореня репозиторію.

Повна інструкція запуску — у [головному README](../../README.md).
