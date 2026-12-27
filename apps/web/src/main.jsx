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

function isPublicPath(pathname) {
  return PUBLIC_PATHS.some((publicPath) => (
    pathname === publicPath
    || (publicPath !== '/' && pathname.startsWith(`${publicPath}/`))
  ));
}

axios.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('user');
      if (!isPublicPath(window.location.pathname)) {
        window.location.href = '/';
      }
    }
    return Promise.reject(error);
  }
);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>   
      <App />
    </ThemeProvider>
  </React.StrictMode>,
)