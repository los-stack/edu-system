'use strict';

const { validationResult } = require('express-validator');

function validate(req, res, next) {
    const errors = validationResult(req);
    if (errors.isEmpty()) return next();

    const first = errors.array({ onlyFirstError: true })[0];
    return res.status(400).json({ error: first ? first.msg : 'Некоректні дані запиту' });
}

module.exports = validate;
