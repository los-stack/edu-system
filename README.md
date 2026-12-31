# EPlatform — система управління навчанням

[![CI](https://github.com/los-stack/edu-system/actions/workflows/ci.yml/badge.svg)](https://github.com/los-stack/edu-system/actions/workflows/ci.yml)

Вебзастосунок для організації навчального процесу: студенти проходять курси, здають завдання й тести та отримують сертифікати; викладачі створюють навчальні матеріали, перевіряють роботи й бачать аналітику; адміністратори керують користувачами та курсами.

## Технології

- **Frontend (`apps/web`):** React 19, Vite 8, React Router 7, Axios, Tailwind CSS 4.
- **Backend (`apps/api`):** Node.js, Express 5, PostgreSQL (`pg`), JWT (HttpOnly cookie), bcrypt, Multer, pdfkit.
- **Файли:** локально в `apps/api/uploads` під час розробки; Cloudinary для production-завантажень.

## Структура репозиторію

```
edu-system/
├── apps/
│   ├── api/                   # Express REST API, схема БД, завантаження файлів
│   └── web/                   # React SPA (Vite)
│   │   └── e2e/               # Playwright E2E-сценарії
├── scripts/
│   ├── local-db.js            # керування локальним кластером PostgreSQL
│   ├── migrate.js             # SQL-міграції (up/status/down)
│   ├── setup-env.js           # генерація локальних .env
│   ├── test-db.js             # створення/міграція/видалення тестової БД
│   ├── run-e2e.js             # запуск E2E на ізольованій БД
│   └── baseline-smoke.js      # smoke-перевірка API
├── .github/workflows/ci.yml   # lint, build, тести API/web/E2E, audit
├── LICENSE                    # MIT
├── package.json               # єдині команди запуску з кореня
└── README.md
```

## Швидкий старт (Windows, VS Code)

Потрібні Node.js 20.19+ (або 22.12+) з npm 10+ і встановлений PostgreSQL 17 (потрібні CLI-утиліти `initdb`, `pg_ctl`, `psql`). Системна служба PostgreSQL і наявні на ній бази не використовуються.

```powershell
git clone https://github.com/los-stack/edu-system.git
cd edu-system
code .
```

У терміналі VS Code, відкритому в корені репозиторію:

```powershell
npm run install:all
npm run setup
```

Що робить `npm run setup`:

- створює ізольований локальний кластер PostgreSQL у `.local/pgdata` на `localhost:5433` (не змінює системну службу на порту 5432);
- створює базу `edu_system_dev` і застосовує SQL-міграції з `apps/api/database/migrations` (17 таблиць проєкту + службова `schema_migrations`, індекси, обмеження);
- генерує випадкові облікові дані БД і `JWT_SECRET`, створює `apps/api/.env` та `apps/web/.env` (файли ігноруються Git);
- перевіряє наявність таблиць, індексів і обмежень.

Потім відкрийте два термінали в корені проєкту:

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

Відкрийте адресу, яку покаже Vite (зазвичай <http://localhost:5173>), зареєструйтеся та увійдіть.

Якщо PostgreSQL встановлено в іншу теку, задайте шлях до `bin` перед запуском: `$env:PG_BIN = 'C:\Program Files\PostgreSQL\17\bin'`. Для іншого порту/назви БД локального кластера можна задати `LOCAL_DB_PORT` і `LOCAL_DB_NAME`.

### Власний сервер PostgreSQL (необов'язково)

Замість локального кластера можна використати звичайний PostgreSQL: створіть порожню базу `edu_system`, скопіюйте `apps/api/.env.example` → `apps/api/.env` і `apps/web/.env.example` → `apps/web/.env`, заповніть `DATABASE_URL` (закодуйте спецсимволи пароля для URL) та застосуйте міграції командою `npm run migrate`. Після цього запускайте `npm run dev:api` і `npm run dev:web`.

## Команди з кореня

| Команда | Призначення |
|---|---|
| `npm run install:all` | Встановити залежності `apps/api` і `apps/web` через `npm ci` |
| `npm run setup` | Згенерувати `.env`, ініціалізувати локальну БД і застосувати схему |
| `npm run dev:api` | Запустити API з автоперезапуском (nodemon) |
| `npm run dev:web` | Запустити Vite dev-сервер |
| `npm run db:start` / `npm run db:stop` | Запустити / зупинити локальний PostgreSQL (`.local/pgdata`) |
| `npm run db:status` | Показати стан кластера та перевірити схему |
| `npm run db:setup` | Ініціалізувати кластер (якщо треба) і застосувати міграції |
| `npm run db:reset` | **Перестворити** локальну базу `edu_system_dev` і застосувати міграції (лише для розробки) |
| `npm run migrate` | Застосувати pending SQL-міграції (`apps/api/database/migrations`) |
| `npm run migrate:status` | Показати стан міграцій (applied/pending) |
| `npm run migrate:down` | Відкотити останню міграцію (для baseline потрібно `npm run migrate:down -- --yes`; деструктивно) |
| `npm run smoke` | Smoke-перевірка API для трьох ролей (потрібен запущений API; тестові дані прибираються) |
| `npm run test:api` | Інтеграційні тести API на ізольованій тестовій БД (Node test runner; потрібна запущена локальна БД) |
| `npm run test:web` | Компонентні тести frontend (Vitest + React Testing Library; API замокано) |
| `npm run test:e2e` | Наскрізні E2E-сценарії (Playwright; сам піднімає API/Vite на тестовій БД) |
| `npm --prefix apps/web run test:coverage` | Тести frontend із звітом покриття V8 |
| `npm run lint` | ESLint для `apps/web` |
| `npm run build` | Production-збірка `apps/web` |

## Міграції БД

- Міграції лежать у `apps/api/database/migrations` у форматі `NNN_name.up.sql` (+ опційний `NNN_name.down.sql`).
- Базова міграція `001_baseline_schema.up.sql` відповідає `apps/api/database/schema.sql` (канонічна схема).
- Стан застосованих міграцій зберігається в таблиці `schema_migrations`.

Команди:

```powershell
npm run migrate          # застосувати pending-міграції
npm run migrate:status   # перевірити стан
npm run migrate:down     # відкотити останню міграцію (потрібен .down.sql)
```

**Production-застосування:** перед деплоєм зробити backup БД, потім виконати `npm run migrate` (або `node scripts/migrate.js up`) з production `DATABASE_URL`/SSL-змінними у середовищі. Для відкату — виконати `npm run migrate:down` лише якщо є відповідний `.down.sql` і відкат безпечний для даних; інакше відновити БД з backup. Baseline-відкат (`001_baseline_schema`) є деструктивним і вимагає `--yes`.

## Змінні середовища

`apps/api/.env`:

| Змінна | Локальне значення | Примітка |
|---|---|---|
| `PORT` | `5000` | Порт API |
| `DATABASE_URL` | `postgres://postgres:…@localhost:5433/edu_system_dev` | Рядок підключення PostgreSQL |
| `DATABASE_SSL` | `false` | Для локальної БД; у production не вимикати |
| `JWT_SECRET` | випадковий рядок | Генерується `npm run setup`, не комітити |
| `NODE_ENV` | `development` | `production` на сервері |
| `LOCAL_UPLOADS` | `true` | Локальні файли в `apps/api/uploads` |
| `FRONTEND_URL` | `http://localhost:5173` | База для посилань у листах (підтвердження email, скидання пароля, сповіщення) |
| `CORS_ORIGINS` | `http://localhost:5173` | Дозволені origin через кому; у production обов’язково задайте явний список |
| `TRUST_PROXY` | `1` | Кількість проксі-хопів для Express `trust proxy`; `false` — не довіряти `X-Forwarded-*` |
| `RATE_LIMIT_AUTH_MAX` / `RATE_LIMIT_UPLOAD_MAX` | типово `200`/`300` (production — `30`/`60`) | Максимум запитів на IP за вікно (auth — 15 хв, upload — 60 хв); у тестах — `10000` |
| `CLOUDINARY_*` | відсутні | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` — потрібні для production-завантажень (див. `.env.example`) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | відсутні | SMTP-сервер для листів; без `SMTP_HOST` листи локально не надсилаються |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | відсутні | Облікові дані та відправник листів |

`apps/web/.env`: `VITE_API_URL=http://localhost:5000`.

Без налаштованого SMTP у `development` API не падає: листи пропускаються, а посилання для підтвердження email чи скидання пароля повертаються у відповіді (`dev_url`/`dev_token`) і показуються в інтерфейсі. У `production` листи без SMTP не надсилаються, тому для робочого середовища обов’язково задайте `SMTP_*` і `FRONTEND_URL`.

Файли `.env` і `.local/` ігноруються Git — не додавайте секрети до комітів.

## Основні можливості

- **Курси:** створення, редагування й видалення курсів, завдань і тестів; публічний каталог курсів (`/catalog`) і сторінка курсу для гостей.
- **Оцінювання:** виставлення та редагування оцінок з історією змін (`grade_history`), коментарі, сповіщення студентам.
- **Тести:** перевірка знань, захист від повторних спроб, редагування питань лише до першої спроби студента.
- **Сертифікати:** реєстр сертифікатів із унікальним кодом, PDF із локальних шрифтів, публічна перевірка (`/verify-certificate`), анулювання та перевипуск.
- **Акаунти:** підтвердження email, скидання пароля, зміна та видалення аватара, редагування профілю, відрахування студентів із курсу.
- **Аналітика:** прогрес студентів і зведена аналітика курсу для викладача.

## Перевірки

```powershell
npm run lint
npm run build
npm run test:api   # потрібна запущена локальна БД (npm run db:status)
npm run test:web
npm run test:e2e   # потрібні запущена локальна БД і встановлений Chromium (див. нижче)
npm run smoke      # потрібні запущені API і локальна БД
```

### Тести

- **`npm run test:api`** — інтеграційні тести Node test runner. Автоматично створює свіжу БД `<назва>_test` (для `edu_system_dev` — `edu_system_dev_test`), застосовує міграції, запускає Express у процесі на випадковому порту, перевіряє покриття критичних шарів (`controllers/`, `services/`, `routes/`, `middlewares/`, `utils/`; пороги 70% lines/functions, 60% branches) і видаляє тестову БД. Робоча БД з `DATABASE_URL` не використовується; `KEEP_TEST_DB=1` залишає тестову БД для налагодження. Адресу можна перевизначити через `TEST_DATABASE_URL` (назва має закінчуватися на `_test`).
- **`npm run test:web`** — компонентні тести Vitest + React Testing Library (`apps/web/src/**/*.test.jsx`) для авторизації, `ProtectedRoute`, профілю та перевірки сертифіката; запити до API замокані, реальний backend не потрібен. Покриття: `npm --prefix apps/web run test:coverage`.
- **`npm run test:e2e`** — Playwright-сценарії (`apps/web/e2e/`) для студента, викладача, адміністратора й розмежування доступу. Скрипт `scripts/run-e2e.js` створює ізольовану БД `<назва>_e2e_test` (для `edu_system_dev` — `edu_system_dev_e2e_test`), піднімає API та Vite на вільних локальних портах, а після прогону зупиняє сервери, видаляє тестову БД і нові файли в `apps/api/uploads`. Потрібна запущена локальна БД (`npm run db:start`). Перед першим запуском один раз встановіть браузер: `npm --prefix apps/web exec -- playwright install chromium` (у Linux CI — `npx playwright install --with-deps chromium`). Для налагодження: `npm run test:e2e -- student.spec.js` або `npm --prefix apps/web exec -- playwright test --headed`.
- **`npm run smoke`** — димова перевірка основних сценаріїв API для трьох ролей; потребує запущених API й локальної БД і прибирає тестові дані.

CI (`.github/workflows/ci.yml`) виконує чотири jobs: `web` (lint, build, unit-тести з покриттям), `api` (інтеграційні тести на PostgreSQL 17 service), `e2e` (Playwright на PostgreSQL 17 service) та `audit` (`npm audit --audit-level=high` для API і web). Захист гілки `main` (required status checks для всіх jobs, заборона прямого push/merge з червоними перевірками) налаштовується власником у GitHub → Settings → Branches.

## Розгортання

Frontend розгортається на Vercel (root directory `apps/web`), backend — на Render (root directory `apps/api`). У середовищі розгортання задайте production `DATABASE_URL`, `JWT_SECRET` (мін. 32 символи, не дефолтний), `NODE_ENV=production`, `FRONTEND_URL`, `CORS_ORIGINS` (через кому, лише дозволені домени frontend), `SMTP_*` для листів і облікові дані Cloudinary. Використовуйте HTTPS, `HttpOnly` cookies. Не переносьте локальні `.env` у production.

- **Перевірка конфігу:** у `NODE_ENV=production` сервер відмовляється стартувати без валідних `JWT_SECRET`, `DATABASE_URL` і `CORS_ORIGINS`.
- **БД:** перед релізом зробіть backup, потім застосуйте міграції: `npm run migrate` (або `node scripts/migrate.js up`) з production змінними середовища. Для відкату використовуйте `npm run migrate:down` лише за наявності безпечного `.down.sql`; інакше відновіть БД з backup.

## Ліцензія

MIT — див. файл [LICENSE](LICENSE).
