import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { formatDate } from '../utils/date';

function Certificates() {
    const [searchParams] = useSearchParams();
    const highlightedCode = searchParams.get('code') || '';
    const [certificates, setCertificates] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [downloadingId, setDownloadingId] = useState(null);

    const fetchCertificates = useCallback(async () => {
        const response = await axios.get('/api/users/my-certificates');
        setCertificates(Array.isArray(response.data) ? response.data : []);
    }, []);

    const loadCertificates = useCallback(async () => {
        setIsLoading(true);
        setError('');
        try {
            await fetchCertificates();
        } catch (err) {
            console.error(err);
            setError(err.response?.data?.error || 'Не вдалося завантажити сертифікати.');
        } finally {
            setIsLoading(false);
        }
    }, [fetchCertificates]);

    useEffect(() => {
        loadCertificates();
    }, [loadCertificates]);

    const handleDownload = async (certificate) => {
        setDownloadingId(certificate.id);
        const loadingToast = toast.loading('Генеруємо сертифікат...');
        try {
            const response = await axios.get(`/api/courses/${certificate.course_id}/certificate`, {
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
            const link = document.createElement('a');
            const safeTitle = String(certificate.course_title || 'курс')
                .replace(/[\\/:*?"<>|]+/g, '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80) || 'курс';
            link.href = url;
            link.setAttribute('download', `Сертифікат_${safeTitle}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
            toast.success('Сертифікат завантажено!', { id: loadingToast });
            try {
                await fetchCertificates();
            } catch (refreshErr) {
                console.error(refreshErr);
            }
        } catch (err) {
            const message = err.response?.data?.error || 'Помилка генерації сертифіката';
            toast.error(message, { id: loadingToast });
        } finally {
            setDownloadingId(null);
        }
    };

    if (isLoading) {
        return <div role="status" aria-label="Завантаження сертифікатів" className="flex justify-center items-center h-72"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600"></div></div>;
    }

    const highlightedMissing = Boolean(highlightedCode)
        && !certificates.some((cert) => String(cert.certificate_code).toUpperCase() === highlightedCode.toUpperCase());

    return (
        <div className="pb-12">
            <div className="page-banner p-7 sm:p-10 mb-8 flex flex-col lg:flex-row justify-between items-start lg:items-end gap-6">
                <div className="relative z-10 max-w-2xl">
                    <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400 mb-6 hover:gap-3 transition-all">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
                        Назад до панелі
                    </Link>
                    <h1 className="mb-3">Мої сертифікати</h1>
                    <p className="text-lg text-zinc-500 dark:text-zinc-400 font-medium">
                        Сертифікати за завершеними курсами та їхні унікальні коди для публічної перевірки.
                    </p>
                </div>
                <Link to="/verify-certificate" className="ui-button-secondary relative z-10 shrink-0">
                    Перевірити сертифікат
                </Link>
            </div>

            {error && (
                <div role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <span>{error}</span>
                    <button type="button" onClick={loadCertificates} className="ui-button-secondary shrink-0">Спробувати ще раз</button>
                </div>
            )}

            {highlightedCode && highlightedMissing && (
                <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                    Сертифікат із кодом <span className="font-mono font-bold">{highlightedCode}</span> не знайдено серед ваших сертифікатів.
                </div>
            )}

            {certificates.length === 0 ? (
                !error && (
                    <div className="app-empty-state text-center py-20">
                        <h3 className="text-xl font-bold text-zinc-900 dark:text-white mb-2">Сертифікатів поки немає</h3>
                        <p className="text-zinc-500 dark:text-zinc-400 font-medium">
                            Завершіть курс і завантажте сертифікат на сторінці курсу — він з’явиться тут.
                        </p>
                    </div>
                )
            ) : (
                <div className="grid grid-cols-1 gap-5">
                    {certificates.map((cert) => {
                        const isActive = cert.status === 'active';
                        const isHighlighted = highlightedCode
                            && String(cert.certificate_code).toUpperCase() === highlightedCode.toUpperCase();
                        return (
                            <article
                                key={cert.id}
                                className={`page-surface p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 ${isHighlighted ? 'ring-2 ring-blue-500' : ''}`}
                            >
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 mb-2">
                                        <span className={`px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest rounded-md ${isActive ? 'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-400'}`}>
                                            {isActive ? 'Активний' : 'Анульовано'}
                                        </span>
                                        {isHighlighted && (
                                            <span className="px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest rounded-md bg-blue-100 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400">
                                                Обраний сертифікат
                                            </span>
                                        )}
                                    </div>
                                    <h2 className="text-xl font-black text-zinc-900 dark:text-white tracking-tight break-words">{cert.course_title}</h2>
                                    <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                                        Видано: {formatDate(cert.issued_at, {}, '—')}
                                        {!isActive && cert.revoked_at && ` · Анульовано: ${formatDate(cert.revoked_at, {}, '—')}`}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-3 mt-3">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-zinc-400">Код:</span>
                                        <Link
                                            to={`/verify-certificate/${cert.certificate_code}`}
                                            className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 hover:underline break-all"
                                        >
                                            {cert.certificate_code}
                                        </Link>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {isActive ? (
                                        <button
                                            type="button"
                                            onClick={() => handleDownload(cert)}
                                            disabled={downloadingId === cert.id}
                                            className="ui-button-primary"
                                        >
                                            {downloadingId === cert.id ? 'Генерація...' : 'Завантажити PDF'}
                                        </button>
                                    ) : (
                                        <span className="text-xs font-semibold text-red-600 dark:text-red-400 max-w-56">
                                            Сертифікат анульовано. Зверніться до викладача щодо перевипуску.
                                        </span>
                                    )}
                                    <Link to={`/verify-certificate/${cert.certificate_code}`} className="ui-button-secondary">
                                        Перевірити
                                    </Link>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default Certificates;
