import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';

function Register() {
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState('student');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [registered, setRegistered] = useState(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        if (password.length < 6 || password.length > 128 || !/\d/.test(password)) {
            setError('Пароль має містити від 6 до 128 символів і хоча б одну цифру.');
            return;
        }
        setIsLoading(true);
        try {
            const response = await axios.post('/api/auth/register', { name, email, password, role });
            setRegistered({
                email,
                emailVerification: response.data?.email_verification || null
            });
            toast.success('Реєстрація успішна!');
        } catch (err) {
            const message = err.response?.data?.error || 'Помилка підключення до сервера';
            setError(message);
            toast.error('Помилка реєстрації');
        } finally {
            setIsLoading(false);
        }
    };

    const verification = registered?.emailVerification;
    const devVerifyToken = verification?.dev_token;

    return (
        <section className="auth-layout" aria-labelledby="register-heading">
            <div className="auth-aside auth-aside-register">
                <div className="auth-aside-content">
                    <div className="app-brand-mark" aria-hidden="true">e</div>
                    <span className="ui-eyebrow text-white/70">ТВОЯ ІСТОРІЯ ПОЧИНАЄТЬСЯ</span>
                    <h2>Будь новачком у чомусь новому.</h2>
                    <p>Збирай навички, проходь власний маршрут і помічай, як далеко ти вже зайшов.</p>
                </div>
                <div className="auth-aside-note">EPLATFORM <span>—</span> ТВІЙ МАРШРУТ</div>
            </div>

            <div className="auth-form-panel">
                <div className="auth-form-content">
                    {registered ? (
                        <>
                            <span className="ui-eyebrow">Майже готово</span>
                            <h1 id="register-heading" className="mt-2">Перевірте пошту</h1>
                            <p>
                                Акаунт для <span className="font-bold text-zinc-700 dark:text-zinc-200">{registered.email}</span> створено.
                                {verification?.sent
                                    ? ' Ми надіслали лист із посиланням для підтвердження email.'
                                    : ' Підтвердьте email-адресу за посиланням із листа або повторно надішліть лист у профілі.'}
                            </p>

                            {devVerifyToken && (
                                <div className="mb-5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300">
                                    <p className="text-xs font-bold uppercase tracking-widest mb-1">Локальний режим (SMTP не налаштовано)</p>
                                    <Link
                                        to={`/verify-email?token=${encodeURIComponent(devVerifyToken)}`}
                                        className="font-bold underline break-all"
                                    >
                                        Підтвердити email за посиланням
                                    </Link>
                                </div>
                            )}

                            <Link to="/" className="ui-button-primary w-full">
                                Перейти до входу
                            </Link>

                            <p className="auth-form-footer">
                                Лист не прийшов? Увійдіть і надішліть його повторно у <Link to="/">профілі</Link>.
                            </p>
                        </>
                    ) : (
                        <>
                            <span className="ui-eyebrow">Почнімо разом</span>
                            <h1 id="register-heading" className="mt-2">Створіть акаунт</h1>
                            <p>Заповніть кілька даних, щоб розпочати навчання.</p>

                            {error && (
                                <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="auth-form">
                                <div>
                                    <label htmlFor="register-name">Повне ім'я</label>
                                    <input
                                        id="register-name"
                                        type="text"
                                        autoComplete="name"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        required
                                        disabled={isLoading}
                                        className="ui-input disabled:opacity-60"
                                        placeholder="Іван Іванов"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="register-email">Email адреса</label>
                                    <input
                                        id="register-email"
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
                                <div>
                                    <label htmlFor="register-password">Пароль</label>
                                    <input
                                        id="register-password"
                                        type="password"
                                        autoComplete="new-password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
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
                                    <label htmlFor="register-role">Я реєструюся як</label>
                                    <select
                                        id="register-role"
                                        value={role}
                                        onChange={(e) => setRole(e.target.value)}
                                        disabled={isLoading}
                                        className="ui-input disabled:opacity-60"
                                    >
                                        <option value="student">Студент</option>
                                        <option value="teacher">Викладач</option>
                                    </select>
                                </div>
                                <button type="submit" disabled={isLoading} className="ui-button-primary mt-1 w-full disabled:opacity-60 disabled:cursor-not-allowed">
                                    {isLoading ? 'Створюємо акаунт...' : 'Створити акаунт'}
                                </button>
                            </form>

                            <p className="auth-form-footer">
                                Вже маєте акаунт? <Link to="/">Увійти</Link>
                            </p>
                            <p className="auth-form-footer mt-2">
                                <Link to="/catalog">Переглянути каталог курсів</Link>
                            </p>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
}

export default Register;
