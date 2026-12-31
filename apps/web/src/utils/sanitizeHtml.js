import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
    'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4',
    'blockquote', 'pre', 'code', 'span', 'a', 'img'
];

const ALLOWED_ATTR = ['href', 'title', 'target', 'rel', 'src', 'alt'];

function sanitizeHtml(value) {
    if (typeof value !== 'string' || !value) return '';
    return DOMPurify.sanitize(value, {
        ALLOWED_TAGS,
        ALLOWED_ATTR,
        ALLOW_DATA_ATTR: false,
        FORBID_ATTR: ['style']
    });
}

export default sanitizeHtml;
export { sanitizeHtml };
