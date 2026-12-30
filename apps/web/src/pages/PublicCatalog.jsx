import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';

function stripHtml(html) {
    if (!html) return '';
    return String(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function getStoredUser() {
    try {
        return JSON.parse(localStorage.getItem('user')) || null;
    } catch {
        return null;
    }
}

function PublicCatalog() {
    const { id } = useParams();
    const [courses, setCourses] = useState([]);
    const [course, setCourse] = useState(null);
    const [query, setQuery] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [reloadToken, setReloadToken] = useState(0);
    const user = getStoredUser();

    useEffect(() => {
        let isActive = true;
        const load = async () => {
            setIsLoading(true);
            setError('');
            try {
                if (id) {
                    const res = await axios.get(`/api/public/courses/${encodeURIComponent(id)}`);
                    if (isActive) {
                        setCourse(res.data);
                    }
                } else {
                    const res = await axios.get('/api/public/courses');
                    if (isActive) {
                        setCourses(Array.isArray(res.data) ? res.data : []);
                    }
                }
            } catch (err) {
                if (isActive) {
                    setError(err.response?.data?.error || (id
                        ? 'Не вдалося завантажити курс.'
                        : 'Не вдалося завантажити каталог курсів.'));
                }
            } finally {
                if (isActive) {
                    setIsLoading(false);
                }
            }
        };
        load();
        return () => {
            isActive = false;
        };
    }, [id, reloadToken]);

    const filteredCourses = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return courses;
        return courses.filter((item) =>
            String(item.title || '').toLowerCase().includes(normalized)
            || String(item.teacher_name || '').toLowerCase().includes(normalized)
            || stripHtml(item.description).toLowerCase().includes(normalized)
        );
    }, [courses, query]);

    if (isLoading) {
        return <div role="status" aria-label="Завантаження каталогу" className="flex justify-center items-center h-96"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600"></div></div>;
    }

    if (id) {
        if (error || !course) {
            return (
                <div className="pb-12">
                    <div className="page-banner p-7 sm:p-10 mb-8">
                        <Link to="/catalog" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400 mb-6 hover:gap-3 transition-all">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
                            До каталогу курсів
                        </Link>
                        <h1 className="mb-2">Курс недоступний</h1>
                        <p role="alert" className="text-lg text-zinc-500 dark:text-zinc-400 font-medium">{error || 'Курс не знайдено.'}</p>
                        {error && (
                            <button type="button" onClick={() => setReloadToken(token => token + 1)} className="ui-button-secondary mt-4">
                                Спробувати ще раз
                            </button>
                        )}
                    </div>
                </div>
            );
        }

        const descriptionText = stripHtml(course.description);
        return (
            <div className="pb-12">
                <div className="page-banner p-7 sm:p-10 mb-8">
                    <div className="relative z-10 max-w-3xl">
                        <Link to="/catalog" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400 mb-6 hover:gap-3 transition-all">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
                            До каталогу курсів
                        </Link>
                        <span className="ui-eyebrow">Каталог курсів</span>
                        <h1 className="mt-3 mb-3 break-words">{course.title}</h1>
                        <p className="text-base text-zinc-500 dark:text-zinc-400 font-medium">
                            Викладач: <span className="font-bold text-zinc-700 dark:text-zinc-200 break-words">{course.teacher_name || '—'}</span>
                        </p>
                        <div className="flex flex-wrap gap-3 mt-5 text-xs font-bold text-zinc-500 dark:text-zinc-400">
                            <span className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800">Завдань: {course.assignments_count}</span>
                            <span className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800">Тестів: {course.quizzes_count}</span>
                            <span className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800">Студентів: {course.students_count}</span>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    <div className="lg:col-span-8 page-surface p-7 sm:p-9">
                        <h2 className="text-xl font-black text-zinc-900 dark:text-white tracking-tight mb-4">Про курс</h2>
                        {descriptionText ? (
                            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-line break-words">{descriptionText}</p>
                        ) : (
                            <p className="text-sm text-zinc-500 dark:text-zinc-400 italic">Опис курсу ще не додано.</p>
                        )}
                    </div>

                    <aside className="lg:col-span-4">
                        <div className="page-surface p-7 space-y-4">
                            <h2 className="text-lg font-black text-zinc-900 dark:text-white tracking-tight">Навчання на курсі</h2>
                            {user ? (
                                <>
                                    <Link to={`/course/${course.id}`} className="ui-button-primary w-full">
                                        Відкрити курс
                                    </Link>
                                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                                        Якщо ви ще не зараховані, скористайтеся кнопкою «Приєднатися» на панелі навчання.
                                    </p>
                                    <Link to="/dashboard" className="block text-center text-sm font-bold text-blue-600 dark:text-blue-400 hover:underline">
                                        Перейти до панелі навчання
                                    </Link>
                                </>
                            ) : (
                                <>
                                    <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                                        Увійдіть у свій акаунт, щоб записатися на курс, виконувати завдання та отримати сертифікат.
                                    </p>
                                    <Link to="/" className="ui-button-primary w-full">Увійти</Link>
                                    <Link to="/register" className="ui-button-secondary w-full">Зареєструватися</Link>
                                </>
                            )}
                            <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800">
                                <Link to={`/verify-certificate`} className="text-xs font-bold text-zinc-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                                    Перевірити сертифікат →
                                </Link>
                            </div>
                        </div>
                    </aside>
                </div>
            </div>
        );
    }

    return (
        <div className="pb-12">
            <div className="page-banner p-7 sm:p-10 mb-8">
                <div className="relative z-10 max-w-2xl">
                    <span className="ui-eyebrow">Відкритий доступ</span>
                    <h1 className="mt-3 mb-3">Каталог курсів EPlatform</h1>
                    <p className="text-lg text-zinc-500 dark:text-zinc-400 font-medium">
                        Ознайомтеся з курсами платформи та оберіть напрям для навчання.
                    </p>
                </div>
            </div>

            {error && (
                <div role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span>{error}</span>
                    <button type="button" onClick={() => setReloadToken(token => token + 1)} className="ui-button-secondary self-start sm:self-auto">
                        Спробувати ще раз
                    </button>
                </div>
            )}

            <div className="mb-6 max-w-md">
                <label htmlFor="catalog-search" className="sr-only">Пошук курсів</label>
                <input
                    id="catalog-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Пошук за назвою, викладачем чи описом..."
                    className="ui-input"
                />
            </div>

            {!error && (filteredCourses.length === 0 ? (
                <div className="app-empty-state text-center py-20">
                    <h3 className="text-xl font-bold text-zinc-900 dark:text-white mb-2">
                        {courses.length === 0 ? 'Курсів поки немає' : 'Нічого не знайдено'}
                    </h3>
                    <p className="text-zinc-500 dark:text-zinc-400 font-medium">
                        {courses.length === 0
                            ? 'Щойно викладачі створять курси, вони з’являться тут.'
                            : 'Спробуйте змінити пошуковий запит.'}
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {filteredCourses.map((item) => {
                        const descriptionText = stripHtml(item.description);
                        return (
                            <article key={item.id} className="page-surface p-6 flex flex-col min-w-0">
                                <span className="ui-eyebrow mb-2 break-words">{item.teacher_name || 'Викладач'}</span>
                                <h2 className="text-lg font-black text-zinc-900 dark:text-white tracking-tight mb-2 break-words">{item.title}</h2>
                                <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed flex-1 line-clamp-3 break-words">
                                    {descriptionText || 'Опис курсу ще не додано.'}
                                </p>
                                <div className="flex flex-wrap gap-2 mt-4 text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                                    <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">Завдань: {item.assignments_count}</span>
                                    <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">Тестів: {item.quizzes_count}</span>
                                    <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">Студентів: {item.students_count}</span>
                                </div>
                                <Link to={`/catalog/${item.id}`} className="ui-button-secondary mt-5 w-full">
                                    Детальніше про курс
                                </Link>
                            </article>
                        );
                    })}
                </div>
            ))}
        </div>
    );
}

export default PublicCatalog;
