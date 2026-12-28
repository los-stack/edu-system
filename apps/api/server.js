'use strict';

const env = require('./config/env');
const app = require('./app');

const server = app.listen(env.port, () => {
    console.log(`Сервер запущено на порті ${env.port}.`);
});

server.on('error', (error) => {
    console.error('Server listen error:', error.message);
    process.exit(1);
});
