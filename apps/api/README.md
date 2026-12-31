# EPlatform API

REST API системи EPlatform (Express 5, PostgreSQL, JWT у HttpOnly cookie, Multer, pdfkit).

## Структура

- Точка входу: `server.js`; Express-застосунок і маршрути — `app.js`.
- `routes/` — тонкі маршрути (`/api/auth`, `/api/users`, `/api/courses`, `/api/assignments`, `/api/quizzes`, `/api/notifications`, `/api/admin`, `/api/public`) і express-validator для вхідних даних.
- `controllers/` — HTTP-обробники та перевірка доступу/валідація payload’ів.
- `services/` — бізнес-логіка та SQL для auth, users, admin, notifications, public.
- `middlewares/` — авторизація, перевірка власника курсу, `validate`, централізований `errorHandler` (JSON-помилки, мапінг SQL-кодів).
- `config/` — `env.js` (валідація середовища), `db.js` (пул і транзакції), `cloudinary.js` (уніфікований upload), `mailer.js`.
- `database/schema.sql` — канонічна схема (17 таблиць проєкту); `database/migrations/` — SQL-міграції (`001_baseline_schema`, `002_security_audit` + `schema_migrations`).
- `tests/` — інтеграційні тести API (`npm test` / `npm run test:api`): `run-tests.js` створює ізольовану тестову БД через `scripts/test-db.js`, запускає `*.test.js` і видаляє БД.

## Основні команди

- `npm test` — інтеграційні тести на ізольованій тестовій БД (потрібна запущена локальна БД, робоча БД не використовується; див. кореневий README).
- `node --check <file>` — перевірка синтаксису.
- Міграції запускаються з кореня репозиторію: `npm run migrate`, `npm run migrate:status`, `npm run migrate:down`.

## Середовище

Див. `.env.example`; локальні `.env` генерує `npm run setup` з кореня репозиторію. У `NODE_ENV=production` API відмовляється стартувати без `DATABASE_URL`, `CORS_ORIGINS` і безпечного `JWT_SECRET` (мінімум 32 символи, не дефолтне значення).

Повна інструкція запуску — у [головному README](../../README.md).
