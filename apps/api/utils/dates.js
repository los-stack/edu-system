'use strict';

/**
 * Календарні дати застосунку (дедлайни) інтерпретуються в часовому поясі
 * України та діють до кінця відповідного дня.
 */
const APP_TIME_ZONE = 'Europe/Kyiv';

function getDateInTimeZone(date = new Date(), timeZone = APP_TIME_ZONE) {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    const parts = {};
    for (const part of formatter.formatToParts(date)) {
        if (part.type !== 'literal') {
            parts[part.type] = part.value;
        }
    }
    return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDaysToDateString(dateString, days) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    return date.toISOString().slice(0, 10);
}

module.exports = {
    APP_TIME_ZONE,
    getDateInTimeZone,
    addDaysToDateString
};
