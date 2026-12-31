'use strict';

const env = require('./env');
const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

// Мінімальний multer storage engine для Cloudinary SDK v2 без залежності
// multer-storage-cloudinary (вона сумісна лише з cloudinary 1.x).
class CloudinaryStorage {
    constructor({ cloudinary: cloudinaryClient, params }) {
        this.cloudinary = cloudinaryClient;
        this.params = params;
    }

    async _handleFile(req, file, callback) {
        try {
            const uploadOptions = typeof this.params === 'function'
                ? await this.params(req, file)
                : this.params;
            const response = await new Promise((resolve, reject) => {
                const stream = this.cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
                    if (error) return reject(error);
                    return resolve(result);
                });
                file.stream.pipe(stream);
            });
            callback(null, {
                path: response.secure_url,
                size: response.bytes,
                filename: response.public_id
            });
        } catch (error) {
            callback(error);
        }
    }

    _removeFile(req, file, callback) {
        const options = { invalidate: true };
        if (file && file.resource_type) options.resource_type = file.resource_type;
        this.cloudinary.uploader.destroy(file.filename, options, callback);
    }
}

const cloudinaryCredentials = [
    process.env.CLOUDINARY_CLOUD_NAME,
    process.env.CLOUDINARY_API_KEY,
    process.env.CLOUDINARY_API_SECRET
];
const hasCloudinaryCredentials = cloudinaryCredentials.every(Boolean);
const hasPartialCloudinaryCredentials = cloudinaryCredentials.some(Boolean);
const useLocalUploads = process.env.LOCAL_UPLOADS === 'true';
const usingLocalUploads = !hasCloudinaryCredentials
    && useLocalUploads
    && !env.isProduction;

const uploadsDirectory = path.join(__dirname, '..', 'uploads');

const MB = 1024 * 1024;
const AVATAR_MAX_SIZE_BYTES = 2 * MB;
const MATERIAL_MAX_SIZE_BYTES = 10 * MB;
const SUBMISSION_MAX_SIZE_BYTES = 5 * MB;

const AVATAR_ALLOWED_MIME_BY_EXT = {
    '.jpg': ['image/jpeg'],
    '.jpeg': ['image/jpeg'],
    '.png': ['image/png'],
    '.webp': ['image/webp']
};
const IMAGE_EXTENSIONS = new Set(Object.keys(AVATAR_ALLOWED_MIME_BY_EXT));

const MATERIAL_ALLOWED_MIME_BY_EXT = {
    ...AVATAR_ALLOWED_MIME_BY_EXT,
    '.pdf': ['application/pdf'],
    '.txt': ['text/plain'],
    '.csv': ['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain'],
    '.doc': ['application/msword'],
    '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    '.xls': ['application/vnd.ms-excel'],
    '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    '.ppt': ['application/vnd.ms-powerpoint'],
    '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    '.odt': ['application/vnd.oasis.opendocument.text'],
    '.rtf': ['application/rtf', 'text/rtf'],
    '.zip': ['application/zip', 'application/x-zip-compressed'],
    '.rar': ['application/vnd.rar', 'application/x-rar-compressed', 'application/x-rar'],
    '.7z': ['application/x-7z-compressed']
};

const DANGEROUS_EXTENSIONS = new Set([
    '.html', '.htm', '.xhtml', '.svg', '.xml',
    '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.css', '.wasm',
    '.php', '.phtml', '.jsp', '.asp', '.aspx', '.cgi', '.pl', '.py', '.rb',
    '.sh', '.bash', '.bat', '.cmd', '.com', '.exe', '.dll', '.msi', '.scr',
    '.ps1', '.vbs', '.jar', '.swf'
]);
const KNOWN_EXTENSIONS = new Set([
    ...DANGEROUS_EXTENSIONS,
    ...Object.keys(MATERIAL_ALLOWED_MIME_BY_EXT)
]);

const MATERIAL_TYPE_MESSAGE = 'Неприпустимий тип файлу. Дозволені формати: PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, CSV, ODT, RTF, ZIP, RAR, 7Z, JPG, PNG, WebP.';
const AVATAR_TYPE_MESSAGE = 'Неприпустимий тип файлу. Дозволено лише JPG, PNG або WebP.';
const DOUBLE_EXTENSION_MESSAGE = 'Файли з подвійним розширенням заборонені.';

function validateUploadFile(file, allowedMimeByExt, typeMessage) {
    const originalName = file && typeof file.originalname === 'string' ? file.originalname : '';
    const normalizedPath = originalName.replace(/\\/g, '/');
    const baseName = normalizedPath.split('/').pop() || '';

    if (!baseName || baseName.length > 200 || /[\u0000-\u001f\u007f]/.test(baseName)) {
        return { error: 'Некоректна назва файлу.' };
    }

    const lowerName = baseName.toLowerCase();
    const parts = lowerName.split('.');
    if (parts.length < 2 || !parts[0]) {
        return { error: typeMessage };
    }

    const extension = `.${parts[parts.length - 1]}`;
    const middleParts = parts.slice(1, -1);
    if (middleParts.some((part) => KNOWN_EXTENSIONS.has(`.${part}`))) {
        return { error: DOUBLE_EXTENSION_MESSAGE };
    }

    if (!Object.prototype.hasOwnProperty.call(allowedMimeByExt, extension)) {
        return { error: typeMessage };
    }

    const mimeType = typeof file.mimetype === 'string'
        ? file.mimetype.toLowerCase().split(';')[0].trim()
        : '';
    if (!allowedMimeByExt[extension].includes(mimeType)) {
        return { error: typeMessage };
    }

    return { extension };
}

function createFileFilter(allowedMimeByExt, typeMessage) {
    return (req, file, callback) => {
        const validation = validateUploadFile(file, allowedMimeByExt, typeMessage);
        if (validation.error) {
            const error = new Error(validation.error);
            error.code = validation.error === DOUBLE_EXTENSION_MESSAGE
                ? 'DOUBLE_EXTENSION'
                : 'INVALID_FILE_TYPE';
            return callback(error);
        }
        return callback(null, true);
    };
}

let storage;
let avatarStorage;

if (hasCloudinaryCredentials) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });

    storage = new CloudinaryStorage({
        cloudinary,
        params: async (req, file) => {
            const extension = path.extname(file.originalname || '').toLowerCase();
            const isImage = IMAGE_EXTENSIONS.has(extension);
            return {
                folder: 'eplatform_files',
                resource_type: isImage ? 'image' : 'raw',
                public_id: `${Date.now()}_${randomUUID()}`
            };
        }
    });

    avatarStorage = new CloudinaryStorage({
        cloudinary,
        params: async (req) => ({
            folder: 'eplatform_avatars',
            resource_type: 'image',
            public_id: 'avatar_' + (req.user ? req.user.id : 'user') + '_' + Date.now() + '_' + randomUUID()
        })
    });
} else if (usingLocalUploads) {
    fs.mkdirSync(uploadsDirectory, { recursive: true });

    storage = multer.diskStorage({
        destination: uploadsDirectory,
        filename: (req, file, callback) => {
            const extension = path.extname(file.originalname || '').toLowerCase();
            callback(null, Date.now() + '-' + randomUUID() + extension);
        }
    });

    avatarStorage = multer.diskStorage({
        destination: uploadsDirectory,
        filename: (req, file, callback) => {
            const extension = path.extname(file.originalname || '').toLowerCase();
            callback(null, 'avatar-' + (req.user ? req.user.id : 'user') + '-' + Date.now() + '-' + randomUUID() + extension);
        }
    });
} else {
    const reason = hasPartialCloudinaryCredentials
        ? 'Cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
        : 'Configure Cloudinary credentials or set LOCAL_UPLOADS=true for local development.';
    throw new Error(reason);
}

const materialUpload = multer({
    storage,
    limits: { fileSize: MATERIAL_MAX_SIZE_BYTES, files: 1 },
    fileFilter: createFileFilter(MATERIAL_ALLOWED_MIME_BY_EXT, MATERIAL_TYPE_MESSAGE)
});

const submissionUpload = multer({
    storage,
    limits: { fileSize: SUBMISSION_MAX_SIZE_BYTES, files: 1 },
    fileFilter: createFileFilter(MATERIAL_ALLOWED_MIME_BY_EXT, MATERIAL_TYPE_MESSAGE)
});

const avatarUpload = multer({
    storage: avatarStorage,
    limits: { fileSize: AVATAR_MAX_SIZE_BYTES, files: 1 },
    fileFilter: createFileFilter(AVATAR_ALLOWED_MIME_BY_EXT, AVATAR_TYPE_MESSAGE)
});

function wrapSingle(multerInstance, fieldName) {
    return (req, res, next) => {
        multerInstance.single(fieldName)(req, res, (error) => {
            if (!error && usingLocalUploads && req.file) {
                req.file.path = '/uploads/' + req.file.filename;
            }
            next(error);
        });
    };
}

function createUploadMiddleware({ multerInstance, fieldName, maxSizeMessage, fieldMessage, logLabel }) {
    const uploadSingle = wrapSingle(multerInstance, fieldName);
    return (req, res, next) => {
        uploadSingle(req, res, (err) => {
            if (!err) return next();
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({ error: maxSizeMessage });
            }
            if (err.code === 'INVALID_FILE_TYPE' || err.code === 'DOUBLE_EXTENSION') {
                return res.status(400).json({ error: err.message });
            }
            if (err.code === 'LIMIT_UNEXPECTED_FILE') {
                return res.status(400).json({ error: fieldMessage });
            }
            console.error(`Помилка завантаження (${logLabel}):`, err.message);
            return res.status(400).json({ error: 'Помилка при завантаженні файлу.' });
        });
    };
}

const uploadMaterialFile = createUploadMiddleware({
    multerInstance: materialUpload,
    fieldName: 'file',
    maxSizeMessage: 'Файл занадто великий. Максимальний розмір: 10 МБ.',
    fieldMessage: 'Непередбачене поле файлу. Використовуйте поле "file".',
    logLabel: 'матеріал'
});

const uploadSubmissionFile = createUploadMiddleware({
    multerInstance: submissionUpload,
    fieldName: 'file',
    maxSizeMessage: 'Файл занадто великий. Максимальний розмір роботи: 5 МБ.',
    fieldMessage: 'Непередбачене поле файлу. Використовуйте поле "file".',
    logLabel: 'робота'
});

const uploadAvatarFile = createUploadMiddleware({
    multerInstance: avatarUpload,
    fieldName: 'avatar',
    maxSizeMessage: 'Зображення занадто велике. Максимальний розмір: 2 МБ.',
    fieldMessage: 'Некоректне поле файлу. Використовуйте поле "avatar".',
    logLabel: 'аватар'
});

function extractCloudinaryPublicId(fileUrl) {
    try {
        const parsed = new URL(fileUrl);
        const marker = '/upload/';
        const markerIndex = parsed.pathname.indexOf(marker);
        if (markerIndex === -1) return null;

        const segments = parsed.pathname
            .slice(markerIndex + marker.length)
            .split('/')
            .filter(Boolean);

        if (segments.length > 0 && /^v\d+$/.test(segments[0])) {
            segments.shift();
        }
        if (segments.length === 0) return null;

        const lastIndex = segments.length - 1;
        segments[lastIndex] = segments[lastIndex].replace(/\.[A-Za-z0-9]+$/, '');
        if (!segments[lastIndex]) return null;

        return segments.join('/');
    } catch {
        return null;
    }
}

function detectCloudinaryResourceType(fileUrl) {
    try {
        const parsed = new URL(fileUrl);
        return parsed.pathname.includes('/raw/upload/') ? 'raw' : 'image';
    } catch {
        return 'image';
    }
}

async function deleteStoredFile(fileUrl) {
    if (typeof fileUrl !== 'string' || !fileUrl) return false;

    try {
        if (fileUrl.startsWith('/uploads/')) {
            const filename = path.basename(fileUrl);
            const filePath = path.join(uploadsDirectory, filename);
            if (fs.existsSync(filePath)) {
                await fs.promises.unlink(filePath);
                return true;
            }
            return false;
        }

        if (/^https?:\/\//i.test(fileUrl) && hasCloudinaryCredentials) {
            const publicId = extractCloudinaryPublicId(fileUrl);
            if (!publicId) return false;
            const resourceType = detectCloudinaryResourceType(fileUrl);
            const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
            return result && result.result === 'ok';
        }

        return false;
    } catch (error) {
        console.error('Не вдалося видалити файл:', error.message);
        return false;
    }
}

module.exports = {
    cloudinary,
    uploadCloud: {
        single: (fieldName) => wrapSingle(materialUpload, fieldName)
    },
    uploadMaterialFile,
    uploadSubmissionFile,
    uploadAssignmentFile: uploadMaterialFile,
    uploadAvatarFile,
    deleteStoredFile,
    validateUploadFile,
    AVATAR_MAX_SIZE_BYTES,
    MATERIAL_MAX_SIZE_BYTES,
    SUBMISSION_MAX_SIZE_BYTES,
    ASSIGNMENT_MAX_SIZE_BYTES: MATERIAL_MAX_SIZE_BYTES,
    MATERIAL_ALLOWED_MIME_BY_EXT,
    AVATAR_ALLOWED_MIME_BY_EXT
};
