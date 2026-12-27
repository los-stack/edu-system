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
├── scripts/
│   ├── local-db.js            # керування локальним кластером PostgreSQL
│   ├── setup-env.js           # генерація локальних .env
│   └── baseline-smoke.js      # smoke-перевірка API
├── .github/workflows/ci.yml   # lint, build, перевірка синтаксису API
├── package.json               # єдині команди запуску з кореня
└── README.md
```

## Швидкий старт (Windows, VS Code)

Потрібні Node.js 20.19+ (або 22.12+) і встановлений PostgreSQL 17 (потрібні CLI-утиліти `initdb`, `pg_ctl`, `psql`). Системна служба PostgreSQL і наявні на ній бази не використовуються.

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
- створює базу `edu_system_dev` і застосовує `apps/api/database/schema.sql` (15 таблиць, індекси, обмеження);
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

Замість локального кластера можна використати звичайний PostgreSQL: створіть порожню базу `edu_system`, виконайте `apps/api/database/schema.sql`, скопіюйте `apps/api/.env.example` → `apps/api/.env` і `apps/web/.env.example` → `apps/web/.env` та заповніть `DATABASE_URL` (закодуйте спецсимволи пароля для URL). Після цього запускайте `npm run dev:api` і `npm run dev:web`.

## Команди з кореня

| Команда | Призначення |
|---|---|
| `npm run install:all` | Встановити залежності `apps/api` і `apps/web` через `npm ci` |
| `npm run setup` | Згенерувати `.env`, ініціалізувати локальну БД і застосувати схему |
| `npm run dev:api` | Запустити API з автоперезапуском (nodemon) |
| `npm run dev:web` | Запустити Vite dev-сервер |
| `npm run db:start` / `npm run db:stop` | Запустити / зупинити локальний PostgreSQL (`.local/pgdata`) |
| `npm run db:status` | Показати стан кластера та перевірити схему |
| `npm run db:setup` | Ініціалізувати кластер (якщо треба) і застосувати `schema.sql` |
| `npm run db:reset` | **Перестворити** локальну базу `edu_system_dev` (лише для розробки) |
| `npm run smoke` | Smoke-перевірка API для трьох ролей (потрібен запущений API; тестові дані прибираються) |
| `npm run test:api` | Інтеграційні тести API (Node test runner; потрібна запущена локальна БД) |
| `npm run lint` | ESLint для `apps/web` |
| `npm run build` | Production-збірка `apps/web` |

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
| `CLOUDINARY_*` | відсутні | Потрібні для production-завантажень (див. `.env.example`) |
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
node --check apps/api/server.js
npm run test:api   # потрібна запущена локальна БД (npm run db:status)
npm run smoke      # потрібні запущені API і локальна БД
```

`npm run test:api` запускає інтеграційний набір Node test runner: піднімає Express у процесі на випадковому порту, працює з локальною БД і прибирає тестові дані (email-префікс `itest.`) після завершення. `npm run smoke` — димова перевірка основних сценаріїв API для трьох ролей; вона потребує запущених API й локальної БД і також прибирає тестові дані.

## Розгортання

Frontend розгортається на Vercel (root directory `apps/web`), backend — на Render (root directory `apps/api`). У середовищі розгортання задайте production `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production`, `FRONTEND_URL` (публічна адреса frontend), `SMTP_*` для листів і облікові дані Cloudinary. Використовуйте HTTPS, `HttpOnly` cookies і дозволений CORS-origin. Не переносьте локальні `.env` чи `.env.example` у production.

## Ліцензія

MIT
