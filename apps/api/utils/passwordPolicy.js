'use strict';

const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 128;

function validatePasswordStrength(password) {
    if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
        return `Пароль має містити мінімум ${PASSWORD_MIN_LENGTH} символів`;
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
        return `Пароль занадто довгий (максимум ${PASSWORD_MAX_LENGTH} символів)`;
    }
    if (!/\d/.test(password)) {
        return 'Пароль має містити хоча б одну цифру';
    }
    return null;
}

module.exports = {
    validatePasswordStrength,
    PASSWORD_MIN_LENGTH,
    PASSWORD_MAX_LENGTH
};
