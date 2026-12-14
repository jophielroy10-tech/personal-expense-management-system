import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import { getCategoryAnalytics, getMonthlyAnalytics } from '../services/analyticsService.js';

const analyticsQuerySchema = z.object({
  year: z.string().trim().optional(),
  month: z.string().trim().optional(),
  preset: z
    .enum(['today', 'this_week', 'this_month', 'previous_month', 'custom', 'all'])
    .optional()
    .default('this_month'),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
});

export function getMonthlyAnalysis(req, res) {
  const query = parseOrThrow(analyticsQuerySchema, req.query);
  const data = getMonthlyAnalytics({
    userId: req.user.id,
    year: query.year || null,
    month: query.month || null,
    preset: query.preset,
    startDate: query.startDate || null,
    endDate: query.endDate || null,
  });

  res.json({
    success: true,
    data,
  });
}

export function getCategoryAnalysis(req, res) {
  const query = parseOrThrow(analyticsQuerySchema, req.query);
  const data = getCategoryAnalytics({
    userId: req.user.id,
    year: query.year || null,
    month: query.month || null,
    preset: query.preset,
    startDate: query.startDate || null,
    endDate: query.endDate || null,
  });

  res.json({
    success: true,
    data,
  });
}
