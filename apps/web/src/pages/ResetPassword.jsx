import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';

function ResetPassword() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token') || '';
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [isDone, setIsDone] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        if (newPassword !== confirmPassword) {
            setError('Паролі не співпадають.');
            return;
        }
        if (newPassword.length < 6 || newPassword.length > 128 || !/\d/.test(newPassword)) {
            setError('Пароль має містити від 6 до 128 символів і хоча б одну цифру.');
            return;
        }
        setIsLoading(true);
        try {
            await axios.post('/api/auth/reset-password', { token, newPassword });
            setIsDone(true);
            toast.success('Пароль успішно змінено!');
        } catch (err) {
            const message = err.response?.data?.error || 'Помилка підключення до сервера';
            setError(message);
            toast.error(message);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <section className="auth-layout" aria-labelledby="reset-heading">
            <div className="auth-aside auth-aside-login">
                <div className="auth-aside-content">
                    <div className="app-brand-mark" aria-hidden="true">e</div>
                    <span className="ui-eyebrow text-white/70">НОВИЙ ПАРОЛЬ</span>
                    <h2>Один крок — і доступ відновлено.</h2>
                    <p>Придумайте надійний пароль, який ви ще не використовували на інших сервісах.</p>
                </div>
                <div className="auth-aside-note">EPLATFORM <span>—</span> БЕЗПЕКА АКАУНТУ</div>
            </div>

            <div className="auth-form-panel">
                <div className="auth-form-content">
                    <span className="ui-eyebrow">Крок 2 із 2</span>
                    <h1 id="reset-heading" className="mt-2">Новий пароль</h1>
                    <p>Введіть новий пароль для вашого акаунту.</p>

                    {error && (
                        <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                            {error}
                        </div>
                    )}

                    {isDone ? (
                        <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-4 text-sm font-medium text-green-800 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-300">
                            <p className="font-bold mb-2">Пароль успішно змінено!</p>
                            <p>Тепер ви можете увійти з новим паролем.</p>
                            <Link to="/" className="ui-button-primary mt-4 w-full">Увійти</Link>
                        </div>
                    ) : !token ? (
                        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                            <p>Посилання для скидання пароля неповне — відсутній токен.</p>
                            <Link to="/forgot-password" className="mt-2 inline-block font-bold underline">Запросити нове посилання</Link>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="auth-form">
                            <div>
                                <label htmlFor="reset-new-password">Новий пароль</label>
                                <input
                                    id="reset-new-password"
                                    type="password"
                                    autoComplete="new-password"
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    required
                                    minLength="6"
                                    maxLength="128"
                                    pattern="(?=.*\d).{6,}"
                                    title="Мінімум 6 символів і хоча б одна цифра"
                                    disabled={isLoading}
                                    className="ui-input disabled:opacity-60"
                                    placeholder="Мінімум 6 символів і одна цифра"
                                />
                            </div>
                            <div>
                                <label htmlFor="reset-confirm-password">Підтвердіть пароль</label>
                                <input
                                    id="reset-confirm-password"
                                    type="password"
                                    autoComplete="new-password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    required
                                    minLength="6"
                                    disabled={isLoading}
                                    className="ui-input disabled:opacity-60"
                                    placeholder="Повторіть новий пароль"
                                />
                            </div>
                            <button type="submit" disabled={isLoading} className="ui-button-primary mt-1 w-full disabled:opacity-60 disabled:cursor-not-allowed">
                                {isLoading ? 'Збереження...' : 'Змінити пароль'}
                            </button>
                        </form>
                    )}

                    <p className="auth-form-footer">
                        <Link to="/forgot-password">Запросити нове посилання</Link>
                        {' · '}
                        <Link to="/">До входу</Link>
                    </p>
                </div>
            </div>
        </section>
    );
}

export default ResetPassword;
