import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { fmtMoney, fmtNum, pdfSafe } from './pdf';
import type { ReportColumn, ReportResult } from './reports';
import { getSettings } from './settings';
import { nowLocal } from '../utils/time';

const GREEN = '#0F766E';
const GREEN_DARK = '#0B3B34';
const INK = '#1F2A2A';
const MUTED = '#64748B';
const BORDER = '#DCE5E2';

function nowFr(): string {
  const n = nowLocal();
  return `${n.slice(8, 10)}/${n.slice(5, 7)}/${n.slice(0, 4)} à ${n.slice(11, 16)}`;
}

function pdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function drawMark(doc: PDFKit.PDFDocument, x: number, y: number, size: number): void {
  doc.save();
  doc.roundedRect(x, y, size, size, size * 0.24).fill(GREEN);
  const c = size * 0.5;
  const t = size * 0.14;
  const l = size * 0.3;
  doc.rect(x + c - t / 2, y + c - l, t, l * 2).fill('#FFFFFF');
  doc.rect(x + c - l, y + c - t / 2, l * 2, t).fill('#FFFFFF');
  doc.restore();
}

function colAlign(c: ReportColumn): 'left' | 'right' | 'center' {
  return c.align ?? (c.format === 'cdf' || c.format === 'number' ? 'right' : 'left');
}

function displayValue(value: unknown, col: ReportColumn): string {
  if (value === null || value === undefined || value === '') return '-';
  if (col.format === 'cdf') return fmtNum(Number(value));
  if (col.format === 'number') return fmtNum(Number(value));
  return String(value);
}

/** Rapport PDF paysage A4, professionnel et paginé. */
export async function exportReportPdf(report: ReportResult): Promise<Buffer> {
  const s = getSettings();
  // Marge basse à 0 : le pied de page placé en bas de feuille ne doit jamais provoquer
  // l'ajout automatique d'une page blanche par PDFKit.
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 30, bottom: 0, left: 30, right: 30 }, bufferPages: true, info: { Title: `${s.pharmacy_name} — ${report.title}`, Author: s.pharmacy_name } });
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const left = 30;
  const right = pageW - 30;
  const usable = right - left;

  const drawHeader = () => {
    doc.rect(0, 0, pageW, 6).fill(GREEN);
    drawMark(doc, left, 22, 34);
    doc.fillColor(GREEN_DARK).font('Helvetica-Bold').fontSize(13).text(pdfSafe(s.pharmacy_name), left + 44, 22, { width: 360 });
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(pdfSafe(s.pharmacy_address), left + 44, 38, { width: 420, lineBreak: false, ellipsis: true });
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(`Tél : ${pdfSafe(s.pharmacy_phone)}  |  ${pdfSafe(s.pharmacy_email)}`, left + 44, 48, { width: 420 });
    doc.fillColor(GREEN_DARK).font('Helvetica-Bold').fontSize(14).text(pdfSafe(report.title), left, 68, { width: usable, align: 'right' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(pdfSafe(report.subtitle), left, 86, { width: usable, align: 'right' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(`Édité le ${nowFr()} — Montants en francs congolais (CDF)`, left, 97, { width: usable, align: 'right' });
  };

  drawHeader();
  let y = 114;

  // Synthèse (cartes) : ligne par ligne, avec passage à la page suivante si besoin.
  if (report.summary.length) {
    const perRow = Math.min(4, report.summary.length);
    const gap = 8;
    const cardW = (usable - gap * (perRow - 1)) / perRow;
    const cardH = 38;
    for (let start = 0; start < report.summary.length; start += perRow) {
      if (y + cardH > pageH - 46) {
        doc.addPage();
        drawHeader();
        y = 114;
      }
      report.summary.slice(start, start + perRow).forEach((item, col) => {
        const x = left + col * (cardW + gap);
        doc.roundedRect(x, y, cardW, cardH, 5).fill('#F1F5F4');
        doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(6.5).text(pdfSafe(item.label.toUpperCase()), x + 8, y + 7, { width: cardW - 16, lineBreak: false, ellipsis: true });
        const val = item.format === 'cdf' ? fmtMoney(Number(item.value)) : item.format === 'number' ? fmtNum(Number(item.value)) : pdfSafe(item.value);
        doc.fillColor(GREEN_DARK).font('Helvetica-Bold').fontSize(10.5).text(val, x + 8, y + 19, { width: cardW - 16, lineBreak: false, ellipsis: true });
      });
      y += cardH + 6;
    }
    y += 6;
  }

  // Rapport sans données : un seul message, aucune page supplémentaire.
  if (report.rows.length === 0) {
    if (y + 46 > pageH - 38) {
      doc.addPage();
      drawHeader();
      y = 114;
    }
    doc.roundedRect(left, y, usable, 46, 6).fill('#F1F5F4');
    doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9.5).text(pdfSafe(report.empty_message ?? 'Aucune donnée sur la période.'), left + 12, y + 17, { width: usable - 24, align: 'center', lineBreak: false, ellipsis: true });
    y += 46;
  } else {
    if (y > pageH - 90) {
      doc.addPage();
      drawHeader();
      y = 114;
    }

  // Largeurs des colonnes proportionnelles au contenu
  const cols = report.columns;
  const weights = cols.map((c) => {
    const maxLen = report.rows.slice(0, 80).reduce((m, r) => Math.max(m, displayValue(r[c.key], c).length), c.label.length);
    return Math.min(34, Math.max(8, Math.min(maxLen, c.format === 'cdf' ? 14 : 26)));
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / totalWeight) * usable);
  const xs: number[] = [];
  widths.reduce((acc, w, i) => { xs[i] = acc; return acc + w; }, left);

  const drawTableHead = () => {
    doc.rect(left, y, usable, 20).fill(GREEN);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(6.8);
    cols.forEach((c, i) => {
      doc.text(pdfSafe(c.label.toUpperCase()), xs[i] + 4, y + 6.5, { width: widths[i] - 8, align: colAlign(c), lineBreak: false, ellipsis: true });
    });
    y += 20;
  };
  drawTableHead();

  let rowIdx = 0;
  for (const row of report.rows) {
    // Calcul de la hauteur nécessaire (texte sur plusieurs lignes)
    doc.font('Helvetica').fontSize(7);
    let maxH = 16;
    const cells = cols.map((c, i) => {
      const text = pdfSafe(displayValue(row[c.key], c));
      const h = doc.heightOfString(text, { width: widths[i] - 8 });
      if (h + 8 > maxH) maxH = h + 8;
      return text;
    });
    const rowH = Math.min(52, Math.max(16, maxH));
    if (y + rowH > pageH - 38) {
      doc.addPage();
      drawHeader();
      y = 114;
      drawTableHead();
    }
    if (rowIdx % 2 === 1) doc.rect(left, y, usable, rowH).fill('#F8FAF9');
    doc.font('Helvetica').fontSize(7).fillColor(INK);
    cols.forEach((c, i) => {
      const align = colAlign(c);
      const x = align === 'right' ? xs[i] + 4 : xs[i] + 4;
      doc.fillColor(c.format === 'cdf' && Number(row[c.key]) < 0 ? '#B91C1C' : INK);
      doc.text(cells[i], x, y + 5, { width: widths[i] - 8, align, lineBreak: true, height: rowH - 6, ellipsis: true });
    });
    doc.moveTo(left, y + rowH).lineTo(right, y + rowH).lineWidth(0.4).strokeColor(BORDER).stroke();
    y += rowH;
    rowIdx++;
  }
  }

  // Pied de page numéroté, sur chaque page existante uniquement.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fillColor(MUTED).font('Helvetica').fontSize(7);
    doc.text(`${pdfSafe(s.pharmacy_name)} — ${pdfSafe(report.title)} — Document interne confidentiel`, left, pageH - 20, { width: usable - 80, lineBreak: false, ellipsis: true });
    doc.text(`Page ${i - range.start + 1} / ${range.count}`, right - 80, pageH - 20, { width: 80, align: 'right', lineBreak: false });
  }
  doc.flushPages();
  return pdfBuffer(doc);
}

/** Export Excel (.xlsx) avec mise en forme, formats numériques et gel des en-têtes. */
export async function exportReportXlsx(report: ReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PHARMACIE BELLAMIE';
  wb.created = new Date();
  const sheetName = report.title.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Rapport';
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: report.summary.length ? 8 + report.summary.length : 7 }] });
  const colCount = Math.max(1, report.columns.length);

  ws.mergeCells(1, 1, 1, colCount);
  const title = ws.getCell(1, 1);
  title.value = `PHARMACIE BELLAMIE — ${report.title}`;
  title.font = { bold: true, size: 14, color: { argb: 'FF0B3B34' } };
  ws.mergeCells(2, 1, 2, colCount);
  ws.getCell(2, 1).value = report.subtitle;
  ws.getCell(2, 1).font = { size: 10, color: { argb: 'FF64748B' } };
  ws.mergeCells(3, 1, 3, colCount);
  ws.getCell(3, 1).value = `Édité le ${nowFr()} — Montants en CDF`;
  ws.getCell(3, 1).font = { size: 9, color: { argb: 'FF64748B' } };

  let row = 5;
  for (const item of report.summary) {
    ws.getCell(row, 1).value = item.label;
    ws.getCell(row, 1).font = { bold: true, size: 10 };
    const valCell = ws.getCell(row, 2);
    valCell.value = typeof item.value === 'number' ? item.value : item.value;
    if (item.format === 'cdf') valCell.numFmt = '#,##0 "CDF"';
    else if (item.format === 'number') valCell.numFmt = '#,##0.##';
    valCell.font = { bold: true, color: { argb: 'FF0F766E' } };
    row++;
  }
  row += report.summary.length ? 1 : 1;

  const headerRow = ws.getRow(row);
  report.columns.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.label;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    cell.alignment = { vertical: 'middle', horizontal: colAlign(c), wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF0B3B34' } } };
  });
  headerRow.height = 24;
  row++;

  for (const r of report.rows) {
    const excelRow = ws.getRow(row);
    report.columns.forEach((c, i) => {
      const cell = excelRow.getCell(i + 1);
      const v = r[c.key];
      if (v === null || v === undefined) cell.value = '';
      else if (c.format === 'cdf' || c.format === 'number') {
        cell.value = Number(v);
        cell.numFmt = c.format === 'cdf' ? '#,##0 "CDF"' : '#,##0.##';
      } else cell.value = String(v);
      cell.alignment = { vertical: 'top', horizontal: colAlign(c), wrapText: true };
      cell.font = { size: 9 };
    });
    if (row % 2 === 0) {
      report.columns.forEach((_c, i) => {
        excelRow.getCell(i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F4' } };
      });
    }
    row++;
  }

  if (report.rows.length === 0) {
    ws.mergeCells(row, 1, row, colCount);
    ws.getCell(row, 1).value = report.empty_message ?? 'Aucune donnée sur la période.';
    ws.getCell(row, 1).font = { italic: true, color: { argb: 'FF64748B' } };
  }

  // Largeurs de colonnes
  report.columns.forEach((c, i) => {
    const maxLen = report.rows.slice(0, 200).reduce((m, r) => Math.max(m, displayValue(r[c.key], c).length), c.label.length);
    ws.getColumn(i + 1).width = Math.min(42, Math.max(10, maxLen + 3));
  });

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}
