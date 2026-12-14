const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatLocalDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function isValidISODate(dateStr) {
  if (typeof dateStr !== 'string' || !ISO_DATE_RE.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

export function getLocalTodayISO(referenceDate = new Date()) {
  return formatLocalDate(referenceDate);
}

export function getCurrentYearMonth(referenceDate = new Date()) {
  return `${referenceDate.getFullYear()}-${pad2(referenceDate.getMonth() + 1)}`;
}

export function getMonthBounds(year, monthIndex) {
  const start = new Date(year, monthIndex, 1);
  const end = new Date(year, monthIndex + 1, 0);
  return {
    startDate: formatLocalDate(start),
    endDate: formatLocalDate(end),
  };
}

export function resolveDateRange(preset = 'this_month', customStart = null, customEnd = null, referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const dayOfMonth = referenceDate.getDate();

  switch (preset) {
    case 'today': {
      const today = formatLocalDate(referenceDate);
      return { preset: 'today', startDate: today, endDate: today };
    }
    case 'this_week': {
      // Monday as start of week (ISO standard)
      const dayOfWeek = referenceDate.getDay();
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(year, month, dayOfMonth + diffToMonday);
      const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      return {
        preset: 'this_week',
        startDate: formatLocalDate(monday),
        endDate: formatLocalDate(sunday),
      };
    }
    case 'this_month': {
      return { preset: 'this_month', ...getMonthBounds(year, month) };
    }
    case 'previous_month': {
      const prevDate = new Date(year, month - 1, 1);
      return {
        preset: 'previous_month',
        ...getMonthBounds(prevDate.getFullYear(), prevDate.getMonth()),
      };
    }
    case 'custom': {
      if (!isValidISODate(customStart) || !isValidISODate(customEnd)) {
        const err = new Error('Custom date range requires valid startDate and endDate (YYYY-MM-DD).');
        err.statusCode = 400;
        err.code = 'INVALID_DATE_RANGE';
        throw err;
      }
      if (customStart > customEnd) {
        const err = new Error('startDate cannot be later than endDate.');
        err.statusCode = 400;
        err.code = 'INVALID_DATE_RANGE';
        throw err;
      }
      return { preset: 'custom', startDate: customStart, endDate: customEnd };
    }
    case 'all': {
      return { preset: 'all', startDate: null, endDate: null };
    }
    default: {
      const err = new Error(`Unsupported date filter preset "${preset}".`);
      err.statusCode = 400;
      err.code = 'INVALID_DATE_PRESET';
      throw err;
    }
  }
}

export function getRecentMonthsList(count = 6, referenceDate = new Date()) {
  const months = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    months.push({ month: key, label });
  }
  return months;
}
