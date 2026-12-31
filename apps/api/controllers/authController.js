'use strict';

const asyncHandler = require('../utils/asyncHandler');
const authService = require('../services/authService');

const register = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const { name, email, password, role } = body;
    const result = await authService.register({ name, email, password, role });
    return res.status(result.status).json(result.body);
});

const login = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const { email, password } = body;
    const result = await authService.login({ email, password });
    if (result.token) {
        res.cookie('token', result.token, {
            ...authService.cookieOptions(),
            maxAge: authService.TOKEN_TTL_SECONDS * 1000
        });
    }
    return res.status(result.status).json(result.body);
});

const logout = asyncHandler(async (req, res) => {
    res.clearCookie('token', authService.cookieOptions());
    res.json({ message: 'Вихід успішний' });
});

const forgotPassword = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const result = await authService.forgotPassword(body.email);
    return res.status(result.status).json(result.body);
});

const resetPassword = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const newPassword = body.newPassword;
    const result = await authService.resetPassword({ token, newPassword });
    return res.status(result.status).json(result.body);
});

const verifyEmail = asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const result = await authService.verifyEmail(token);
    return res.status(result.status).json(result.body);
});

const resendVerification = asyncHandler(async (req, res) => {
    const result = await authService.resendVerification(req.user.id);
    return res.status(result.status).json(result.body);
});

module.exports = {
    register,
    login,
    logout,
    forgotPassword,
    resetPassword,
    verifyEmail,
    resendVerification
};
