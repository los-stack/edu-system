const APP_TIME_ZONE = 'Europe/Kyiv';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseDateOnly(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function getDateInTimeZone(date, timeZone = APP_TIME_ZONE) {
  const parts = {};
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day)
  };
}

function getTimeZoneOffsetMs(date, timeZone = APP_TIME_ZONE) {
  // Точність до секунди достатня: зсуви часових поясів завжди кратні хвилинам,
  // а частини форматера не містять мілісекунд.
  const timestamp = Math.floor(date.getTime() / 1000) * 1000;
  const parts = {};
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  for (const part of formatter.formatToParts(new Date(timestamp))) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }

  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );

  return asUtc - timestamp;
}

function zonedEndOfDayTimestamp({ year, month, day }, timeZone = APP_TIME_ZONE) {
  const utcGuess = Date.UTC(year, month - 1, day, 23, 59, 59, 999);
  let timestamp = utcGuess - getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  timestamp = utcGuess - getTimeZoneOffsetMs(new Date(timestamp), timeZone);
  return timestamp;
}

export function formatDateOnly(value) {
  const parts = parseDateOnly(value);
  if (!parts) return '';

  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).toLocaleDateString('uk-UA', {
    timeZone: 'UTC'
  });
}

export function getDeadlineInfo(dueDate, now = new Date(), timeZone = APP_TIME_ZONE) {
  const parts = parseDateOnly(dueDate);
  if (!parts) {
    return { hasDeadline: false, isOverdue: false, daysLeft: null };
  }

  const deadlineMs = zonedEndOfDayTimestamp(parts, timeZone);
  const todayParts = getDateInTimeZone(now, timeZone);
  const todayMs = Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day);
  const deadlineDayMs = Date.UTC(parts.year, parts.month - 1, parts.day);
  const calendarDaysLeft = Math.round((deadlineDayMs - todayMs) / MS_PER_DAY);

  return {
    hasDeadline: true,
    deadlineMs,
    isOverdue: now.getTime() > deadlineMs,
    daysLeft: Math.max(0, calendarDaysLeft)
  };
}
