import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter, Routes, Route, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';
import axios from 'axios';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Register from './pages/Register';
import CoursePage from './pages/CoursePage';
import MyGrades from './pages/MyGrades';
import AdminDashboard from './pages/AdminDashboard';
import TakeQuiz from './pages/TakeQuiz';
import Profile from './pages/Profile';
import PublicCatalog from './pages/PublicCatalog';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import VerifyEmail from './pages/VerifyEmail';
import Certificates from './pages/Certificates';
import VerifyCertificate from './pages/VerifyCertificate';
import NotFound from './pages/NotFound';

import ProtectedRoute from './components/ProtectedRoute'; 
import ThemeToggle from './components/ThemeToggle';
import NotificationBell from './components/NotificationBell';
import { getApiAssetUrl } from './apiConfig';

const AUTH_PAGE_PATHS = ['/', '/register', '/forgot-password', '/reset-password', '/verify-email'];

function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const isAuthPage = AUTH_PAGE_PATHS.includes(location.pathname);
  
  const [user, setUser] = useState(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const profileRef = useRef(null);
  const profileButtonRef = useRef(null);

  useEffect(() => {
    const updateNavbarUser = () => {
      try {
        const userStr = localStorage.getItem('user');
        setUser(userStr ? JSON.parse(userStr) : null);
      } catch {
        setUser(null);
      }
    };

    updateNavbarUser();
    window.addEventListener('user-updated', updateNavbarUser);
    return () => window.removeEventListener('user-updated', updateNavbarUser);
  }, [location.pathname]);

  useEffect(() => {
    if (!user || user.email) return undefined;
    let isActive = true;
    axios.get('/api/users/profile')
      .then((res) => {
        if (!isActive || !res.data) return;
        try {
          const stored = JSON.parse(localStorage.getItem('user')) || {};
          const merged = { ...stored, ...res.data };
          localStorage.setItem('user', JSON.stringify(merged));
          setUser(merged);
          window.dispatchEvent(new Event('user-updated'));
        } catch {
          // ignore malformed storage
        }
      })
      .catch(() => {});
    return () => { isActive = false; };
  }, [user]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isProfileOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isProfileOpen]);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
        await axios.post('/api/auth/logout');
        localStorage.removeItem('user');
        window.dispatchEvent(new Event('user-updated'));
        setIsProfileOpen(false);
        navigate('/');
    } catch (error) {
        console.error(error);
        toast.error(error.response?.data?.error || 'Не вдалося вийти. Спробуйте ще раз.');
    } finally {
        setIsLoggingOut(false);
    }
  };

  const avatarPath = user?.avatar_url ? getApiAssetUrl(user.avatar_url) : null;
  const displayName = user?.name || user?.email || 'Профіль';
  const firstName = displayName.split(' ')[0];
  const navLinkClass = ({ isActive }) => `app-nav-link${isActive ? ' is-active' : ''}`;
  const brandTarget = isAuthPage ? '/' : (user ? '/dashboard' : '/catalog');

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Link to={brandTarget} className="app-brand">
            <span className="app-brand-mark" aria-hidden="true">e</span>
            <span className="app-brand-name">EPlatform<span className="app-brand-period">.</span></span>
        </Link>

        {!isAuthPage && (
          <nav className="app-nav" aria-label="Головна навігація">
            {user ? (
              <>
                <NavLink to="/dashboard" className={navLinkClass}>Навчання</NavLink>
                {user.role === 'student' && <NavLink to="/my-grades" className={navLinkClass}>Мої оцінки</NavLink>}
                {user.role === 'student' && <NavLink to="/certificates" className={navLinkClass}>Сертифікати</NavLink>}
                {user.role === 'admin' && <NavLink to="/admin" className={navLinkClass}>Адміністрування</NavLink>}
                <NavLink to="/catalog" className={navLinkClass}>Каталог курсів</NavLink>
              </>
            ) : (
              <>
                <NavLink to="/catalog" className={navLinkClass}>Каталог курсів</NavLink>
                <NavLink to="/verify-certificate" className={navLinkClass}>Перевірка сертифіката</NavLink>
              </>
            )}
          </nav>
        )}

        <div className="app-header-actions">
            <ThemeToggle />

            {!isAuthPage && !user && (
              <>
                <Link to="/" className="ui-button-secondary">Увійти</Link>
                <Link to="/register" className="ui-button-primary">Реєстрація</Link>
              </>
            )}

            {!isAuthPage && user && (
              <>
                <NotificationBell />

                <div className="relative" ref={profileRef}>
                    <button
                        ref={profileButtonRef}
                        type="button"
                        onClick={() => setIsProfileOpen(prev => !prev)}
                        className="app-profile-trigger"
                        aria-expanded={isProfileOpen}
                        aria-haspopup="menu"
                        aria-controls="profile-menu"
                        aria-label="Меню профілю"
                    >
                        {avatarPath ? (
                            <img src={avatarPath} alt="" className="app-avatar object-cover" />
                        ) : (
                            <div className="app-avatar" aria-hidden="true">
                                {displayName.charAt(0).toUpperCase()}
                            </div>
                        )}
                        <span className="app-profile-name">
                            {firstName}
                        </span>
                        <svg className={`w-4 h-4 text-zinc-400 transition-transform ${isProfileOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m6 9 6 6 6-6"></path></svg>
                    </button>

                    {isProfileOpen && (
                        <div id="profile-menu" role="menu" aria-label="Меню профілю" className="page-surface absolute right-0 mt-2 w-56 max-w-[calc(100vw_-_2rem)] z-50 overflow-hidden origin-top-right">
                            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50">
                                <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">{user.name || 'Користувач'}</p>
                                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{user.email || '—'}</p>
                            </div>
                            <div className="p-1.5">
                                <Link to="/profile" role="menuitem" onClick={() => setIsProfileOpen(false)} className="flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-zinc-700 dark:text-zinc-300 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors">
                                    <svg className="w-4 h-4 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>
                                    Налаштування
                                </Link>
                            </div>
                            <div className="p-1.5 border-t border-zinc-100 dark:border-zinc-800">
                                <button type="button" role="menuitem" onClick={handleLogout} disabled={isLoggingOut} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-bold text-red-600 dark:text-red-400 rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-60 disabled:cursor-not-allowed">
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"></path></svg>
                                    {isLoggingOut ? 'Вихід...' : 'Вийти'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
              </>
            )}
        </div>
      </div>
    </header>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Toaster position="top-right" toastOptions={{ 
          className: 'dark:bg-zinc-900 dark:text-zinc-100 dark:border dark:border-zinc-800 shadow-xl rounded-2xl font-medium', 
          duration: 3000 
      }} />
      
      <div className="min-h-screen flex flex-col font-sans text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
        <a href="#main-content" className="skip-link">Перейти до основного вмісту</a>

        <Navbar />

        <main id="main-content" tabIndex={-1} className="app-main grow">
          <Routes>
            <Route path="/" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/catalog" element={<PublicCatalog />} />
            <Route path="/catalog/:id" element={<PublicCatalog />} />
            <Route path="/verify-certificate" element={<VerifyCertificate />} />
            <Route path="/verify-certificate/:code" element={<VerifyCertificate />} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/course/:id" element={<ProtectedRoute><CoursePage /></ProtectedRoute>} />
            <Route path="/my-grades" element={<ProtectedRoute><MyGrades /></ProtectedRoute>} />
            <Route path="/certificates" element={<ProtectedRoute><Certificates /></ProtectedRoute>} />
            <Route path="/quiz/:quizId" element={<ProtectedRoute><TakeQuiz /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute requiredRole="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
        
      </div>
    </BrowserRouter>
  );
}

export default App;
