'use strict';

const sanitizeHtmlLib = require('sanitize-html');

const RICH_TEXT_MAX_LENGTH = 50000;

const ALLOWED_TAGS = [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
    'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4',
    'blockquote', 'pre', 'code', 'span', 'a', 'img'
];

const SANITIZE_OPTIONS = {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
        a: ['href', 'title', 'target', 'rel'],
        img: ['src', 'alt', 'title']
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
        img: ['http', 'https']
    },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
        a: (tagName, attribs) => {
            const next = {};
            if (attribs.href) next.href = attribs.href;
            if (attribs.title) next.title = attribs.title;
            if (attribs.target === '_blank') {
                next.target = '_blank';
                next.rel = 'noopener noreferrer';
            }
            return { tagName: 'a', attribs: next };
        }
    }
};

function sanitizeRichText(value) {
    if (typeof value !== 'string' || !value) return '';
    return sanitizeHtmlLib(value, SANITIZE_OPTIONS).trim();
}

module.exports = {
    RICH_TEXT_MAX_LENGTH,
    sanitizeRichText
};
