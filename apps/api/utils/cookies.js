'use strict';

const env = require('../config/env');

function authCookieOptions() {
    return {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: env.isProduction ? 'none' : 'lax',
        path: '/'
    };
}

function csrfCookieOptions() {
    return {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: env.isProduction ? 'none' : 'lax',
        path: '/'
    };
}

module.exports = {
    authCookieOptions,
    csrfCookieOptions
};
