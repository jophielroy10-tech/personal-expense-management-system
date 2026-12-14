export function formatINR(paise) {
  const numeric = Number(paise);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

export function formatCompactINR(paise) {
  const numeric = Number(paise);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(safe / 100);
}

export function formatRupeesCompact(rupees) {
  const numeric = Number(rupees);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(safe);
}

export function rupeesToPaise(input) {
  if (input === null || input === undefined) {
    return null;
  }
  const str = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    return null;
  }
  const [wholePart, fracPart = ''] = str.split('.');
  const paise = Number(`${wholePart}${fracPart.padEnd(2, '0')}`);
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    return null;
  }
  return paise;
}

export function budgetRupeesToPaise(input) {
  if (input === null || input === undefined || String(input).trim() === '') {
    return null;
  }
  const str = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    return null;
  }
  const [wholePart, fracPart = ''] = str.split('.');
  const paise = Number(`${wholePart}${fracPart.padEnd(2, '0')}`);
  if (!Number.isSafeInteger(paise) || paise < 0) {
    return null;
  }
  return paise;
}

export function paiseToInputValue(paise) {
  const numeric = Number(paise);
  if (!Number.isFinite(numeric)) {
    return '';
  }
  const rupees = numeric / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

export const formatCurrency = formatINR;
export const formatCompactCurrency = formatCompactINR;
