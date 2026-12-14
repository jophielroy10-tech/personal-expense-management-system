import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';

const aiQuerySchema = z.object({
  preset: z
    .enum(['today', 'this_week', 'this_month', 'previous_month', 'custom', 'annual', 'all'])
    .optional()
    .default('this_month'),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format.')
    .optional(),
  year: z.string().trim().optional(),
  includeLlm: z
    .enum(['true', 'false'])
    .optional()
    .default('true'),
});

const chatPayloadSchema = z.object({
  sessionId: z.number().int().positive().nullable().optional().default(null),
  message: z
    .string({ error: 'Message is required.' })
    .trim()
    .min(1, 'Please enter a financial question.')
    .max(1000, 'Question cannot exceed 1000 characters.'),
});

const applyBudgetRecommendationSchema = z.object({
  categoryId: z.number().int().positive().nullable().optional().default(null),
  month: z
    .string({ error: 'Month is required.' })
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format.'),
  limitPaise: z
    .number({ error: 'Recommended limit (paise) is required.' })
    .int()
    .positive('Budget limit must be greater than ₹0.00.')
    .refine(Number.isSafeInteger, 'Budget limit exceeds safe integer limits.'),
  confirmed: z.literal(true, {
    error: 'Explicit user confirmation is required before applying a budget recommendation.',
  }),
});

export function validateAiQuery(query) {
  return parseOrThrow(aiQuerySchema, query);
}

export function validateChatPayload(payload) {
  return parseOrThrow(chatPayloadSchema, payload);
}

export function validateApplyBudgetPayload(payload) {
  return parseOrThrow(applyBudgetRecommendationSchema, payload);
}
