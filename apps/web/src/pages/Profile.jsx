import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { getApiAssetUrl } from '../apiConfig';

const AVATAR_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const AVATAR_MAX_SIZE_BYTES = 2 * 1024 * 1024;

function persistStoredUser(userData) {
    let storedUser = {};
    try {
        storedUser = JSON.parse(localStorage.getItem('user')) || {};
    } catch {
        storedUser = {};
    }
    localStorage.setItem('user', JSON.stringify({ ...storedUser, ...userData }));
    window.dispatchEvent(new Event('user-updated'));
}

function Profile() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState('');

    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [isSavingProfile, setIsSavingProfile] = useState(false);
    const [profileError, setProfileError] = useState('');

    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [isSavingPassword, setIsSavingPassword] = useState(false);
    const [passwordError, setPasswordError] = useState('');

    const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
    const [isDeletingAvatar, setIsDeletingAvatar] = useState(false);
    const avatarInputRef = useRef(null);
    const [verificationNotice, setVerificationNotice] = useState(null);
    const [isResendingVerification, setIsResendingVerification] = useState(false);
    const [resendDevUrl, setResendDevUrl] = useState('');

    useEffect(() => {
        const fetchProfile = async () => {
            setIsLoading(true);
            setLoadError('');
            try {
                const res = await axios.get('/api/users/profile');
                setUser(res.data);
                setName(res.data.name);
                setEmail(res.data.email);
                persistStoredUser(res.data);
            } catch (error) {
                if (error.response?.status === 401) {
                    localStorage.removeItem('user');
                    navigate('/');
                    return;
                }
                const message = error.response?.data?.error || 'Не вдалося завантажити профіль';
                setLoadError(message);
                toast.error(message);
            } finally {
                setIsLoading(false);
            }
        };
        fetchProfile();
    }, [navigate]);

    const handleProfileUpdate = async (e) => {
        e.preventDefault();
        setIsSavingProfile(true);
        setProfileError('');
        try {
            const res = await axios.put('/api/users/profile', { name, email });
            const updatedUser = res.data.user || res.data;
            setUser({ ...user, ...updatedUser });
            setName(updatedUser.name);
            setEmail(updatedUser.email);
            persistStoredUser(updatedUser);

            const verification = res.data.email_verification;
            if (verification) {
                setVerificationNotice({
                    sent: Boolean(verification.sent),
                    devUrl: verification.dev_url || ''
                });
                setResendDevUrl('');
            }
            
            toast.success('Особисті дані успішно оновлено!');
        } catch (error) {
            const message = error.response?.data?.error || 'Помилка при оновленні профілю';
            setProfileError(message);
            toast.error(message);
        } finally {
            setIsSavingProfile(false);
        }
    };

    const handleResendVerification = async () => {
        setIsResendingVerification(true);
        try {
            const res = await axios.post('/api/auth/resend-verification');
            const devUrl = res.data?.dev_verify_url || '';
            setResendDevUrl(devUrl);
            toast.success(res.data?.message || 'Лист із підтвердженням надіслано.');
        } catch (error) {
            toast.error(error.response?.data?.error || 'Не вдалося надіслати лист підтвердження');
        } finally {
            setIsResendingVerification(false);
        }
    };

    const handleAvatarUpload = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        if (!AVATAR_ALLOWED_TYPES.includes(file.type)) {
            toast.error('Дозволено лише зображення JPG, PNG або WebP');
            e.target.value = '';
            return;
        }
        if (file.size > AVATAR_MAX_SIZE_BYTES) {
            toast.error('Максимальний розмір зображення: 2 МБ');
            e.target.value = '';
            return;
        }

        const formData = new FormData();
        formData.append('avatar', file);
        setIsUploadingAvatar(true);
        try {
            const res = await axios.post('/api/users/avatar', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const updatedUser = { ...user, avatar_url: res.data.avatar_url };
            setUser(updatedUser);
            persistStoredUser(updatedUser);
            toast.success(res.data.message || 'Аватарку успішно оновлено!');
        } catch (error) {
            toast.error(error.response?.data?.error || 'Помилка при завантаженні аватарки');
        } finally {
            setIsUploadingAvatar(false);
            if (avatarInputRef.current) avatarInputRef.current.value = '';
        }
    };

    const handleAvatarDelete = async () => {
        if (!user?.avatar_url) return;
        setIsDeletingAvatar(true);
        try {
            await axios.delete('/api/users/avatar');
            const updatedUser = { ...user, avatar_url: null };
            setUser(updatedUser);
            persistStoredUser(updatedUser);
            toast.success('Аватарку успішно видалено!');
            if (avatarInputRef.current) avatarInputRef.current.value = '';
        } catch (error) {
            toast.error(error.response?.data?.error || 'Помилка при видаленні аватарки');
        } finally {
            setIsDeletingAvatar(false);
        }
    };

    const handlePasswordUpdate = async (e) => {
        e.preventDefault();
        setPasswordError('');
        if (newPassword !== confirmPassword) {
            const message = 'Нові паролі не співпадають';
            setPasswordError(message);
            return toast.error(message);
        }
        if (newPassword.length < 6 || newPassword.length > 128 || !/\d/.test(newPassword)) {
            const message = 'Пароль має містити від 6 до 128 символів і хоча б одну цифру';
            setPasswordError(message);
            return toast.error(message);
        }
        setIsSavingPassword(true);
        try {
            await axios.put('/api/users/password', { currentPassword, newPassword });
            toast.success('Пароль успішно змінено! Увійдіть знову з новим паролем.');
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            localStorage.removeItem('user');
            navigate('/');
        } catch (error) {
            const message = error.response?.data?.error || 'Помилка при зміні пароля';
            setPasswordError(message);
            toast.error(message);
        } finally {
            setIsSavingPassword(false);
        }
    };

    if (isLoading) return <div role="status" aria-label="Завантаження профілю" className="flex justify-center items-center h-[60vh]"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>;
    if (!user) {
        return (
            <div role="alert" className="max-w-lg mx-auto mt-16 p-6 rounded-3xl border border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-950/20 text-center">
                <p className="font-semibold text-red-700 dark:text-red-300 mb-4">{loadError || 'Не вдалося завантажити профіль.'}</p>
                <button type="button" onClick={() => window.location.reload()} className="ui-button-secondary">Спробувати ще раз</button>
            </div>
        );
    }

    return (
        <div className="w-full relative mt-2 pb-12">
            
            <div className="page-banner p-7 sm:p-10 mb-8 flex flex-col md:flex-row justify-between items-start md:items-end gap-8">
                <div className="relative z-10">
                    <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400 mb-6 hover:gap-3 transition-all">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
                        Назад до панелі
                    </Link>
                    <h1>Налаштування профілю</h1>
                    <p className="text-lg text-zinc-500 dark:text-zinc-400 font-medium">Керуйте своїми особистими даними та безпекою акаунту.</p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                
                <div className="lg:col-span-4">
                    <div className="page-surface p-8 text-center sticky top-24">
                        {user.avatar_url ? (
                            <img
                                src={getApiAssetUrl(user.avatar_url)}
                                alt="Аватар профілю"
                                className="w-32 h-32 mx-auto rounded-full object-cover shadow-lg shadow-blue-600/20 mb-6 border-4 border-white dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800"
                            />
                        ) : (
                            <div className="w-32 h-32 mx-auto rounded-full bg-blue-600 flex items-center justify-center text-white font-black text-4xl shadow-lg shadow-blue-600/20 mb-6 border-4 border-white dark:border-zinc-800" aria-hidden="true">
                                {(user.name || '?').charAt(0).toUpperCase()}
                            </div>
                        )}

                        <div className="mb-6 flex flex-col items-center gap-2">
                            <input
                                ref={avatarInputRef}
                                id="avatar-upload"
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="peer sr-only"
                                onChange={handleAvatarUpload}
                                disabled={isUploadingAvatar || isDeletingAvatar}
                            />
                            <label
                                htmlFor="avatar-upload"
                                className={`cursor-pointer px-4 py-2 text-xs font-bold rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 peer-focus-visible:ring-offset-2 dark:peer-focus-visible:ring-offset-zinc-900 ${(isUploadingAvatar || isDeletingAvatar) ? 'opacity-50 pointer-events-none' : ''}`}
                            >
                                {isUploadingAvatar ? 'Завантаження...' : user.avatar_url ? 'Змінити аватар' : 'Завантажити аватар'}
                            </label>
                            {user.avatar_url && (
                                <button
                                    type="button"
                                    onClick={handleAvatarDelete}
                                    disabled={isUploadingAvatar || isDeletingAvatar}
                                    className="px-4 py-1.5 text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors disabled:opacity-50"
                                >
                                    {isDeletingAvatar ? 'Видалення...' : 'Видалити аватар'}
                                </button>
                            )}
                            <p className="text-[11px] text-zinc-400 font-medium">JPG, PNG або WebP · до 2 МБ</p>
                        </div>

                        <h2 className="text-2xl font-bold text-zinc-900 dark:text-white mb-1 break-words">{user.name || 'Користувач'}</h2>
                        <p className="text-zinc-500 dark:text-zinc-400 font-medium mb-3 break-all">{user.email}</p>
                        <div className="mb-6 space-y-3">
                            {user.email_verified ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-green-50 dark:bg-green-500/10 border border-green-200 dark:border-green-500/20 text-xs font-bold text-green-700 dark:text-green-400">
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"></path></svg>
                                    Email підтверджено
                                </span>
                            ) : (
                                <>
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-xs font-bold text-amber-700 dark:text-amber-400">
                                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 9v2m0 4h.01"></path></svg>
                                        Email не підтверджено
                                    </span>
                                    <div>
                                        <button
                                            type="button"
                                            onClick={handleResendVerification}
                                            disabled={isResendingVerification}
                                            className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                                        >
                                            {isResendingVerification ? 'Надсилання...' : 'Надіслати лист підтвердження повторно'}
                                        </button>
                                    </div>
                                    {resendDevUrl && (
                                        <div className="text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl px-3 py-2">
                                            <p className="font-bold uppercase tracking-widest text-[10px] mb-1">Локальний режим</p>
                                            <a href={resendDevUrl} className="underline break-all font-semibold">{resendDevUrl}</a>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                        
                        <div className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
                            <span className="text-sm font-bold uppercase tracking-widest text-zinc-600 dark:text-zinc-300">
                                {user.role === 'teacher' ? 'Викладач' : user.role === 'admin' ? 'Адміністратор' : 'Студент'}
                            </span>
                        </div>
                    </div>
                </div>

                <div className="lg:col-span-8 space-y-8">
                    
                    <div className="page-surface overflow-hidden">
                        <div className="px-8 py-6 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-transparent">
                            <h3 className="text-xl font-bold text-zinc-900 dark:text-white">Особисті дані</h3>
                            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Оновіть своє ім'я та контактну адресу.</p>
                        </div>
                        <form onSubmit={handleProfileUpdate} className="p-8 space-y-6">
                            {profileError && (
                                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                                    {profileError}
                                </div>
                            )}
                            {verificationNotice && (
                                <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300">
                                    <p role="status">
                                        {verificationNotice.sent
                                            ? 'Email змінено. Ми надіслали лист для підтвердження нової адреси.'
                                            : 'Email змінено. Не вдалося надіслати лист підтвердження — скористайтеся кнопкою повторного надсилання ліворуч.'}
                                    </p>
                                    {verificationNotice.devUrl && (
                                        <div className="mt-2 pt-2 border-t border-blue-200/70 dark:border-blue-900/50">
                                            <p className="text-[10px] font-black uppercase tracking-widest mb-1">Локальний режим (SMTP не налаштовано)</p>
                                            <a href={verificationNotice.devUrl} className="text-xs font-bold underline break-all">
                                                {verificationNotice.devUrl}
                                            </a>
                                        </div>
                                    )}
                                </div>
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <label htmlFor="profile-name" className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Повне ім'я</label>
                                    <input
                                        id="profile-name"
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        required
                                        autoComplete="name"
                                        disabled={isSavingProfile}
                                        className="ui-input disabled:opacity-60"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="profile-email" className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Email адреса</label>
                                    <input
                                        id="profile-email"
                                        type="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required
                                        autoComplete="email"
                                        disabled={isSavingProfile}
                                        className="ui-input disabled:opacity-60"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end pt-4">
                                <button 
                                    type="submit" 
                                    disabled={isSavingProfile || (name === user.name && email === user.email)} 
                                    className="px-8 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors shadow-md shadow-blue-600/20 disabled:opacity-50 disabled:shadow-none text-sm"
                                >
                                    {isSavingProfile ? 'Збереження...' : 'Зберегти зміни'}
                                </button>
                            </div>
                        </form>
                    </div>

                    <div className="page-surface overflow-hidden">
                        <div className="px-8 py-6 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-transparent">
                            <h3 className="text-xl font-bold text-zinc-900 dark:text-white">Безпека</h3>
                            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Змініть свій пароль для доступу до системи.</p>
                        </div>
                        <form onSubmit={handlePasswordUpdate} className="p-8 space-y-6">
                            {passwordError && (
                                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                                    {passwordError}
                                </div>
                            )}
                            <div>
                                <label htmlFor="current-password" className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Поточний пароль</label>
                                <input
                                    id="current-password"
                                    type="password"
                                    value={currentPassword}
                                    onChange={(e) => setCurrentPassword(e.target.value)}
                                    required
                                    autoComplete="current-password"
                                    placeholder="Введіть старий пароль"
                                    disabled={isSavingPassword}
                                    className="ui-input max-w-md disabled:opacity-60"
                                />
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                                <div>
                                    <label htmlFor="new-password" className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Новий пароль</label>
                                    <input
                                        id="new-password"
                                        type="password"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        required
                                        minLength="6"
                                        maxLength="128"
                                        pattern="(?=.*\d).{6,}"
                                        title="Мінімум 6 символів і хоча б одна цифра"
                                        autoComplete="new-password"
                                        placeholder="Мінімум 6 символів і одна цифра"
                                        disabled={isSavingPassword}
                                        className="ui-input disabled:opacity-60"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="confirm-password" className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Підтвердіть новий пароль</label>
                                    <input
                                        id="confirm-password"
                                        type="password"
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        required
                                        autoComplete="new-password"
                                        placeholder="Повторіть новий пароль"
                                        disabled={isSavingPassword}
                                        className="ui-input disabled:opacity-60"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end pt-4">
                                <button 
                                    type="submit" 
                                    disabled={isSavingPassword || !currentPassword || !newPassword || !confirmPassword} 
                                    className="px-8 py-3 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-bold rounded-xl hover:opacity-80 transition-colors shadow-md disabled:opacity-50 disabled:shadow-none text-sm"
                                >
                                    {isSavingPassword ? 'Оновлення...' : 'Оновити пароль'}
                                </button>
                            </div>
                        </form>
                    </div>

                </div>
            </div>
        </div>
    );
}

export default Profile;