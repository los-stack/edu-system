# EPlatform Web

SPA-клієнт EPlatform (React 19, Vite, Tailwind CSS 4). Звертається до REST API за адресою зі змінної `VITE_API_URL` (за замовчуванням `http://localhost:5000`).

## Тести

- `npm test` — компонентні тести Vitest + React Testing Library (`src/**/*.test.jsx`), API замокано.
- `npm run test:coverage` — тести зі звітом покриття V8.
- `npm run test:e2e` — Playwright-сценарії (`e2e/`); скрипт із кореня `scripts/run-e2e.js` сам піднімає API/Vite на ізольованій тестовій БД.

Повна інструкція локального запуску разом із API та PostgreSQL — у [головному README](../../README.md).
