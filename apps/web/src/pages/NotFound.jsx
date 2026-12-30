import React from 'react';
import { Link } from 'react-router-dom';

function getStoredUser() {
    try {
        return JSON.parse(localStorage.getItem('user')) || null;
    } catch {
        return null;
    }
}

function NotFound() {
    const user = getStoredUser();

    return (
        <div className="max-w-2xl mx-auto px-4 py-16 text-center">
            <p className="text-sm font-black uppercase tracking-[0.3em] text-blue-600 dark:text-blue-400 mb-4">Помилка 404</p>
            <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-zinc-900 dark:text-white mb-4">
                Сторінку не знайдено
            </h1>
            <p className="text-base text-zinc-500 dark:text-zinc-400 font-medium mb-8">
                Можливо, посилання застаріло або сторінку було переміщено. Перевірте адресу або поверніться на головну.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                {user ? (
                    <Link to="/dashboard" className="ui-button-primary w-full sm:w-auto">До навчання</Link>
                ) : (
                    <Link to="/" className="ui-button-primary w-full sm:w-auto">На головну</Link>
                )}
                <Link to="/catalog" className="ui-button-secondary w-full sm:w-auto">Каталог курсів</Link>
            </div>
        </div>
    );
}

export default NotFound;
