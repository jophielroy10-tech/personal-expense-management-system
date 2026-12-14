import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import { isValidISODate } from '../utils/dateUtils.js';

const createGoalSchema = z.object({
  name: z
    .string({ error: 'Goal name is required.' })
    .trim()
    .min(1, 'Goal name cannot be empty.')
    .max(80, 'Goal name cannot exceed 80 characters.'),
  targetAmountPaise: z
    .number({ error: 'Target amount (in paise) must be an integer.' })
    .int('Target amount must be a whole integer in paise.')
    .positive('Target amount must be greater than ₹0.00.')
    .refine(Number.isSafeInteger, 'Target amount exceeds safe integer limits.'),
  currentAmountPaise: z
    .number()
    .int('Current amount must be a whole integer in paise.')
    .min(0, 'Current amount cannot be negative.')
    .refine(Number.isSafeInteger, 'Current amount exceeds safe integer limits.')
    .optional()
    .default(0),
  targetDate: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v ?? null))
    .refine((v) => v === null || isValidISODate(v), 'Target date must be a valid ISO date (YYYY-MM-DD).'),
  description: z
    .string()
    .trim()
    .max(240, 'Description cannot exceed 240 characters.')
    .optional()
    .default(''),
  status: z.enum(['active', 'completed', 'paused']).optional().default('active'),
});

const updateGoalSchema = z.object({
  name: z
    .string({ error: 'Goal name is required.' })
    .trim()
    .min(1, 'Goal name cannot be empty.')
    .max(80, 'Goal name cannot exceed 80 characters.'),
  targetAmountPaise: z
    .number({ error: 'Target amount (in paise) must be an integer.' })
    .int('Target amount must be a whole integer in paise.')
    .positive('Target amount must be greater than ₹0.00.')
    .refine(Number.isSafeInteger, 'Target amount exceeds safe integer limits.'),
  targetDate: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v ?? null))
    .refine((v) => v === null || isValidISODate(v), 'Target date must be a valid ISO date (YYYY-MM-DD).'),
  description: z
    .string()
    .trim()
    .max(240, 'Description cannot exceed 240 characters.')
    .optional()
    .default(''),
  status: z.enum(['active', 'completed', 'paused']).optional(),
});

const contributionSchema = z.object({
  amountPaise: z
    .number({ error: 'Contribution amount (in paise) must be an integer.' })
    .int('Contribution amount must be a whole integer in paise.')
    .positive('Contribution amount must be greater than ₹0.00.')
    .refine(Number.isSafeInteger, 'Contribution amount exceeds safe integer limits.'),
  contributionDate: z
    .string({ error: 'Contribution date is required.' })
    .trim()
    .refine(isValidISODate, 'Contribution date must be a valid ISO date (YYYY-MM-DD).'),
  note: z
    .string()
    .trim()
    .max(200, 'Note cannot exceed 200 characters.')
    .optional()
    .default(''),
});

export function validateCreateGoalPayload(payload) {
  return parseOrThrow(createGoalSchema, payload);
}

export function validateUpdateGoalPayload(payload) {
  return parseOrThrow(updateGoalSchema, payload);
}

export function validateContributionPayload(payload) {
  return parseOrThrow(contributionSchema, payload);
}
