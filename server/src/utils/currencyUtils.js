export function assertValidPaise(value, { allowZero = false } = {}) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new TypeError('Monetary value must be a safe integer in paise.');
  }
  if (allowZero ? value < 0 : value <= 0) {
    throw new RangeError(
      allowZero ? 'Monetary value cannot be negative.' : 'Monetary value must be greater than zero.'
    );
  }
  return value;
}

export function rupeesToPaise(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) {
      throw new TypeError('Invalid INR amount.');
    }
    input = input.toFixed(2);
  }

  if (typeof input !== 'string') {
    throw new TypeError('INR amount must be a string or finite number.');
  }

  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new TypeError('Amount must be a valid INR value with at most 2 decimal places.');
  }

  const [wholePart, fracPart = ''] = trimmed.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const paise = Number(`${wholePart}${paddedFrac}`);

  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('Amount exceeds safe integer range in paise.');
  }
  return paise;
}

export function paiseToRupees(paise) {
  const numeric = Number(paise);
  if (!Number.isSafeInteger(numeric)) {
    return 0;
  }
  return numeric / 100;
}

export function formatINR(paise) {
  const safe = Number.isSafeInteger(paise) ? paise : Math.round(Number(paise) || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}
