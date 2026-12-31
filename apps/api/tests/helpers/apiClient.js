'use strict';

const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

class Session {
    constructor() {
        this.cookies = new Map();
    }

    cookieHeader() {
        return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    }

    absorb(response) {
        const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
        for (const cookie of setCookies) {
            const [pair] = cookie.split(';');
            const separator = pair.indexOf('=');
            if (separator === -1) continue;
            const name = pair.slice(0, separator).trim();
            const value = pair.slice(separator + 1).trim();
            if (!value) {
                this.cookies.delete(name);
            } else {
                this.cookies.set(name, value);
            }
        }
    }
}

function createApiClient(baseUrl, isReady) {
    const ensureReady = () => {
        if (!isReady()) throw new Error('API server is not ready');
    };

    async function fetchCsrfToken(session) {
        ensureReady();
        const headers = {};
        if (session && session.cookieHeader()) {
            headers.Cookie = session.cookieHeader();
        }
        const response = await fetch(`${baseUrl()}/api/auth/csrf`, {
            headers,
            signal: AbortSignal.timeout(20000)
        });
        if (session) session.absorb(response);
        return session ? session.cookies.get('csrf_token') : null;
    }

    async function api(pathname, options = {}) {
        ensureReady();
        const { method = 'GET', session, json, form, headers: extraHeaders = {} } = options;
        const headers = { ...extraHeaders };
        const jar = session || new Session();
        const unsafe = !SAFE_METHODS.has(String(method).toUpperCase());
        if (unsafe) {
            let token = jar.cookies.get('csrf_token');
            if (!token) token = await fetchCsrfToken(jar);
            headers['X-CSRF-Token'] = token;
        }
        if (jar.cookieHeader()) {
            headers.Cookie = jar.cookieHeader();
        }

        let body;
        if (form) {
            body = form;
        } else if (json !== undefined) {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(json);
        }

        const response = await fetch(`${baseUrl()}${pathname}`, {
            method,
            headers,
            body,
            signal: AbortSignal.timeout(20000)
        });
        jar.absorb(response);

        const text = await response.text();
        let data = null;
        if (text) {
            try {
                data = JSON.parse(text);
            } catch {
                data = text;
            }
        }
        return { status: response.status, data, headers: response.headers };
    }

    return { Session, fetchCsrfToken, api };
}

function makeTestStamp() {
    return `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

module.exports = {
    Session,
    createApiClient,
    makeTestStamp
};
