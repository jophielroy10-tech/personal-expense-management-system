import { z } from 'zod';
import { AppError, parseOrThrow } from '../middleware/errorMiddleware.js';
import { isValidISODate } from '../utils/dateUtils.js';
import { PAYMENT_METHODS } from './transactionValidator.js';

export const MAX_SCANNER_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_SCANNER_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const DOCUMENT_TYPES = [
  'PRINTED_RECEIPT',
  'HANDWRITTEN_NOTE',
  'HANDWRITTEN_BILL',
  'SHOP_BILL',
  'RESTAURANT_BILL',
  'GROCERY_BILL',
  'UPI_TRANSACTION',
  'GPAY_SCREENSHOT',
  'PHONEPE_SCREENSHOT',
  'PAYTM_SCREENSHOT',
  'BANK_TRANSACTION',
  'PAYMENT_CONFIRMATION',
  'ONLINE_SHOPPING_ORDER',
  'PDF_DOCUMENT',
  'OTHER_FINANCIAL_DOCUMENT',
];

export const TRANSACTION_TYPES = ['EXPENSE', 'INCOME', 'REFUND', 'TRANSFER', 'UNKNOWN'];
export const PAYMENT_STATUSES = ['SUCCESS', 'PENDING', 'FAILED', 'CANCELLED', 'UNKNOWN'];
export const SOURCE_TYPES = [
  'receipt_scan',
  'handwritten_scan',
  'upi_screenshot',
  'bank_screenshot',
  'income_scan',
  'refund_scan',
  'pdf_scan',
  'manual',
];

export const CLASSIFICATIONS = [
  'EXPENSE',
  'INCOME',
  'REFUND',
  'FAILED',
  'PENDING',
  'CANCELLED',
  'TRANSFER',
  'UNKNOWN',
];

/**
 * Inspects true file magic bytes rather than trusting filename or Content-Type alone.
 */
export function detectMagicMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: optional UTF-8 BOM + "%PDF-"
  const headText = buffer.subarray(0, 16).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (headText.startsWith('%PDF-')) {
    return 'application/pdf';
  }

  return null;
}

export function redactSensitiveFinancialStrings(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\b(?:otp|pin|mpin|cvv|cvc)\s*[:=-]?\s*\d{4,8}\b/gi, '[REDACTED_SECRET]')
    .replace(/\b(?:\d[ -]?){12,16}\b/g, (digits) => {
      const clean = digits.replace(/\D/g, '');
      if (clean.length < 12 || clean.length > 16) return digits;
      return `XXXX-XXXX-${clean.slice(-4)}`;
    });
}

const extractedItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  amount: z.number().nonnegative().nullable(),
  category: z.string().trim().max(50).nullable().optional().default(null),
  uncertain: z.boolean().optional().default(false),
});

const confidenceDetailsSchema = z.object({
  amount: z.number().min(0).max(1).optional().default(0.5),
  currency: z.number().min(0).max(1).optional().default(0.5),
  transactionType: z.number().min(0).max(1).optional().default(0.5),
});

export const extractedReceiptSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES).catch('OTHER_FINANCIAL_DOCUMENT'),
  transactionType: z.enum(TRANSACTION_TYPES).catch('UNKNOWN'),
  paymentStatus: z.enum(PAYMENT_STATUSES).catch('UNKNOWN'),
  classification: z.enum(CLASSIFICATIONS).optional(),
  merchant: z.string().trim().max(120).nullable().optional().default(null),
  merchantOrSender: z.string().trim().max(120).nullable().optional().default(null),
  description: z.string().trim().max(240).nullable().optional().default(null),
  amount: z.number().nonnegative().nullable().optional().default(null),
  currency: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : null))
    .default('INR'),
  currencySymbol: z.string().trim().max(8).nullable().optional().default(null),
  date: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v && isValidISODate(v) ? v : null)),
  time: z
    .string()
    .trim()
    .max(16)
    .nullable()
    .optional()
    .default(null),
  category: z.string().trim().max(50).nullable().optional().default(null),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional().default(null),
  referenceNumber: z.string().trim().max(80).nullable().optional().default(null),
  items: z.array(extractedItemSchema).optional().default([]),
  confidence: z
    .union([z.number().min(0).max(1), confidenceDetailsSchema])
    .optional()
    .default(0.5)
    .transform((val) => {
      if (typeof val === 'number') return Number(val.toFixed(2));
      const avg = (val.amount + val.currency + val.transactionType) / 3;
      return Number(avg.toFixed(2));
    }),
  confidenceDetails: confidenceDetailsSchema.optional(),
  amountStatus: z
    .enum(['CONFIRMED', 'POTENTIALLY_CORRUPTED', 'MULTIPLE_CANDIDATES', 'UNRECOGNIZED'])
    .optional(),
  requiresUserConfirmation: z.boolean().optional().default(false),
  uncertainFields: z.array(z.string().trim().max(60)).optional().default([]),
  rawTextSummary: z.string().trim().max(1500).optional().default(''),
});

const confirmExpenseItemSchema = z.object({
  type: z.enum(['expense', 'income', 'refund']).optional().default('expense'),
  currency: z.string().trim().min(2).max(10).optional().default('INR'),
  amountPaise: z
    .number({ error: 'Amount in paise must be a valid integer.' })
    .int('Amount must be a whole integer in paise.')
    .positive('Amount must be greater than ₹0.00.')
    .refine(Number.isSafeInteger, 'Amount exceeds safe integer limits.'),
  categoryId: z.number().int().positive('Please select a valid category.'),
  description: z.string().trim().min(1, 'Expense description is required.').max(240),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().default('UPI'),
  transactionDate: z
    .string()
    .trim()
    .refine(isValidISODate, 'Transaction date must be a valid ISO date (YYYY-MM-DD).'),
  referenceNumber: z.string().trim().max(80).nullable().optional().default(null),
  verificationStatus: z
    .enum(['user_confirmed', 'user_edited'])
    .optional()
    .default('user_confirmed'),
});

const confirmScanPayloadSchema = z.object({
  documentId: z.number().int().positive().nullable().optional().default(null),
  sourceType: z.enum(SOURCE_TYPES).optional().default('receipt_scan'),
  extractionConfidence: z.number().min(0).max(1).nullable().optional().default(null),
  deleteSourceImageAfterSave: z.boolean().optional().default(false),
  allowDuplicates: z.boolean().optional().default(false),
  items: z
    .array(confirmExpenseItemSchema)
    .min(1, 'Select at least one verified expense item to save.')
    .max(50, 'Maximum 50 items can be saved per scan.'),
});

export function validateExtractedReceiptPayload(raw) {
  return parseOrThrow(extractedReceiptSchema, raw);
}

export function validateConfirmScanPayload(body) {
  return parseOrThrow(confirmScanPayloadSchema, body);
}

export function validateScannerFileInput({ buffer, declaredMimeType = '', filename = '' }) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32) {
    throw new AppError(
      'Uploaded file is empty or too small to be a valid image or PDF.',
      400,
      'INVALID_IMAGE_FILE'
    );
  }
  if (buffer.length > MAX_SCANNER_FILE_BYTES) {
    throw new AppError(
      `Uploaded file exceeds the ${Math.round(MAX_SCANNER_FILE_BYTES / (1024 * 1024))} MB maximum size limit.`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const detectedMime = detectMagicMimeType(buffer);
  if (!detectedMime || !ALLOWED_SCANNER_MIME_TYPES.has(detectedMime)) {
    throw new AppError(
      'Unsupported or corrupted file. Upload a genuine JPG, JPEG, PNG, WEBP image, or PDF document.',
      400,
      'INVALID_IMAGE_FILE'
    );
  }

  const normalizedDeclared = String(declaredMimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
    .replace('image/jpg', 'image/jpeg');

  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    ALLOWED_SCANNER_MIME_TYPES.has(normalizedDeclared) &&
    normalizedDeclared !== detectedMime
  ) {
    throw new AppError(
      'File signature does not match the declared file type.',
      400,
      'MIME_MISMATCH'
    );
  }

  const safeFilename =
    String(filename || 'receipt')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120) || 'receipt';

  return {
    detectedMime,
    safeFilename,
    sizeBytes: buffer.length,
  };
}
