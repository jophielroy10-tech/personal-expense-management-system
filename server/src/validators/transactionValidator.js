import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import { isValidISODate } from '../utils/dateUtils.js';

export const PAYMENT_METHODS = [
  'Cash',
  'UPI',
  'Debit card',
  'Credit card',
  'Bank transfer',
  'Other',
];

const transactionSchema = z.object({
  type: z.enum(['income', 'expense'], {
    error: 'Transaction type must be income or expense.',
  }),
  amountPaise: z
    .number({ error: 'Amount (in paise) must be a valid integer.' })
    .int('Amount must be a whole integer in paise.')
    .positive('Amount must be greater than ₹0.00.')
    .refine(Number.isSafeInteger, 'Amount exceeds safe integer limits.'),
  categoryId: z
    .number({ error: 'Category is required.' })
    .int('Category ID must be an integer.')
    .positive('Category ID must be positive.'),
  description: z
    .string()
    .trim()
    .max(240, 'Description cannot exceed 240 characters.')
    .optional()
    .default(''),
  paymentMethod: z.enum(PAYMENT_METHODS, {
    error: 'Invalid payment method.',
  }),
  transactionDate: z
    .string({ error: 'Transaction date is required.' })
    .trim()
    .refine(isValidISODate, 'Transaction date must be a valid ISO date (YYYY-MM-DD).'),
});

const categorySchema = z.object({
  name: z
    .string({ error: 'Category name is required.' })
    .trim()
    .min(1, 'Category name cannot be empty.')
    .max(40, 'Category name cannot exceed 40 characters.'),
  type: z.enum(['income', 'expense'], {
    error: 'Category type must be income or expense.',
  }),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code.')
    .optional(),
});

const transactionQuerySchema = z.object({
  type: z.enum(['income', 'expense']).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  search: z.string().trim().max(100).optional(),
  preset: z
    .enum(['today', 'this_week', 'this_month', 'previous_month', 'custom', 'all'])
    .optional()
    .default('all'),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export function validateTransactionPayload(payload) {
  return parseOrThrow(transactionSchema, payload);
}

export function validateCategoryPayload(payload) {
  return parseOrThrow(categorySchema, payload);
}

export function validateTransactionQuery(query) {
  return parseOrThrow(transactionQuerySchema, query);
}
