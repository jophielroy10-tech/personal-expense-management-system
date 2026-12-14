import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';

const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

const monthlyBudgetSchema = z.object({
  month: z
    .string()
    .trim()
    .regex(monthRegex, 'Month must be in YYYY-MM format.')
    .optional(),
  limitPaise: z
    .number({ error: 'Budget limit (in paise) must be an integer.' })
    .int('Budget limit must be a whole integer in paise.')
    .min(0, 'Budget limit cannot be negative.')
    .refine(Number.isSafeInteger, 'Budget limit exceeds safe integer limits.'),
});

const createBudgetSchema = z
  .object({
    categoryId: z
      .number()
      .int('Category ID must be an integer.')
      .positive('Category ID must be positive.')
      .nullable()
      .optional()
      .default(null),
    month: z
      .string({ error: 'Month is required.' })
      .trim()
      .regex(monthRegex, 'Month must be in YYYY-MM format.'),
    limitPaise: z
      .number({ error: 'Budget limit (in paise) must be an integer.' })
      .int('Budget limit must be a whole integer in paise.')
      .positive('Budget limit must be greater than ₹0.00.')
      .refine(Number.isSafeInteger, 'Budget limit exceeds safe integer limits.'),
    warningThresholdPct: z
      .number()
      .int()
      .min(1)
      .max(99)
      .nullable()
      .optional()
      .default(null),
    criticalThresholdPct: z
      .number()
      .int()
      .min(1)
      .max(100)
      .nullable()
      .optional()
      .default(null),
  })
  .refine(
    (data) =>
      data.warningThresholdPct === null ||
      data.criticalThresholdPct === null ||
      data.warningThresholdPct < data.criticalThresholdPct,
    {
      message: 'Warning threshold must be lower than critical threshold.',
      path: ['warningThresholdPct'],
    }
  );

const updateBudgetSchema = z
  .object({
    limitPaise: z
      .number({ error: 'Budget limit (in paise) must be an integer.' })
      .int('Budget limit must be a whole integer in paise.')
      .positive('Budget limit must be greater than ₹0.00.')
      .refine(Number.isSafeInteger, 'Budget limit exceeds safe integer limits.'),
    warningThresholdPct: z
      .number()
      .int()
      .min(1)
      .max(99)
      .nullable()
      .optional()
      .default(null),
    criticalThresholdPct: z
      .number()
      .int()
      .min(1)
      .max(100)
      .nullable()
      .optional()
      .default(null),
  })
  .refine(
    (data) =>
      data.warningThresholdPct === null ||
      data.criticalThresholdPct === null ||
      data.warningThresholdPct < data.criticalThresholdPct,
    {
      message: 'Warning threshold must be lower than critical threshold.',
      path: ['warningThresholdPct'],
    }
  );

const thresholdSettingsSchema = z
  .object({
    warningPct: z.number().int().min(1).max(99),
    criticalPct: z.number().int().min(2).max(100),
  })
  .refine((data) => data.warningPct < data.criticalPct, {
    message: 'Warning threshold must be lower than critical threshold.',
    path: ['warningPct'],
  });

export function validateMonthlyBudgetPayload(payload) {
  return parseOrThrow(monthlyBudgetSchema, payload);
}

export function validateCreateBudgetPayload(payload) {
  return parseOrThrow(createBudgetSchema, payload);
}

export function validateUpdateBudgetPayload(payload) {
  return parseOrThrow(updateBudgetSchema, payload);
}

export function validateThresholdSettingsPayload(payload) {
  return parseOrThrow(thresholdSettingsSchema, payload);
}
