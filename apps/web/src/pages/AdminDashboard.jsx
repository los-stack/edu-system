import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import ConfirmModal from '../components/ConfirmModal';

const ADMIN_TABS = ['users', 'courses'];

function AdminDashboard() {
    const navigate = useNavigate();
    const [users, setUsers] = useState([]);
    const [courses, setCourses] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [activeTab, setActiveTab] = useState('users');
    const [currentUserId, setCurrentUserId] = useState(null);
    const [updatingRoleId, setUpdatingRoleId] = useState(null);
    const [confirmDialog, setConfirmDialog] = useState(null);

    useEffect(() => {
        const fetchAdminData = async () => {
            try {
                const profileRes = await axios.get('/api/users/profile');
                if (profileRes.data.role !== 'admin') {
                    toast.error('Доступ заборонено');
                    navigate('/dashboard');
                    return;
                }
                setCurrentUserId(profileRes.data.id);

                const [usersRes, coursesRes] = await Promise.all([
                    axios.get('/api/admin/users').catch(() => ({ data: [] })), 
                    axios.get('/api/courses')
                ]);

                setUsers(Array.isArray(usersRes.data) ? usersRes.data : []);
                setCourses(Array.isArray(coursesRes.data) ? coursesRes.data : []);

            } catch {
                setError('Не вдалося завантажити дані.');
            } finally {
                setIsLoading(false);
            }
        };

        fetchAdminData();
    }, [navigate]);

    const handleRoleChange = async (userId, newRole) => {
        setUpdatingRoleId(userId);
        try {
            const res = await axios.put(`/api/admin/users/${userId}/role`, { role: newRole });
            const updatedUser = res.data?.user;
            setUsers((prevUsers) => prevUsers.map((u) => (
                u.id === userId
                    ? { ...u, ...(updatedUser || {}), role: updatedUser?.role || newRole }
                    : u
            )));
            toast.success('Роль успішно оновлено');
        } catch (err) {
            toast.error(err.response?.data?.error || 'Помилка оновлення ролі');
        } finally {
            setUpdatingRoleId(null);
        }
    };

    const stats = useMemo(() => {
        const students = users.filter(u => u.role === 'student').length;
        const teachers = users.filter(u => u.role === 'teacher').length;
        const totalCourses = courses.length;
        return { students, teachers, totalCourses, totalUsers: users.length };
    }, [users, courses]);

    const handleDeleteUser = (userId, userName) => {
        setConfirmDialog({
            title: 'Видалити користувача?',
            message: `Ви впевнені, що хочете видалити користувача ${userName}? Всі його дані будуть втрачені.`,
            action: async () => {
                try {
                    await axios.delete(`/api/admin/users/${userId}`);
                    setUsers(prev => prev.filter(u => u.id !== userId));
                    toast.success('Користувача видалено');
                } catch (err) {
                    toast.error(err.response?.data?.error || 'Помилка видалення користувача');
                    throw err;
                }
            }
        });
    };

    const handleDeleteCourse = (courseId, courseTitle) => {
        setConfirmDialog({
            title: 'Видалити курс?',
            message: `Ви впевнені, що хочете видалити курс «${courseTitle}»? Всі завдання та результати будуть видалені.`,
            action: async () => {
                try {
                    await axios.delete(`/api/admin/courses/${courseId}`);
                    setCourses(prev => prev.filter(c => c.id !== courseId));
                    toast.success('Курс видалено');
                } catch (err) {
                    toast.error(err.response?.data?.error || 'Помилка видалення курсу');
                    throw err;
                }
            }
        });
    };

    const handleTabKeyDown = (event) => {
        let nextIndex = null;
        const currentIndex = ADMIN_TABS.indexOf(activeTab);
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            nextIndex = (currentIndex + 1) % ADMIN_TABS.length;
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            nextIndex = (currentIndex - 1 + ADMIN_TABS.length) % ADMIN_TABS.length;
        } else if (event.key === 'Home') {
            nextIndex = 0;
        } else if (event.key === 'End') {
            nextIndex = ADMIN_TABS.length - 1;
        }
        if (nextIndex === null) return;
        event.preventDefault();
        const nextTab = ADMIN_TABS[nextIndex];
        setActiveTab(nextTab);
        window.requestAnimationFrame(() => document.getElementById(`admin-tab-${nextTab}`)?.focus());
    };

    const getRoleBadge = (role) => {
        switch (role) {
            case 'admin': return <span className="px-2.5 py-1 rounded-lg text-[10px] font-black tracking-widest uppercase bg-zinc-900 text-white dark:bg-white dark:text-zinc-900">Адмін</span>;
            case 'teacher': return <span className="px-2.5 py-1 rounded-lg text-[10px] font-black tracking-widest uppercase bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400 border border-blue-100 dark:border-blue-900/30">Викладач</span>;
            case 'student': return <span className="px-2.5 py-1 rounded-lg text-[10px] font-black tracking-widest uppercase bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">Студент</span>;
            default: return <span className="px-2.5 py-1 rounded-lg text-[10px] font-black tracking-widest uppercase bg-zinc-50 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">Невідомо</span>;
        }
    };

    if (isLoading) return <div role="status" aria-label="Завантаження даних адміністрування" className="flex justify-center items-center h-[60vh]"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>;

    return (
        <div className="w-full relative mt-2 pb-12">
            
            <div className="page-banner p-7 sm:p-10 mb-8 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-8">
                
                <div className="relative z-10 max-w-xl">
                    <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400 mb-6 hover:gap-3 transition-all">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
                        Назад до панелі
                    </Link>
                    <h1>Керування платформою</h1>
                    <p className="text-lg text-zinc-500 dark:text-zinc-400 font-medium">Центр управління користувачами та навчальним контентом.</p>
                </div>

                <div className="relative z-10 grid grid-cols-2 sm:grid-cols-3 gap-4 w-full lg:w-auto">
                    <div className="page-surface p-5">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-1">Студентів</p>
                        <p className="text-3xl font-black text-zinc-900 dark:text-white">{stats.students}</p>
                    </div>
                    <div className="page-surface p-5">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-1">Викладачів</p>
                        <p className="text-3xl font-black text-blue-600 dark:text-blue-400">{stats.teachers}</p>
                    </div>
                    <div className="page-surface col-span-2 sm:col-span-1 p-5">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-1">Курсів</p>
                        <p className="text-3xl font-black text-zinc-900 dark:text-white">{stats.totalCourses}</p>
                    </div>
                </div>
            </div>

            {error && <div role="alert" className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-2xl font-medium">{error}</div>}

            <div className="segmented-control mb-8" role="tablist" aria-label="Розділи керування" onKeyDown={handleTabKeyDown}>
                <button
                    type="button"
                    id="admin-tab-users"
                    onClick={() => setActiveTab('users')}
                    data-active={activeTab === 'users'}
                    role="tab"
                    aria-selected={activeTab === 'users'}
                    aria-controls="admin-panel-users"
                    tabIndex={activeTab === 'users' ? 0 : -1}
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"></path></svg>
                    Користувачі
                </button>
                <button
                    type="button"
                    id="admin-tab-courses"
                    onClick={() => setActiveTab('courses')}
                    data-active={activeTab === 'courses'}
                    role="tab"
                    aria-selected={activeTab === 'courses'}
                    aria-controls="admin-panel-courses"
                    tabIndex={activeTab === 'courses' ? 0 : -1}
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477-4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"></path></svg>
                    Всі курси
                </button>
            </div>

            {activeTab === 'users' && (
                <div id="admin-panel-users" role="tabpanel" aria-labelledby="admin-tab-users" tabIndex={0} className="page-surface overflow-hidden">
                    <div className="px-6 py-5 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-transparent">
                        <h2 className="text-lg font-bold text-zinc-900 dark:text-white">Керування користувачами</h2>
                    </div>
                    
                    {users.length === 0 ? (
                        <div className="p-10 text-center text-zinc-500">Користувачів не знайдено</div>
                    ) : (
                        <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                            {users.map(u => (
                                <div key={u.id} className="p-5 sm:px-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors">
                                    <div className="flex items-center gap-4">
                                        <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center font-bold text-zinc-600 dark:text-zinc-300 shrink-0" aria-hidden="true">
                                            {(u.name || '?').charAt(0).toUpperCase()}
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="font-bold text-zinc-900 dark:text-white text-sm break-words">
                                                {u.name || 'Користувач'}
                                            </h3>
                                            <p className="text-xs text-zinc-500 font-medium break-all">{u.email}</p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                                        {getRoleBadge(u.role)}
                                        <label className="sr-only" htmlFor={`role-select-${u.id}`}>Роль користувача {u.name}</label>
                                        <select
                                            id={`role-select-${u.id}`}
                                            value={u.role}
                                            onChange={(e) => handleRoleChange(u.id, e.target.value)}
                                            disabled={u.id === currentUserId || updatingRoleId === u.id}
                                            title={u.id === currentUserId ? 'Не можна змінити власну роль' : 'Змінити роль'}
                                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
                                        >
                                            <option value="student">Студент</option>
                                            <option value="teacher">Викладач</option>
                                            <option value="admin">Адміністратор</option>
                                        </select>
                                        {u.id === currentUserId && (
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Це ви</span>
                                        )}
                                        {u.role !== 'admin' && u.id !== currentUserId && (
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteUser(u.id, u.name)}
                                                className="p-2 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-all"
                                                aria-label={`Видалити користувача ${u.name}`}
                                            >
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {activeTab === 'courses' && (
                <div id="admin-panel-courses" role="tabpanel" aria-labelledby="admin-tab-courses" tabIndex={0} className="page-surface overflow-hidden">
                    <div className="px-6 py-5 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-transparent">
                        <h2 className="text-lg font-bold text-zinc-900 dark:text-white">Керування курсами</h2>
                    </div>
                    
                    {courses.length === 0 ? (
                        <div className="p-10 text-center text-zinc-500">Курсів ще немає</div>
                    ) : (
                        <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                            {courses.map(course => (
                                <div key={course.id} className="p-5 sm:px-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors">
                                    <div className="min-w-0">
                                        <h3 className="font-bold text-zinc-900 dark:text-white text-sm mb-1 break-words">{course.title}</h3>
                                        <p className="text-xs font-medium text-zinc-500 flex items-center gap-1.5">
                                            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>
                                            <span className="break-words">{course.teacher_name}</span>
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3 w-full sm:w-auto">
                                        <Link 
                                            to={`/course/${course.id}`} 
                                            className="px-4 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-xl text-xs font-bold hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors shadow-sm"
                                        >
                                            Відкрити
                                        </Link>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteCourse(course.id, course.title)}
                                            className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors"
                                            aria-label={`Видалити курс ${course.title}`}
                                        >
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            <ConfirmModal
                isOpen={Boolean(confirmDialog)}
                title={confirmDialog?.title || ''}
                message={confirmDialog?.message || ''}
                onClose={() => setConfirmDialog(null)}
                onConfirm={async () => {
                    if (confirmDialog?.action) {
                        await confirmDialog.action();
                    }
                }}
            />
        </div>
    );
}

export default AdminDashboard;