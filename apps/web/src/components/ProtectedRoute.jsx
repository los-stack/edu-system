import React from 'react';
import { Navigate } from 'react-router-dom';

const ProtectedRoute = ({ children, requiredRole }) => {
    let user = null;
    try {
        const userJson = localStorage.getItem('user');
        user = userJson ? JSON.parse(userJson) : null;
    } catch {
        user = null;
    }

    if (!user) {
        return <Navigate to="/" replace />;
    }

    if (requiredRole && user?.role !== requiredRole) {
        return <Navigate to="/dashboard" replace />;
    }

    return children;
};

export default ProtectedRoute;