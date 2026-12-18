import { Router } from 'express';
import { hasPermission, requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { exportReportPdf, exportReportXlsx } from '../services/report-export';
import { buildReport, FINANCIAL_TYPES, REPORT_CATALOG } from '../services/reports';
import { forbidden, notFound } from '../utils/errors';

const router = Router();

router.get('/catalog', requirePermission('reports.view'), (_req, res) => {
  const items = Object.entries(REPORT_CATALOG).map(([type, meta]) => ({ type, ...meta }));
  res.json({ items, financial_types: FINANCIAL_TYPES });
});

function checkPermissions(type: string, permissions: string[]) {
  if (!REPORT_CATALOG[type]) throw notFound('Type de rapport inconnu.');
  if (REPORT_CATALOG[type].financial && !permissions.includes('reports.financial')) {
    throw forbidden("Ce rapport financier nécessite l'autorisation « Consulter les rapports financiers ».");
  }
}

router.get('/:type', requirePermission('reports.view'), (req, res) => {
  const type = String(req.params.type);
  checkPermissions(type, req.user!.permissions);
  const q = req.query as Record<string, string | undefined>;
  try {
    res.json(buildReport(type, q.from, q.to));
  } catch (err) {
    if (err instanceof Error && err.message === 'REPORT_UNKNOWN') throw notFound('Type de rapport inconnu.');
    throw err;
  }
});

router.get('/:type/export', requirePermission('reports.view'), async (req, res) => {
  const type = String(req.params.type);
  checkPermissions(type, req.user!.permissions);
  const q = req.query as Record<string, string | undefined>;
  const format = q.format === 'xlsx' ? 'xlsx' : 'pdf';
  let report;
  try {
    report = buildReport(type, q.from, q.to);
  } catch (err) {
    if (err instanceof Error && err.message === 'REPORT_UNKNOWN') throw notFound('Type de rapport inconnu.');
    throw err;
  }
  const stamp = `${new Date().toISOString().slice(0, 10)}`;
  const slug = type.replace(/[^a-z0-9-]/gi, '-');
  if (format === 'xlsx') {
    const buffer = await exportReportXlsx(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="rapport-${slug}-${stamp}.xlsx"`);
    res.send(buffer);
  } else {
    const buffer = await exportReportPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="rapport-${slug}-${stamp}.pdf"`);
    res.send(buffer);
  }
  logFromRequest(req, 'Export de rapport', 'Rapports', 'report', type, { format, from: q.from, to: q.to });
});

export function canViewFinancial(req: import('express').Request): boolean {
  return hasPermission(req, 'reports.financial');
}

export default router;
