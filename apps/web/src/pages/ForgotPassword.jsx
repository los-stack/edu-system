import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';

function ForgotPassword() {
    const [email, setEmail] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setResult(null);
        setIsLoading(true);
        try {
            const response = await axios.post('/api/auth/forgot-password', { email });
            setResult(response.data || {});
            toast.success('Якщо акаунт існує, лист надіслано.');
        } catch (err) {
            const message = err.response?.data?.error || 'Помилка підключення до сервера';
            setError(message);
            toast.error(message);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <section className="auth-layout" aria-labelledby="forgot-heading">
            <div className="auth-aside auth-aside-login">
                <div className="auth-aside-content">
                    <div className="app-brand-mark" aria-hidden="true">e</div>
                    <span className="ui-eyebrow text-white/70">ВІДНОВЛЕННЯ ДОСТУПУ</span>
                    <h2>Забули пароль? Це буває з кожним.</h2>
                    <p>Вкажіть email, і ми надішлемо інструкції для створення нового пароля.</p>
                </div>
                <div className="auth-aside-note">EPLATFORM <span>—</span> БЕЗПЕЧНИЙ ДОСТУП</div>
            </div>

            <div className="auth-form-panel">
                <div className="auth-form-content">
                    <span className="ui-eyebrow">Крок 1 із 2</span>
                    <h1 id="forgot-heading" className="mt-2">Скидання пароля</h1>
                    <p>Введіть email адресу вашого акаунту.</p>

                    {error && (
                        <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                            {error}
                        </div>
                    )}

                    {result && (
                        <div role="status" className="mb-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-300">
                            <p>{result.message || 'Якщо акаунт із такою адресою існує, лист із інструкціями надіслано.'}</p>
                            {result.dev_reset_url && (
                                <div className="mt-3 pt-3 border-t border-green-200/70 dark:border-green-900/50">
                                    <p className="text-xs font-bold uppercase tracking-widest text-green-700 dark:text-green-400 mb-1">Локальний режим (SMTP не налаштовано)</p>
                                    <Link to={`/reset-password?token=${encodeURIComponent(result.dev_reset_token || '')}`} className="text-sm font-bold underline break-all">
                                        Перейти до скидання пароля
                                    </Link>
                                </div>
                            )}
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="auth-form">
                        <div>
                            <label htmlFor="forgot-email">Email адреса</label>
                            <input
                                id="forgot-email"
                                type="email"
                                autoComplete="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                                disabled={isLoading}
                                className="ui-input disabled:opacity-60"
                                placeholder="name@example.com"
                            />
                        </div>
                        <button type="submit" disabled={isLoading} className="ui-button-primary mt-1 w-full disabled:opacity-60 disabled:cursor-not-allowed">
                            {isLoading ? 'Надсилання...' : 'Надіслати інструкції'}
                        </button>
                    </form>

                    <p className="auth-form-footer">
                        Згадали пароль? <Link to="/">Повернутися до входу</Link>
                    </p>
                </div>
            </div>
        </section>
    );
}

export default ForgotPassword;
