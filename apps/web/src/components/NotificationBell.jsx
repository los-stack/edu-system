import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { formatDateTime } from '../utils/date';

function NotificationBell() {
    const [notifications, setNotifications] = useState([]);
    const [isOpen, setIsOpen] = useState(false);
    const [error, setError] = useState('');
    const dropdownRef = useRef(null);
    const buttonRef = useRef(null);

    useEffect(() => {
        let isMounted = true;

        const fetchNotifications = async () => {
            try {
                const res = await axios.get('/api/notifications');
                if (isMounted) {
                    setNotifications(Array.isArray(res.data) ? res.data : []);
                    setError('');
                }
            } catch (err) {
                console.error('Помилка завантаження сповіщень:', err);
                if (isMounted) {
                    setError('Не вдалося завантажити сповіщення.');
                }
            }
        };

        fetchNotifications();
        const interval = setInterval(fetchNotifications, 30000);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, []);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setIsOpen(false);
                buttonRef.current?.focus();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen]);

    const unreadCount = notifications.filter(n => !n.is_read).length;

    const toggleDropdown = async () => {
        const nextOpen = !isOpen;
        setIsOpen(nextOpen);
        if (nextOpen && unreadCount > 0) {
            try {
                await axios.put('/api/notifications/read-all');
                setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
                setError('');
            } catch (err) {
                console.error('Помилка оновлення статусу сповіщень:', err);
                setError('Не вдалося позначити сповіщення як прочитані.');
            }
        }
    };

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                ref={buttonRef}
                type="button"
                onClick={toggleDropdown}
                className="app-icon-button relative"
                aria-label={`Сповіщення${unreadCount ? `, непрочитаних: ${unreadCount}` : ''}`}
                aria-expanded={isOpen}
                aria-controls="notifications-panel"
            >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"></path></svg>

                {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 flex h-3 w-3" aria-hidden="true">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500 border-2 border-white dark:border-zinc-900"></span>
                    </span>
                )}
            </button>

            {isOpen && (
                <div
                    id="notifications-panel"
                    role="region"
                    aria-label="Сповіщення"
                    className="page-surface absolute right-0 mt-2 w-[min(20rem,calc(100vw_-_2rem))] z-50 overflow-hidden transform opacity-100 scale-100 transition-all origin-top-right"
                >
                    <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 flex justify-between items-center">
                        <h3 className="text-sm font-bold text-zinc-900 dark:text-white tracking-tight">Сповіщення</h3>
                        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{notifications.length} всього</span>
                    </div>

                    {error && (
                        <p role="alert" className="px-4 py-2 text-xs font-medium text-red-600 dark:text-red-400 border-b border-red-100 dark:border-red-900/40 bg-red-50/50 dark:bg-red-950/20">
                            {error}
                        </p>
                    )}

                    <div className="max-h-100 overflow-y-auto custom-scrollbar">
                        {notifications.length === 0 ? (
                            <div className="p-6 text-center text-sm text-zinc-500 dark:text-zinc-400 font-medium">
                                У вас поки немає нових сповіщень.
                            </div>
                        ) : (
                            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                                {notifications.map(notification => {
                                    const content = (
                                        <div className="flex gap-3 items-start">
                                            <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center mt-0.5 ${
                                                notification.type === 'grade' || notification.type === 'certificate'
                                                    ? 'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400'
                                                    : notification.type === 'enrollment'
                                                        ? 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400'
                                                        : 'bg-blue-100 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                                            }`}>
                                                {notification.type === 'grade' || notification.type === 'certificate' ? (
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"></path></svg>
                                                ) : (
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <p className={`text-sm break-words ${!notification.is_read ? 'font-bold text-zinc-900 dark:text-white' : 'font-medium text-zinc-700 dark:text-zinc-300'}`}>
                                                    {notification.message}
                                                </p>
                                                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                                                    {formatDateTime(notification.created_at, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }, '—')}
                                                </p>
                                            </div>
                                        </div>
                                    );

                                    return (
                                        <li key={notification.id} className={`hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors ${!notification.is_read ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}>
                                            {notification.link ? (
                                                <Link
                                                    to={notification.link}
                                                    onClick={() => setIsOpen(false)}
                                                    className="block px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                                                >
                                                    {content}
                                                </Link>
                                            ) : (
                                                <div className="px-4 py-3">{content}</div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default NotificationBell;
