const env = require('./env');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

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
const AVATAR_MAX_SIZE_BYTES = 2 * 1024 * 1024;
const ASSIGNMENT_MAX_SIZE_BYTES = 10 * 1024 * 1024;
const AVATAR_ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const AVATAR_ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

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
            const ext = path.extname(file.originalname).slice(1).toLowerCase();
            const rawExtensions = ['zip', 'rar', '7z', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt', 'rtf'];
            const isRaw = rawExtensions.includes(ext);

            return {
                folder: 'eplatform_files',
                resource_type: isRaw ? 'raw' : 'auto',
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
            callback(null, Date.now() + '-' + randomUUID() + path.extname(file.originalname).toLowerCase());
        }
    });

    avatarStorage = multer.diskStorage({
        destination: uploadsDirectory,
        filename: (req, file, callback) => {
            const extension = path.extname(file.originalname).toLowerCase();
            callback(null, 'avatar-' + (req.user ? req.user.id : 'user') + '-' + Date.now() + '-' + randomUUID() + extension);
        }
    });
} else {
    const reason = hasPartialCloudinaryCredentials
        ? 'Cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
        : 'Configure Cloudinary credentials or set LOCAL_UPLOADS=true for local development.';
    throw new Error(reason);
}

const upload = multer({
    storage,
    limits: { fileSize: ASSIGNMENT_MAX_SIZE_BYTES }
});

function avatarFileFilter(req, file, callback) {
    const extension = path.extname(file.originalname || '').toLowerCase();
    const mimeType = typeof file.mimetype === 'string' ? file.mimetype.toLowerCase() : '';

    if (!AVATAR_ALLOWED_MIME_TYPES.includes(mimeType) || !AVATAR_ALLOWED_EXTENSIONS.includes(extension)) {
        const error = new Error('Неприпустимий тип файлу. Дозволено лише JPG, PNG або WebP.');
        error.code = 'INVALID_AVATAR_TYPE';
        return callback(error);
    }

    return callback(null, true);
}

const avatarUpload = multer({
    storage: avatarStorage,
    limits: { fileSize: AVATAR_MAX_SIZE_BYTES, files: 1 },
    fileFilter: avatarFileFilter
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

const uploadCloud = {
    single: (fieldName) => wrapSingle(upload, fieldName)
};

const uploadAvatar = {
    single: (fieldName = 'avatar') => wrapSingle(avatarUpload, fieldName)
};

function uploadAssignmentFile(req, res, next) {
    uploadCloud.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: 'Файл занадто великий. Максимальний розмір: 10 МБ.' });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({ error: 'Непередбачене поле файлу. Використовуйте поле "file".' });
        }
        console.error('Помилка завантаження файлу:', err.message);
        return res.status(400).json({ error: 'Помилка при завантаженні файлу.' });
    });
}

function uploadAvatarFile(req, res, next) {
    uploadAvatar.single('avatar')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: 'Зображення занадто велике. Максимальний розмір: 2 МБ.' });
        }
        if (err.code === 'INVALID_AVATAR_TYPE') {
            return res.status(400).json({ error: err.message });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({ error: 'Некоректне поле файлу. Використовуйте поле "avatar".' });
        }
        console.error('Помилка завантаження аватара:', err.message);
        return res.status(400).json({ error: 'Помилка при завантаженні аватара.' });
    });
}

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
            const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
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
    uploadCloud,
    uploadAvatar,
    uploadAssignmentFile,
    uploadAvatarFile,
    deleteStoredFile,
    AVATAR_MAX_SIZE_BYTES,
    ASSIGNMENT_MAX_SIZE_BYTES
};
