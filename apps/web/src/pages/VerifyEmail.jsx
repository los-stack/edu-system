import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';

function VerifyEmail() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token') || '';
    const [status, setStatus] = useState('loading');
    const [message, setMessage] = useState('');
    const requestRef = useRef({ token: null, promise: null });

    useEffect(() => {
        if (!token) return undefined;

        if (requestRef.current.token !== token) {
            requestRef.current = {
                token,
                promise: axios.post('/api/auth/verify-email', { token })
                    .then((response) => ({
                        ok: true,
                        message: response.data?.message || 'Email успішно підтверджено!'
                    }))
                    .catch((err) => ({
                        ok: false,
                        message: err.response?.data?.error || 'Не вдалося підтвердити email.'
                    }))
            };
        }

        let isActive = true;
        requestRef.current.promise.then((result) => {
            if (!isActive) return;
            setStatus(result.ok ? 'success' : 'error');
            setMessage(result.message);
            if (result.ok) {
                try {
                    const stored = JSON.parse(localStorage.getItem('user'));
                    if (stored && typeof stored === 'object') {
                        stored.email_verified = true;
                        localStorage.setItem('user', JSON.stringify(stored));
                        window.dispatchEvent(new Event('user-updated'));
                    }
                } catch {
                    // локальні дані користувача відсутні — нічого оновлювати
                }
            }
        });

        return () => {
            isActive = false;
        };
    }, [token]);

    const effectiveStatus = token ? status : 'error';
    const effectiveMessage = token ? message : 'Посилання підтвердження неповне — відсутній токен.';

    return (
        <section className="auth-layout" aria-labelledby="verify-email-heading">
            <aside className="auth-aside auth-aside-login">
                <div className="auth-aside-content">
                    <div className="app-brand-mark" aria-hidden="true">e</div>
                    <span className="ui-eyebrow text-white/70">ПІДТВЕРДЖЕННЯ EMAIL</span>
                    <h2>Ваша пошта — ключ до сповіщень.</h2>
                    <p>Підтверджена адреса гарантує, що ви отримуватимете оцінки, оновлення курсів і сертифікати.</p>
                </div>
                <div className="auth-aside-note">EPLATFORM <span>—</span> НАДІЙНИЙ ЗВ’ЯЗОК</div>
            </aside>

            <div className="auth-form-panel">
                <div className="auth-form-content">
                    <span className="ui-eyebrow">Підтвердження</span>
                    <h1 id="verify-email-heading" className="mt-2">Підтвердження email</h1>
                    <p>Перевіряємо ваше посилання.</p>

                    {effectiveStatus === 'loading' && (
                        <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-4 py-3 text-sm font-medium text-zinc-600 dark:text-zinc-300">
                            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-blue-600" aria-hidden="true"></div>
                            Підтверджуємо email...
                        </div>
                    )}

                    {effectiveStatus === 'success' && (
                        <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-4 text-sm font-medium text-green-800 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-300">
                            <p className="font-bold">{effectiveMessage}</p>
                            <p className="mt-1">Тепер ваша email-адреса підтверджена.</p>
                            <Link to="/" className="ui-button-primary mt-4 w-full">До входу</Link>
                        </div>
                    )}

                    {effectiveStatus === 'error' && (
                        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                            <p className="font-bold">{effectiveMessage}</p>
                            <p className="mt-1">Увійдіть у профіль і надішліть лист підтвердження повторно.</p>
                            <Link to="/" className="ui-button-primary mt-4 w-full">До входу</Link>
                        </div>
                    )}

                    <p className="auth-form-footer">
                        <Link to="/">Повернутися на головну</Link>
                    </p>
                </div>
            </div>
        </section>
    );
}

export default VerifyEmail;
