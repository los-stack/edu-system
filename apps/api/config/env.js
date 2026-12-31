'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const DEFAULT_CORS_ORIGINS = [
    'http://localhost:5173'
];

const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;
const UNSAFE_JWT_SECRETS = new Set([
    'secretkey',
    'local-development-only-change-before-deployment',
    'your-jwt-secret',
    'your-secret-key',
    'changeme',
    'change-me'
]);

function parseOrigins(value) {
    if (typeof value !== 'string' || !value.trim()) return [];
    return value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}

function parseTrustProxy(value) {
    if (value === undefined || value === null || String(value).trim() === '') return 1;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === 'false' || normalized === '0') return false;
    if (normalized === 'true') return 1;
    const hops = Number(normalized);
    if (Number.isInteger(hops) && hops >= 0) return hops;
    return 1;
}

function readJwtSecret(source) {
    return typeof source.JWT_SECRET === 'string' ? source.JWT_SECRET.trim() : '';
}

function parsePositiveInt(value, fallback) {
    if (value === undefined || value === null || String(value).trim() === '') return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
    return parsed;
}

function validateEnv(source = {}) {
    const errors = [];
    const nodeEnv = source.NODE_ENV || 'development';
    const isProduction = nodeEnv === 'production';
    const isTest = nodeEnv === 'test';
    const jwtSecret = readJwtSecret(source);
    const databaseUrl = typeof source.DATABASE_URL === 'string' ? source.DATABASE_URL.trim() : '';

    if (!jwtSecret && !isTest) {
        errors.push('JWT_SECRET is not defined in the environment variables.');
    }

    if (!databaseUrl && !isTest) {
        errors.push('DATABASE_URL is not defined in the environment variables.');
    }

    if (isProduction) {
        if (parseOrigins(source.CORS_ORIGINS).length === 0) {
            errors.push('CORS_ORIGINS is required in production.');
        }
        if (jwtSecret && jwtSecret.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
            errors.push(`JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in production.`);
        }
        if (jwtSecret && UNSAFE_JWT_SECRETS.has(jwtSecret.toLowerCase())) {
            errors.push('JWT_SECRET uses an unsafe default value in production.');
        }
    }

    return errors;
}

function buildConfig(source = {}) {
    const nodeEnv = source.NODE_ENV || 'development';
    const isProduction = nodeEnv === 'production';
    const isTest = nodeEnv === 'test';
    const jwtSecret = readJwtSecret(source);
    const corsOrigins = parseOrigins(source.CORS_ORIGINS);

    return {
        errors: validateEnv(source),
        config: {
            nodeEnv,
            isProduction,
            isTest,
            port: Number(source.PORT) || 5000,
            jwtSecret: jwtSecret || (isTest ? 'test-jwt-secret' : ''),
            corsOrigins: corsOrigins.length > 0
                ? corsOrigins
                : (isProduction ? [] : DEFAULT_CORS_ORIGINS),
            databaseUrl: source.DATABASE_URL,
            databaseSsl: source.DATABASE_SSL,
            trustProxy: parseTrustProxy(source.TRUST_PROXY),
            rateLimit: {
                authWindowMs: 15 * 60 * 1000,
                authMax: parsePositiveInt(source.RATE_LIMIT_AUTH_MAX, isTest ? 10000 : (isProduction ? 30 : 200)),
                uploadWindowMs: 60 * 60 * 1000,
                uploadMax: parsePositiveInt(source.RATE_LIMIT_UPLOAD_MAX, isTest ? 10000 : (isProduction ? 60 : 300))
            }
        }
    };
}

function loadConfig(source = process.env) {
    const { errors, config } = buildConfig(source);
    if (errors.length > 0) {
        for (const message of errors) {
            console.error(`FATAL ERROR: ${message}`);
        }
        process.exit(1);
    }
    return config;
}

const config = loadConfig(process.env);

Object.defineProperties(config, {
    validateEnv: { value: validateEnv },
    buildConfig: { value: buildConfig }
});

module.exports = config;
