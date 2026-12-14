import fs from 'node:fs';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { generateExecutiveSummary } from './aiService.js';
import { generateBudgetRecommendations } from './budgetRecommendationService.js';
import { listBudgets } from './budgetService.js';
import { analyzeUserFinances } from './financialAnalysisService.js';
import { listGoals } from './goalService.js';
import { generateExpensePredictions } from './predictionService.js';
import { AppError } from '../middleware/errorMiddleware.js';
import {
  getExpenseBreakdownByCategory,
  getMonthlyAggregatesInRange,
  getSummaryTotals,
  getTransactionsForExport,
} from '../repositories/transactionRepository.js';
import { findUserById } from '../repositories/userRepository.js';
import {
  calculateExpenseRate,
  calculateNetSavings,
  calculateSavingsRate,
} from '../utils/calculations.js';
import { formatINR, paiseToRupees } from '../utils/currencyUtils.js';
import { getCurrentYearMonth, resolveDateRange } from '../utils/dateUtils.js';

const INR_EXCEL_FORMAT = '"₹"#,##0.00';

function resolveReportScope({ preset = 'this_month', startDate = null, endDate = null, year = null }) {
  const now = new Date();

  if (preset === 'annual') {
    const targetYear = Number(year) || now.getFullYear();
    if (!Number.isInteger(targetYear) || targetYear < 1970 || targetYear > 2100) {
      throw new AppError('Year must be a valid 4-digit integer.', 400, 'INVALID_YEAR');
    }
    return {
      preset: 'annual',
      label: `Annual Report (${targetYear})`,
      fileTag: `annual-${targetYear}`,
      startDate: `${targetYear}-01-01`,
      endDate: `${targetYear}-12-31`,
      budgetMonth:
        targetYear === now.getFullYear() ? getCurrentYearMonth(now) : `${targetYear}-12`,
    };
  }

  const range = resolveDateRange(preset, startDate, endDate, now);
  const labelMap = {
    today: `Daily Report (${range.startDate})`,
    this_week: `Weekly Report (${range.startDate} to ${range.endDate})`,
    this_month: `Current Month Report (${range.startDate?.slice(0, 7)})`,
    previous_month: `Previous Month Report (${range.startDate?.slice(0, 7)})`,
    custom: `Custom Range Report (${range.startDate} to ${range.endDate})`,
    all: 'All-Time Financial Report',
  };

  const budgetMonth = range.endDate ? range.endDate.slice(0, 7) : getCurrentYearMonth(now);

  return {
    preset: range.preset,
    label: labelMap[range.preset] || 'Financial Report',
    fileTag: range.startDate ? `${range.preset}-${range.startDate}` : 'all-time',
    startDate: range.startDate,
    endDate: range.endDate,
    budgetMonth,
  };
}

function gatherReportData(userId, queryParams) {
  const scope = resolveReportScope(queryParams);
  const user = findUserById(userId);

  const summaryTotals = getSummaryTotals({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  });

  const netSavingsPaise = calculateNetSavings(
    summaryTotals.totalIncomePaise,
    summaryTotals.totalExpensesPaise
  );

  const incomeRecords = getTransactionsForExport({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
    type: 'income',
  });

  const expenseRecords = getTransactionsForExport({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
    type: 'expense',
  });

  const monthlySummaries = getMonthlyAggregatesInRange({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  }).map((row) => ({
    ...row,
    netSavingsPaise: calculateNetSavings(row.incomePaise, row.expensesPaise),
    savingsRate: calculateSavingsRate(row.incomePaise, row.expensesPaise),
  }));

  const categoryExpenses = getExpenseBreakdownByCategory({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  }).map((row) => ({
    ...row,
    percentage:
      summaryTotals.totalExpensesPaise > 0
        ? Number(((row.totalPaise / summaryTotals.totalExpensesPaise) * 100).toFixed(1))
        : 0,
  }));

  const budgetOverview = listBudgets(userId, scope.budgetMonth);
  const goalsOverview = listGoals(userId);

  return {
    user,
    scope,
    summary: {
      totalIncomePaise: summaryTotals.totalIncomePaise,
      totalExpensesPaise: summaryTotals.totalExpensesPaise,
      netSavingsPaise,
      savingsRate: calculateSavingsRate(
        summaryTotals.totalIncomePaise,
        summaryTotals.totalExpensesPaise
      ),
      expenseRate: calculateExpenseRate(
        summaryTotals.totalIncomePaise,
        summaryTotals.totalExpensesPaise
      ),
      transactionCount: summaryTotals.transactionCount,
    },
    incomeRecords,
    expenseRecords,
    monthlySummaries,
    categoryExpenses,
    budgetOverview,
    goalsOverview,
  };
}

function styleHeaderRow(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
  };
  row.alignment = { vertical: 'middle' };
  row.height = 24;
}

function styleTotalRow(row) {
  row.font = { bold: true, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' },
  };
  row.border = {
    top: { style: 'thin', color: { argb: 'FF94A3B8' } },
    bottom: { style: 'double', color: { argb: 'FF475569' } },
  };
}

function addTransactionSheet(workbook, sheetTitle, records) {
  const sheet = workbook.addWorksheet(sheetTitle);
  sheet.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Description', key: 'description', width: 34 },
    { header: 'Payment Method', key: 'paymentMethod', width: 18 },
    { header: 'Amount (INR)', key: 'amount', width: 18 },
  ];
  styleHeaderRow(sheet.getRow(1));

  let totalPaise = 0;
  for (const item of records) {
    totalPaise += item.amountPaise;
    const row = sheet.addRow({
      date: item.transactionDate,
      category: item.categoryName,
      description: item.description || '-',
      paymentMethod: item.paymentMethod,
      amount: paiseToRupees(item.amountPaise),
    });
    row.getCell('amount').numFmt = INR_EXCEL_FORMAT;
  }

  const totalRow = sheet.addRow({
    date: 'TOTAL',
    category: `${records.length} record(s)`,
    description: '',
    paymentMethod: '',
    amount: paiseToRupees(totalPaise),
  });
  totalRow.getCell('amount').numFmt = INR_EXCEL_FORMAT;
  styleTotalRow(totalRow);
}

export async function generateExcelReport(userId, queryParams) {
  const data = gatherReportData(userId, queryParams);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Personal Finance Manager';
  workbook.created = new Date();

  // 1. Savings & Financial Summary
  const summarySheet = workbook.addWorksheet('Savings Summary');
  summarySheet.columns = [
    { header: 'Metric', key: 'metric', width: 30 },
    { header: 'Value', key: 'value', width: 28 },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  const summaryRows = [
    { metric: 'Report Scope', value: data.scope.label, isMoney: false },
    { metric: 'Account Holder', value: data.user?.name || 'Local User', isMoney: false },
    {
      metric: 'Date Range',
      value: data.scope.startDate
        ? `${data.scope.startDate} to ${data.scope.endDate}`
        : 'All Recorded Dates',
      isMoney: false,
    },
    { metric: 'Total Income', value: paiseToRupees(data.summary.totalIncomePaise), isMoney: true },
    {
      metric: 'Total Expenses',
      value: paiseToRupees(data.summary.totalExpensesPaise),
      isMoney: true,
    },
    { metric: 'Net Savings', value: paiseToRupees(data.summary.netSavingsPaise), isMoney: true },
    { metric: 'Savings Rate (%)', value: `${data.summary.savingsRate}%`, isMoney: false },
    { metric: 'Expense Rate (%)', value: `${data.summary.expenseRate}%`, isMoney: false },
    { metric: 'Transactions Count', value: data.summary.transactionCount, isMoney: false },
  ];

  for (const item of summaryRows) {
    const row = summarySheet.addRow({ metric: item.metric, value: item.value });
    if (item.isMoney) {
      row.getCell('value').numFmt = INR_EXCEL_FORMAT;
    }
  }

  // 2 & 3. Income and Expense Records
  addTransactionSheet(workbook, 'Income Records', data.incomeRecords);
  addTransactionSheet(workbook, 'Expense Records', data.expenseRecords);

  // 4. Monthly Summaries
  const monthlySheet = workbook.addWorksheet('Monthly Summaries');
  monthlySheet.columns = [
    { header: 'Month', key: 'month', width: 14 },
    { header: 'Income (INR)', key: 'income', width: 18 },
    { header: 'Expenses (INR)', key: 'expenses', width: 18 },
    { header: 'Net Savings (INR)', key: 'netSavings', width: 18 },
    { header: 'Savings Rate (%)', key: 'savingsRate', width: 16 },
  ];
  styleHeaderRow(monthlySheet.getRow(1));

  for (const m of data.monthlySummaries) {
    const row = monthlySheet.addRow({
      month: m.month,
      income: paiseToRupees(m.incomePaise),
      expenses: paiseToRupees(m.expensesPaise),
      netSavings: paiseToRupees(m.netSavingsPaise),
      savingsRate: `${m.savingsRate}%`,
    });
    row.getCell('income').numFmt = INR_EXCEL_FORMAT;
    row.getCell('expenses').numFmt = INR_EXCEL_FORMAT;
    row.getCell('netSavings').numFmt = INR_EXCEL_FORMAT;
  }

  const monthlyTotalRow = monthlySheet.addRow({
    month: 'TOTAL',
    income: paiseToRupees(data.summary.totalIncomePaise),
    expenses: paiseToRupees(data.summary.totalExpensesPaise),
    netSavings: paiseToRupees(data.summary.netSavingsPaise),
    savingsRate: `${data.summary.savingsRate}%`,
  });
  monthlyTotalRow.getCell('income').numFmt = INR_EXCEL_FORMAT;
  monthlyTotalRow.getCell('expenses').numFmt = INR_EXCEL_FORMAT;
  monthlyTotalRow.getCell('netSavings').numFmt = INR_EXCEL_FORMAT;
  styleTotalRow(monthlyTotalRow);

  // 5. Category-wise Expenses
  const catSheet = workbook.addWorksheet('Category Expenses');
  catSheet.columns = [
    { header: 'Category', key: 'category', width: 24 },
    { header: 'Transactions', key: 'count', width: 16 },
    { header: 'Total Spent (INR)', key: 'spent', width: 20 },
    { header: 'Share (%)', key: 'share', width: 14 },
  ];
  styleHeaderRow(catSheet.getRow(1));

  for (const cat of data.categoryExpenses) {
    const row = catSheet.addRow({
      category: cat.categoryName,
      count: cat.count,
      spent: paiseToRupees(cat.totalPaise),
      share: `${cat.percentage}%`,
    });
    row.getCell('spent').numFmt = INR_EXCEL_FORMAT;
  }

  const catTotalRow = catSheet.addRow({
    category: 'TOTAL',
    count: data.expenseRecords.length,
    spent: paiseToRupees(data.summary.totalExpensesPaise),
    share: data.summary.totalExpensesPaise > 0 ? '100%' : '0%',
  });
  catTotalRow.getCell('spent').numFmt = INR_EXCEL_FORMAT;
  styleTotalRow(catTotalRow);

  // 6. Budget Summary
  const budgetSheet = workbook.addWorksheet('Budget Summary');
  budgetSheet.columns = [
    { header: 'Budget Category', key: 'category', width: 26 },
    { header: 'Month', key: 'month', width: 12 },
    { header: 'Limit (INR)', key: 'limit', width: 18 },
    { header: 'Spent (INR)', key: 'spent', width: 18 },
    { header: 'Remaining (INR)', key: 'remaining', width: 18 },
    { header: 'Used (%)', key: 'used', width: 12 },
    { header: 'Status', key: 'status', width: 22 },
  ];
  styleHeaderRow(budgetSheet.getRow(1));

  let totalBudgetLimit = 0;
  let totalBudgetSpent = 0;
  for (const b of data.budgetOverview.budgets) {
    totalBudgetLimit += b.limitPaise;
    totalBudgetSpent += b.spentPaise;
    const row = budgetSheet.addRow({
      category: b.categoryName,
      month: b.month,
      limit: paiseToRupees(b.limitPaise),
      spent: paiseToRupees(b.spentPaise),
      remaining: paiseToRupees(b.remainingPaise),
      used: `${b.percentageUsed}%`,
      status: b.alertMessage,
    });
    row.getCell('limit').numFmt = INR_EXCEL_FORMAT;
    row.getCell('spent').numFmt = INR_EXCEL_FORMAT;
    row.getCell('remaining').numFmt = INR_EXCEL_FORMAT;
  }

  const budgetTotalRow = budgetSheet.addRow({
    category: 'TOTAL',
    month: data.budgetOverview.month,
    limit: paiseToRupees(totalBudgetLimit),
    spent: paiseToRupees(totalBudgetSpent),
    remaining: paiseToRupees(totalBudgetLimit - totalBudgetSpent),
    used:
      totalBudgetLimit > 0
        ? `${Number(((totalBudgetSpent / totalBudgetLimit) * 100).toFixed(1))}%`
        : '0%',
    status: '',
  });
  budgetTotalRow.getCell('limit').numFmt = INR_EXCEL_FORMAT;
  budgetTotalRow.getCell('spent').numFmt = INR_EXCEL_FORMAT;
  budgetTotalRow.getCell('remaining').numFmt = INR_EXCEL_FORMAT;
  styleTotalRow(budgetTotalRow);

  // 7. Savings Goals
  const goalsSheet = workbook.addWorksheet('Savings Goals');
  goalsSheet.columns = [
    { header: 'Goal Name', key: 'name', width: 26 },
    { header: 'Target (INR)', key: 'target', width: 18 },
    { header: 'Allocated (INR)', key: 'allocated', width: 18 },
    { header: 'Remaining (INR)', key: 'remaining', width: 18 },
    { header: 'Progress (%)', key: 'progress', width: 14 },
    { header: 'Target Date', key: 'targetDate', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  styleHeaderRow(goalsSheet.getRow(1));

  for (const g of data.goalsOverview.goals) {
    const row = goalsSheet.addRow({
      name: g.name,
      target: paiseToRupees(g.targetAmountPaise),
      allocated: paiseToRupees(g.currentAmountPaise),
      remaining: paiseToRupees(g.remainingAmountPaise),
      progress: `${g.progressPct}%`,
      targetDate: g.targetDate || '—',
      status: g.status,
    });
    row.getCell('target').numFmt = INR_EXCEL_FORMAT;
    row.getCell('allocated').numFmt = INR_EXCEL_FORMAT;
    row.getCell('remaining').numFmt = INR_EXCEL_FORMAT;
  }

  const goalsTotalRow = goalsSheet.addRow({
    name: 'TOTAL',
    target: paiseToRupees(data.goalsOverview.summary.totalTargetPaise),
    allocated: paiseToRupees(data.goalsOverview.summary.totalAllocatedPaise),
    remaining: paiseToRupees(
      Math.max(
        0,
        data.goalsOverview.summary.totalTargetPaise -
          data.goalsOverview.summary.totalAllocatedPaise
      )
    ),
    progress:
      data.goalsOverview.summary.totalTargetPaise > 0
        ? `${Math.min(
            100,
            Number(
              (
                (data.goalsOverview.summary.totalAllocatedPaise /
                  data.goalsOverview.summary.totalTargetPaise) *
                100
              ).toFixed(1)
            )
          )}%`
        : '0%',
    targetDate: '',
    status: '',
  });
  goalsTotalRow.getCell('target').numFmt = INR_EXCEL_FORMAT;
  goalsTotalRow.getCell('allocated').numFmt = INR_EXCEL_FORMAT;
  goalsTotalRow.getCell('remaining').numFmt = INR_EXCEL_FORMAT;
  styleTotalRow(goalsTotalRow);

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    filename: `personal-finance-${data.scope.fileTag}.xlsx`,
  };
}

function getPdfFonts(doc) {
  const regularTtf = 'C:\\Windows\\Fonts\\segoeui.ttf';
  const boldTtf = 'C:\\Windows\\Fonts\\segoeuib.ttf';

  if (fs.existsSync(regularTtf) && fs.existsSync(boldTtf)) {
    doc.registerFont('AppRegular', regularTtf);
    doc.registerFont('AppBold', boldTtf);
    return { regular: 'AppRegular', bold: 'AppBold', supportsRupeeGlyph: true };
  }

  return { regular: 'Helvetica', bold: 'Helvetica-Bold', supportsRupeeGlyph: false };
}

function formatPdfMoney(paise, supportsRupeeGlyph) {
  const formatted = formatINR(paise);
  return supportsRupeeGlyph ? formatted : formatted.replace(/₹/g, 'INR ');
}

function ensurePdfSpace(doc, requiredHeight = 60) {
  if (doc.y + requiredHeight > doc.page.height - 50) {
    doc.addPage();
  }
}

export async function generatePdfReport(userId, queryParams) {
  const data = gatherReportData(userId, queryParams);

  const analysis = analyzeUserFinances(userId, {
    preset: queryParams.preset === 'annual' ? 'annual' : data.scope.preset,
    startDate: data.scope.startDate,
    endDate: data.scope.endDate,
    year: queryParams.year,
  });
  const predictions = generateExpensePredictions(userId, data.scope.budgetMonth);
  const budgetAdvice = generateBudgetRecommendations(userId, data.scope.budgetMonth);
  const executiveSummary = await generateExecutiveSummary({
    analysis,
    predictions,
    budgetAdvice,
    includeLlm: queryParams.includeAi !== 'false',
  });

  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 44, size: 'A4' });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fonts = getPdfFonts(doc);
    const fmt = (paise) => formatPdfMoney(paise, fonts.supportsRupeeGlyph);
    const cleanText = (value) =>
      fonts.supportsRupeeGlyph ? String(value || '') : String(value || '').replace(/₹/g, 'INR ');

    // Header
    doc.font(fonts.bold).fontSize(19).fillColor('#0f172a').text('AI Financial Intelligence Report');
    doc
      .font(fonts.regular)
      .fontSize(10)
      .fillColor('#475569')
      .text(`${data.scope.label}  |  Account: ${data.user?.name || 'Local User'}`)
      .text(
        `Date Range: ${
          data.scope.startDate ? `${data.scope.startDate} to ${data.scope.endDate}` : 'All recorded dates'
        }  |  Generated: ${new Date().toISOString().slice(0, 10)}`
      );

    doc.moveDown(0.8);
    doc
      .strokeColor('#cbd5e1')
      .lineWidth(1)
      .moveTo(44, doc.y)
      .lineTo(doc.page.width - 44, doc.y)
      .stroke();
    doc.moveDown(1);

    // 1. Financial Summary
    doc.font(fonts.bold).fontSize(13).fillColor('#0f766e').text('1. Income & Expense Summary');
    doc.moveDown(0.4);

    const summaryItems = [
      ['Total Income', fmt(data.summary.totalIncomePaise)],
      ['Total Expenses', fmt(data.summary.totalExpensesPaise)],
      ['Net Savings', fmt(data.summary.netSavingsPaise)],
      ['Savings Percentage', `${data.summary.savingsRate}%`],
      ['Expense Percentage', `${data.summary.expenseRate}%`],
      ['Daily Average Spend', fmt(analysis.totals.dailyAverageSpendingPaise)],
      ['Recorded Transactions', String(data.summary.transactionCount)],
    ];

    for (const [label, val] of summaryItems) {
      const y = doc.y;
      doc.font(fonts.regular).fontSize(10).fillColor('#334155').text(label, 52, y);
      doc.font(fonts.bold).fontSize(10).fillColor('#0f172a').text(val, 260, y);
      doc.moveDown(0.45);
    }

    doc.moveDown(0.8);

    // 2. Monthly Comparison & Savings Performance
    ensurePdfSpace(doc, 90);
    doc
      .font(fonts.bold)
      .fontSize(13)
      .fillColor('#0f766e')
      .text('2. Monthly Comparison & Savings Performance');
    doc.moveDown(0.4);

    if (data.monthlySummaries.length === 0) {
      doc
        .font(fonts.regular)
        .fontSize(10)
        .fillColor('#64748b')
        .text('No monthly transactions recorded in the selected period.');
    } else {
      const headerY = doc.y;
      doc.font(fonts.bold).fontSize(9.5).fillColor('#0f172a');
      doc.text('Month', 52, headerY);
      doc.text('Income', 140, headerY);
      doc.text('Expenses', 250, headerY);
      doc.text('Net Savings', 360, headerY);
      doc.text('Rate', 475, headerY);
      doc.moveDown(0.5);

      for (const m of data.monthlySummaries) {
        ensurePdfSpace(doc, 22);
        const y = doc.y;
        doc.font(fonts.regular).fontSize(9.5).fillColor('#334155');
        doc.text(m.month, 52, y);
        doc.text(fmt(m.incomePaise), 140, y);
        doc.text(fmt(m.expensesPaise), 250, y);
        doc.text(fmt(m.netSavingsPaise), 360, y);
        doc.text(`${m.savingsRate}%`, 475, y);
        doc.moveDown(0.45);
      }
    }

    doc.moveDown(0.8);

    // 3. Category-wise Expense Breakdown
    ensurePdfSpace(doc, 90);
    doc
      .font(fonts.bold)
      .fontSize(13)
      .fillColor('#0f766e')
      .text('3. Category-Wise Expense Analysis');
    doc.moveDown(0.4);

    if (data.categoryExpenses.length === 0) {
      doc
        .font(fonts.regular)
        .fontSize(10)
        .fillColor('#64748b')
        .text('No expense categories recorded in the selected period.');
    } else {
      for (const cat of data.categoryExpenses) {
        ensurePdfSpace(doc, 22);
        const y = doc.y;
        doc.font(fonts.regular).fontSize(9.5).fillColor('#334155');
        doc.text(cat.categoryName, 52, y);
        doc.text(`${cat.count} tx`, 220, y);
        doc.font(fonts.bold).text(fmt(cat.totalPaise), 300, y);
        doc.font(fonts.regular).text(`${cat.percentage}%`, 450, y);
        doc.moveDown(0.45);
      }
    }

    doc.moveDown(0.8);

    // 4. Budget Performance
    ensurePdfSpace(doc, 90);
    doc
      .font(fonts.bold)
      .fontSize(13)
      .fillColor('#0f766e')
      .text(`4. Budget Performance (${data.budgetOverview.month})`);
    doc.moveDown(0.4);

    if (data.budgetOverview.budgets.length === 0) {
      doc
        .font(fonts.regular)
        .fontSize(10)
        .fillColor('#64748b')
        .text(`No budgets configured for ${data.budgetOverview.month}.`);
    } else {
      for (const b of data.budgetOverview.budgets) {
        ensurePdfSpace(doc, 22);
        const y = doc.y;
        doc.font(fonts.regular).fontSize(9.5).fillColor('#334155');
        doc.text(b.categoryName, 52, y);
        doc.text(`${fmt(b.spentPaise)} / ${fmt(b.limitPaise)}`, 220, y);
        doc.font(fonts.bold).text(`${b.percentageUsed}% (${b.alertMessage})`, 390, y);
        doc.moveDown(0.45);
      }
    }

    doc.moveDown(0.8);

    // 5. Savings Goals
    ensurePdfSpace(doc, 90);
    doc.font(fonts.bold).fontSize(13).fillColor('#0f766e').text('5. Savings Goals');
    doc.moveDown(0.4);

    if (data.goalsOverview.goals.length === 0) {
      doc
        .font(fonts.regular)
        .fontSize(10)
        .fillColor('#64748b')
        .text('No savings goals created yet.');
    } else {
      for (const g of data.goalsOverview.goals) {
        ensurePdfSpace(doc, 22);
        const y = doc.y;
        doc.font(fonts.regular).fontSize(9.5).fillColor('#334155');
        doc.text(g.name, 52, y);
        doc.text(`${fmt(g.currentAmountPaise)} / ${fmt(g.targetAmountPaise)}`, 220, y);
        doc.font(fonts.bold).text(`${g.progressPct}% (${g.status})`, 410, y);
        doc.moveDown(0.45);
      }
    }

    doc.moveDown(0.8);

    // 6. Spending Behavior & AI Executive Summary
    ensurePdfSpace(doc, 100);
    doc
      .font(fonts.bold)
      .fontSize(13)
      .fillColor('#0f766e')
      .text(`6. AI Spending Behavior & Executive Summary (${executiveSummary.providerMode})`);
    doc.moveDown(0.4);
    doc
      .font(fonts.bold)
      .fontSize(10)
      .fillColor('#0f172a')
      .text(cleanText(executiveSummary.headline), 52);
    doc.moveDown(0.25);
    doc
      .font(fonts.regular)
      .fontSize(9.5)
      .fillColor('#334155')
      .text(cleanText(executiveSummary.summary), 52, doc.y, { width: 500 });
    doc.moveDown(0.4);

    for (const pattern of analysis.spendingPatterns.slice(0, 4)) {
      ensurePdfSpace(doc, 40);
      doc
        .font(fonts.bold)
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(`• ${cleanText(pattern.title)}`, 52);
      doc
        .font(fonts.regular)
        .fontSize(9)
        .fillColor('#475569')
        .text(cleanText(pattern.whyItMatters), 62, doc.y, { width: 490 });
      doc.moveDown(0.35);
    }

    doc.moveDown(0.6);

    // 7. AI Recommendations & Future Spending Estimates
    ensurePdfSpace(doc, 100);
    doc
      .font(fonts.bold)
      .fontSize(13)
      .fillColor('#0f766e')
      .text('7. AI Recommendations & Future Spending Estimates');
    doc.moveDown(0.4);

    for (const rec of analysis.recommendations.slice(0, 4)) {
      ensurePdfSpace(doc, 45);
      doc
        .font(fonts.bold)
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(`[${rec.priority.toUpperCase()}] ${cleanText(rec.title)}`, 52);
      doc
        .font(fonts.regular)
        .fontSize(9)
        .fillColor('#334155')
        .text(`${cleanText(rec.explanation)} Action: ${cleanText(rec.practicalAction)}`, 62, doc.y, {
          width: 490,
        });
      doc.moveDown(0.35);
    }

    ensurePdfSpace(doc, 65);
    doc.moveDown(0.3);
    doc
      .font(fonts.bold)
      .fontSize(10)
      .fillColor('#0f172a')
      .text('Future Spending Estimates (Statistical Estimates — Not Guaranteed):', 52);
    doc.moveDown(0.25);

    const eom = predictions.endOfMonthForecast;
    const next = predictions.nextMonthForecast;
    doc
      .font(fonts.regular)
      .fontSize(9.5)
      .fillColor('#334155')
      .text(
        eom.hasSufficientData
          ? `• ${eom.month} Estimated Month-End Expenses: ${fmt(
              eom.predictedTotalPaise
            )} (Range: ${fmt(eom.lowEstimatePaise)} to ${fmt(eom.highEstimatePaise)})`
          : `• ${eom.month} Month-End Estimate: ${cleanText(eom.reason)}`,
        58,
        doc.y,
        { width: 495 }
      );
    doc.moveDown(0.25);
    doc
      .font(fonts.regular)
      .fontSize(9.5)
      .fillColor('#334155')
      .text(
        next.hasSufficientData
          ? `• ${next.month} Estimated Next-Month Expenses: ${fmt(
              next.predictedExpensesPaise
            )}${
              next.estimatedPotentialSavingsPaise !== null
                ? ` | Est. Potential Savings: ${fmt(next.estimatedPotentialSavingsPaise)}`
                : ''
            }`
          : `• Next-Month Estimate: ${cleanText(next.reason)}`,
        58,
        doc.y,
        { width: 495 }
      );

    doc.end();
  });

  return {
    buffer,
    filename: `personal-finance-${data.scope.fileTag}.pdf`,
  };
}
