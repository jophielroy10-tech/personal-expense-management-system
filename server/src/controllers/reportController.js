import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import { generateExcelReport, generatePdfReport } from '../services/reportService.js';

const reportQuerySchema = z.object({
  preset: z
    .enum(['today', 'this_week', 'this_month', 'previous_month', 'custom', 'annual', 'all'])
    .optional()
    .default('this_month'),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  year: z.string().trim().optional(),
  includeAi: z.enum(['true', 'false']).optional().default('true'),
});

export async function downloadExcelReport(req, res) {
  const query = parseOrThrow(reportQuerySchema, req.query);
  const { buffer, filename } = await generateExcelReport(req.user.id, query);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'REPORT_EXCEL_DOWNLOADED',
    category: 'report',
    details: `Downloaded Excel report (${query.preset})`,
    req,
  });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
}

export async function downloadPdfReport(req, res) {
  const query = parseOrThrow(reportQuerySchema, req.query);
  const { buffer, filename } = await generatePdfReport(req.user.id, query);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'REPORT_PDF_DOWNLOADED',
    category: 'report',
    details: `Downloaded PDF report (${query.preset})`,
    req,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
}
