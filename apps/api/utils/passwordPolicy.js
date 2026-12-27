'use strict';

function validatePasswordStrength(password) {
    if (typeof password !== 'string' || password.length < 6) {
        return 'Пароль має містити мінімум 6 символів';
    }
    if (!/\d/.test(password)) {
        return 'Пароль має містити хоча б одну цифру';
    }
    return null;
}

module.exports = {
    validatePasswordStrength
};
