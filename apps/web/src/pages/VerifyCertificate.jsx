import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';

function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('uk-UA', { day: '2-digit', month: 'long', year: 'numeric' });
}

function VerifyCertificate() {
    const { code: codeParam } = useParams();
    const navigate = useNavigate();
    const [codeInput, setCodeInput] = useState(codeParam || '');
    const [result, setResult] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        setCodeInput(codeParam || '');
        if (!codeParam) {
            setResult(null);
            setError('');
            return;
        }

        let isActive = true;
        const verify = async () => {
            setIsLoading(true);
            setError('');
            setResult(null);
            try {
                const response = await axios.get(`/api/public/certificates/${encodeURIComponent(codeParam)}`);
                if (isActive) {
                    setResult(response.data);
                }
            } catch (err) {
                if (isActive) {
                    setError(err.response?.data?.error || 'Не вдалося перевірити сертифікат.');
                }
            } finally {
                if (isActive) {
                    setIsLoading(false);
                }
            }
        };
        verify();
        return () => {
            isActive = false;
        };
    }, [codeParam]);

    const handleSubmit = (e) => {
        e.preventDefault();
        const trimmed = codeInput.trim();
        if (!trimmed) return;
        navigate(`/verify-certificate/${encodeURIComponent(trimmed)}`);
    };

    const certificate = result?.certificate;
    const isValid = Boolean(result?.valid);

    return (
        <div className="pb-12">
            <div className="page-banner p-7 sm:p-10 mb-8">
                <div className="relative z-10 max-w-2xl">
                    <span className="ui-eyebrow">Публічна перевірка</span>
                    <h1 className="mt-3 mb-3">Перевірка сертифіката</h1>
                    <p className="text-lg text-zinc-500 dark:text-zinc-400 font-medium">
                        Введіть унікальний код сертифіката, щоб підтвердити його дійсність.
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-5">
                    <form onSubmit={handleSubmit} className="page-surface p-7 space-y-4">
                        <div>
                            <label htmlFor="certificate-code" className="block text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-2">
                                Код сертифіката
                            </label>
                            <input
                                id="certificate-code"
                                type="text"
                                value={codeInput}
                                onChange={(e) => setCodeInput(e.target.value)}
                                placeholder="Наприклад: EPL-2026-XXXXXXXX"
                                className="ui-input font-mono"
                                required
                            />
                        </div>
                        <button type="submit" className="ui-button-primary w-full">
                            Перевірити
                        </button>
                    </form>
                </div>

                <div className="lg:col-span-7">
                    {isLoading && (
                        <div className="page-surface p-8 flex items-center gap-3 text-sm font-medium text-zinc-500 dark:text-zinc-400">
                            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-blue-600"></div>
                            Перевіряємо сертифікат...
                        </div>
                    )}

                    {!isLoading && error && (
                        <div role="alert" className="page-surface p-8 border-red-200 dark:border-red-900/50">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-400 text-xs font-black uppercase tracking-widest mb-4">
                                Сертифікат не знайдено
                            </div>
                            <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">{error}</p>
                        </div>
                    )}

                    {!isLoading && !error && result && certificate && (
                        <div className={`page-surface p-8 border-2 ${isValid ? 'border-green-300 dark:border-green-700/60' : 'border-red-300 dark:border-red-800/60'}`}>
                            <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg text-xs font-black uppercase tracking-widest mb-5 ${isValid ? 'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-400'}`}>
                                <span className={`w-2 h-2 rounded-full ${isValid ? 'bg-green-500' : 'bg-red-500'}`}></span>
                                {isValid ? 'Сертифікат дійсний' : 'Сертифікат анульовано'}
                            </div>

                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                <div>
                                    <dt className="text-[11px] font-black uppercase tracking-widest text-zinc-400 mb-1">Власник</dt>
                                    <dd className="text-base font-bold text-zinc-900 dark:text-white">{certificate.student_name}</dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] font-black uppercase tracking-widest text-zinc-400 mb-1">Курс</dt>
                                    <dd className="text-base font-bold text-zinc-900 dark:text-white">{certificate.course_title}</dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] font-black uppercase tracking-widest text-zinc-400 mb-1">Код</dt>
                                    <dd className="text-sm font-mono font-bold text-zinc-700 dark:text-zinc-200 break-all">{certificate.code}</dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] font-black uppercase tracking-widest text-zinc-400 mb-1">Дата видачі</dt>
                                    <dd className="text-sm font-bold text-zinc-700 dark:text-zinc-200">{formatDate(certificate.issued_at)}</dd>
                                </div>
                                {certificate.status === 'revoked' && (
                                    <div className="sm:col-span-2">
                                        <dt className="text-[11px] font-black uppercase tracking-widest text-red-500 mb-1">Анульовано</dt>
                                        <dd className="text-sm font-bold text-red-600 dark:text-red-400">{formatDate(certificate.revoked_at)}</dd>
                                    </div>
                                )}
                            </dl>

                            {!isValid && (
                                <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                                    Цей сертифікат було анульовано. Якщо ви вважаєте, що це помилка, зверніться до викладача курсу або адміністратора платформи.
                                </p>
                            )}
                        </div>
                    )}

                    {!isLoading && !error && !result && (
                        <div className="app-empty-state p-8 text-sm text-zinc-500 dark:text-zinc-400 font-medium">
                            Введіть код сертифіката ліворуч, щоб перевірити його дійсність.
                        </div>
                    )}
                </div>
            </div>

            <div className="mt-10 text-sm">
                <Link to="/catalog" className="font-bold text-blue-600 dark:text-blue-400 hover:underline">
                    Переглянути каталог курсів →
                </Link>
            </div>
        </div>
    );
}

export default VerifyCertificate;
