import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import axios from 'axios'
import { ThemeProvider } from './contexts/ThemeContext' 
import { API_BASE_URL } from './apiConfig'

axios.defaults.baseURL = API_BASE_URL;
axios.defaults.withCredentials = true;

const PUBLIC_PATHS = [
  '/',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/catalog',
  '/verify-certificate'
];

const SAFE_METHODS = new Set(['get', 'head', 'options']);
let csrfToken = null;

function isPublicPath(pathname) {
  return PUBLIC_PATHS.some((publicPath) => (
    pathname === publicPath
    || (publicPath !== '/' && pathname.startsWith(`${publicPath}/`))
  ));
}

async function ensureCsrfToken(force = false) {
  if (csrfToken && !force) return csrfToken;
  const response = await axios.get('/api/auth/csrf');
  csrfToken = response.data?.csrfToken || null;
  return csrfToken;
}

function setCsrfHeader(config, token) {
  if (!config.headers) config.headers = {};
  if (typeof config.headers.set === 'function') {
    config.headers.set('X-CSRF-Token', token);
  } else {
    config.headers['X-CSRF-Token'] = token;
  }
}

axios.interceptors.request.use(async (config) => {
  const method = String(config.method || 'get').toLowerCase();
  if (!SAFE_METHODS.has(method)) {
    const token = await ensureCsrfToken();
    if (token) setCsrfHeader(config, token);
  }
  return config;
});

axios.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    const config = error.config;
    if (
      error.response
      && error.response.status === 403
      && error.response.data?.code === 'CSRF_INVALID'
      && config
      && !config._csrfRetry
    ) {
      config._csrfRetry = true;
      try {
        const token = await ensureCsrfToken(true);
        if (token) setCsrfHeader(config, token);
        return axios(config);
      } catch {
        // Повертаємо початкову помилку нижче.
      }
    }
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('user');
      if (!isPublicPath(window.location.pathname)) {
        window.location.href = '/';
      }
    }
    return Promise.reject(error);
  }
);

ensureCsrfToken().catch(() => {
  // Токен буде отримано перед першим небезпечним запитом.
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>   
      <App />
    </ThemeProvider>
  </React.StrictMode>,
)
