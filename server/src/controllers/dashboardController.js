import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import { getDashboardSummary } from '../services/dashboardService.js';

const dashboardQuerySchema = z.object({
  preset: z
    .enum(['today', 'this_week', 'this_month', 'previous_month', 'custom', 'all'])
    .optional()
    .default('this_month'),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format.')
    .optional(),
});

export function getDashboardOverview(req, res) {
  const query = parseOrThrow(dashboardQuerySchema, req.query);
  const data = getDashboardSummary({
    userId: req.user.id,
    preset: query.preset,
    startDate: query.startDate,
    endDate: query.endDate,
    month: query.month || null,
  });
  res.json({
    success: true,
    data,
  });
}
