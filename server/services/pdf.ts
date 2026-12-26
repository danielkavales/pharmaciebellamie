import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { paths, PAYMENT_LABELS } from '../config';
import { currentTenantSlug } from '../db/db';
import { getSetting, getSettingNumber, getSettings } from './settings';
import type { getSaleDetail } from './sales';

// La forme complète est garantie par getSaleDetail ; le type souple simplifie l'accès aux colonnes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SaleDetail = Record<string, any>;

const GREEN = '#0F766E';
const GREEN_DARK = '#0B3B34';
const INK = '#1F2A2A';
const MUTED = '#64748B';
const LIGHT = '#F1F5F4';
const BORDER = '#DCE5E2';

/** Nettoie le texte pour les polices PDF standard (WinAnsi). */
export function pdfSafe(input: unknown): string {
  return String(input ?? '')
    .replace(/[\u202F\u00A0\u2009\u2007]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[^\x00-\xFF]/g, '');
}

export function fmtMoney(n: number): string {
  const v = Math.round(Number(n) || 0);
  if (getSetting('currency', 'CDF') === 'USD') {
    const rate = getSettingNumber('exchange_rate_usd', 2800) || 2800;
    const usd = v / rate;
    return `${usd.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202F\u00A0]/g, ' ')} USD`;
  }
  return `${v.toLocaleString('fr-FR').replace(/[\u202F\u00A0]/g, ' ')} CDF`;
}

export function fmtNum(n: number): string {
  return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('fr-FR').replace(/[\u202F\u00A0]/g, ' ');
}

function fmtDate(local: string | null | undefined): string {
  if (!local) return '-';
  const [d, t] = local.split(' ');
  const [y, m, day] = (d || '').split('-');
  return `${day}/${m}/${y}${t ? ' ' + t.slice(0, 5) : ''}`;
}

function bufferToPromise(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/** Dessine le logo (croix pharmaceutique blanche dans un carré arrondi vert). */
function drawLogo(doc: PDFKit.PDFDocument, x: number, y: number, size: number): void {
  doc.save();
  doc.roundedRect(x, y, size, size, size * 0.24).fill(GREEN);
  const c = size * 0.5;
  const t = size * 0.14;
  const l = size * 0.30;
  doc.rect(x + c - t / 2, y + c - l, t, l * 2).fill('#FFFFFF');
  doc.rect(x + c - l, y + c - t / 2, l * 2, t).fill('#FFFFFF');
  doc.circle(x + size * 0.78, y + size * 0.22, size * 0.075).fill('#F59E0B');
  doc.restore();
}

function paymentLabel(sale: SaleDetail): string {
  const grouped = new Map<string, number>();
  for (const p of sale.payments as { method: string; amount: number }[]) {
    grouped.set(p.method, (grouped.get(p.method) ?? 0) + p.amount);
  }
  return [...grouped.entries()].map(([m, a]) => `${PAYMENT_LABELS[m] ?? m} : ${fmtMoney(a)}`).join('  |  ') || '-';
}

/** Facture A4 professionnelle. */
export async function generateInvoiceA4Buffer(sale: SaleDetail): Promise<Buffer> {
  const s = getSettings();
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Facture ${sale.invoice_number}`, Author: s.pharmacy_name } });
  const pageW = doc.page.width;
  const left = 40;
  const right = pageW - 40;
  const contentW = right - left;

  // Bandeau supérieur
  doc.rect(0, 0, pageW, 8).fill(GREEN);

  // En-tête : logo + coordonnées
  drawLogo(doc, left, 34, 54);
  doc.fillColor(GREEN_DARK).font('Helvetica-Bold').fontSize(18).text(pdfSafe(s.pharmacy_name), left + 66, 36, { width: 320 });
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(pdfSafe(s.pharmacy_slogan), left + 66, 58, { width: 320 });
  doc.font('Helvetica').fontSize(8.5).fillColor(INK);
  doc.text(pdfSafe(s.pharmacy_address), left + 66, 73, { width: 300 });
  doc.text(`Tel : ${pdfSafe(s.pharmacy_phone)}  |  ${pdfSafe(s.pharmacy_email)}`, left + 66, 85, { width: 320 });
  doc.fillColor(MUTED).fontSize(7.5).text(`RCCM : ${pdfSafe(s.pharmacy_rccm)}  |  ID NAT : ${pdfSafe(s.pharmacy_id_national)}`, left + 66, 97, { width: 340 });

  // Encadré facture
  const boxW = 190;
  const boxX = right - boxW;
  doc.roundedRect(boxX, 34, boxW, 74, 8).fill(GREEN_DARK);
  doc.fillColor('#A7F3D0').font('Helvetica-Bold').fontSize(8).text('FACTURE N°', boxX + 14, 44, { width: boxW - 28 });
  doc.fillColor('#FFFFFF').fontSize(13).text(pdfSafe(sale.invoice_number), boxX + 14, 55, { width: boxW - 28 });
  doc.fillColor('#D1FAE5').font('Helvetica').fontSize(8).text(`Date : ${fmtDate(sale.created_at)}`, boxX + 14, 76, { width: boxW - 28 });
  doc.text(`Vendeur : ${pdfSafe(sale.seller_name)}`, boxX + 14, 88, { width: boxW - 28 });

  // Bloc client
  let y = 132;
  doc.roundedRect(left, y, contentW, 56, 8).fill(LIGHT);
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text('CLIENT', left + 14, y + 10);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(sale.customer_name || 'Client de passage'), left + 14, y + 22, { width: 300 });
  doc.fillColor(INK).font('Helvetica').fontSize(9).text(
    sale.customer_phone ? `Téléphone : ${pdfSafe(sale.customer_phone)}` : 'Téléphone : non renseigné',
    left + 14,
    y + 37,
  );
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text('RÉFÉRENCE VENTE', left + contentW - 190, y + 10, { width: 176, align: 'right' });
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(pdfSafe(sale.reference), left + contentW - 190, y + 24, { width: 176, align: 'right' });

  // Tableau des articles
  y += 72;
  const cols = [
    { key: 'designation', label: 'DÉSIGNATION', x: left + 10, w: 250, align: 'left' as const },
    { key: 'qty', label: 'QTÉ', x: left + 268, w: 34, align: 'center' as const },
    { key: 'price', label: 'PRIX UNIT.', x: left + 308, w: 72, align: 'right' as const },
    { key: 'discount', label: 'REMISE', x: left + 386, w: 58, align: 'right' as const },
    { key: 'total', label: 'MONTANT', x: left + 450, w: 65, align: 'right' as const },
  ];

  const drawTableHead = () => {
    doc.roundedRect(left, y, contentW, 24, 4).fill(GREEN);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
    for (const c of cols) doc.text(c.label, c.x, y + 8, { width: c.w, align: c.align });
    y += 24;
  };
  drawTableHead();

  const items = sale.items as {
    product_name: string;
    batch_number: string | null;
    expiry_date: string | null;
    quantity: number;
    unit_price: number;
    price_currency: string | null;
    unit_price_fx: number;
    discount_share: number;
    line_total: number;
  }[];
  let rowIndex = 0;
  for (const it of items) {
    const sub = `Lot ${it.batch_number || '-'}  |  Exp. ${it.expiry_date ? fmtDate(it.expiry_date).slice(0, 10) : '-'}`;
    const rowH = 30;
    if (y + rowH > doc.page.height - 150) {
      doc.addPage();
      y = 50;
      drawTableHead();
    }
    if (rowIndex % 2 === 1) doc.rect(left, y, contentW, rowH).fill('#F8FAF9');
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text(pdfSafe(it.product_name), cols[0].x, y + 6, { width: cols[0].w, lineBreak: false, ellipsis: true });
    doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(pdfSafe(sub), cols[0].x, y + 17, { width: cols[0].w, lineBreak: false, ellipsis: true });
    const inUsd = it.price_currency === 'USD' && it.unit_price_fx > 0;
    doc.fillColor(INK).font('Helvetica').fontSize(8.5);
    doc.text(String(it.quantity), cols[1].x, y + 10, { width: cols[1].w, align: 'center' });
    doc.text(fmtNum(it.unit_price), cols[2].x, y + (inUsd ? 6 : 10), { width: cols[2].w, align: 'right' });
    if (inUsd) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(6.8).text(`(${fmtNum(it.unit_price_fx)} USD)`, cols[2].x, y + 17, { width: cols[2].w, align: 'right' });
      doc.fillColor(INK).font('Helvetica').fontSize(8.5);
    }
    doc.fillColor(it.discount_share > 0 ? '#B91C1C' : MUTED).text(it.discount_share > 0 ? `- ${fmtNum(it.discount_share)}` : '-', cols[3].x, y + 10, { width: cols[3].w, align: 'right' });
    doc.fillColor(INK).font('Helvetica-Bold').text(fmtNum(it.line_total), cols[4].x, y + 10, { width: cols[4].w, align: 'right' });
    doc.moveTo(left, y + rowH).lineTo(right, y + rowH).lineWidth(0.5).strokeColor(BORDER).stroke();
    y += rowH;
    rowIndex++;
  }

  // Totaux
  y += 12;
  if (y > doc.page.height - 190) {
    doc.addPage();
    y = 50;
  }
  const totalsX = right - 235;
  const totalsW = 235;
  const totalRow = (label: string, value: string, opts: { bold?: boolean; color?: string; size?: number } = {}) => {
    doc.fillColor(opts.bold ? INK : MUTED).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size ?? 9);
    doc.text(pdfSafe(label), totalsX, y, { width: 110, align: 'left' });
    doc.fillColor(opts.color ?? INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size ?? 9);
    doc.text(pdfSafe(value), totalsX + 110, y, { width: totalsW - 110, align: 'right' });
    y += (opts.size ?? 9) + 7;
  };
  totalRow('Sous-total', fmtMoney(sale.subtotal));
  if (sale.discount_amount > 0) {
    const dlabel = sale.discount_type === 'percent' ? `Remise (${sale.discount_value} %)` : 'Remise';
    totalRow(dlabel, `- ${fmtMoney(sale.discount_amount)}`, { color: '#B91C1C' });
  }
  doc.roundedRect(totalsX, y - 2, totalsW, 30, 6).fill(GREEN);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text('NET À PAYER', totalsX + 10, y + 7, { width: 100 });
  doc.font('Helvetica-Bold').fontSize(12).text(fmtMoney(sale.total), totalsX + 100, y + 6, { width: totalsW - 110, align: 'right' });
  y += 38;
  totalRow('Montant reçu', fmtMoney(sale.amount_received));
  totalRow('Monnaie rendue', fmtMoney(sale.change_due));
  y += 2;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text('MODE DE PAIEMENT', totalsX, y);
  doc.fillColor(INK).font('Helvetica').fontSize(8.5).text(pdfSafe(paymentLabel(sale)), totalsX, y + 11, { width: totalsW, align: 'left' });
  y += 34;

  // Statut / mentions
  if (sale.status === 'cancelled') {
    doc.fillColor('#B91C1C').font('Helvetica-Bold').fontSize(9).text(`VENTE ANNULÉE le ${fmtDate(sale.cancelled_at)} — Motif : ${pdfSafe(sale.cancel_reason)}`, left, y, { width: totalsX - left - 10 });
  } else {
    const notes = [
      sale.status === 'partially_returned' ? 'Retour partiel enregistré sur cette facture.' : '',
      sale.status === 'returned' ? 'Tous les articles de cette facture ont été retournés.' : '',
    ].filter(Boolean);
    doc.fillColor('#B45309').font('Helvetica-Bold').fontSize(8.5).text(pdfSafe(notes.join(' ')), left, y, { width: totalsX - left - 10 });
  }

  // Pied de page
  const footerY = doc.page.height - 78;
  doc.moveTo(left, footerY).lineTo(right, footerY).lineWidth(0.7).strokeColor(BORDER).stroke();
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(10).text(pdfSafe(s.invoice_footer), left, footerY + 10, { width: contentW, align: 'center' });
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(
    `${pdfSafe(s.pharmacy_name)} — ${pdfSafe(s.pharmacy_address)} — Tél : ${pdfSafe(s.pharmacy_phone)}`,
    left,
    footerY + 27,
    { width: contentW, align: 'center' },
  );
  doc.text('Facture archivée automatiquement — document généré par le logiciel de gestion PHARMACIE BELLAMIE', left, footerY + 39, {
    width: contentW,
    align: 'center',
  });

  return bufferToPromise(doc);
}

/** Ticket / facture pour imprimante thermique 80 mm. */
export async function generateInvoiceThermalBuffer(sale: SaleDetail): Promise<Buffer> {
  const s = getSettings();
  const items = sale.items as {
    product_name: string;
    batch_number: string | null;
    quantity: number;
    unit_price: number;
    price_currency: string | null;
    unit_price_fx: number;
    line_total: number;
  }[];
  const pageW = 226.77; // 80 mm
  const margin = 10;
  const w = pageW - margin * 2;
  const estimated = 250 + items.length * 30 + (sale.returns?.length ? 30 : 0);
  const doc = new PDFDocument({ size: [pageW, Math.max(500, estimated)], margin, autoFirstPage: true });
  let y = margin;

  drawLogo(doc, (pageW - 30) / 2, y, 30);
  y += 38;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(s.pharmacy_name), margin, y, { width: w, align: 'center' });
  y += 14;
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8);
  doc.text(pdfSafe(s.pharmacy_address), margin, y, { width: w, align: 'center' });
  y += 16;
  doc.text(`Tel : ${pdfSafe(s.pharmacy_phone)}`, margin, y, { width: w, align: 'center' });
  y += 12;
  doc.text(`RCCM : ${pdfSafe(s.pharmacy_rccm)}`, margin, y, { width: w, align: 'center' });
  y += 14;
  doc.moveTo(margin, y).lineTo(pageW - margin, y).dash(2, { space: 2 }).strokeColor(MUTED).lineWidth(0.6).stroke().undash();
  y += 8;

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text(`FACTURE ${pdfSafe(sale.invoice_number)}`, margin, y, { width: w, align: 'center' });
  y += 12;
  doc.font('Helvetica').fontSize(7.2).fillColor(MUTED);
  doc.text(`Date : ${fmtDate(sale.created_at)}`, margin, y, { width: w, align: 'center' });
  y += 10;
  doc.text(`Vendeur : ${pdfSafe(sale.seller_name)}`, margin, y, { width: w, align: 'center' });
  y += 10;
  doc.text(`Client : ${pdfSafe(sale.customer_name || 'Client de passage')}`, margin, y, { width: w, align: 'center' });
  y += 12;
  doc.moveTo(margin, y).lineTo(pageW - margin, y).dash(2, { space: 2 }).strokeColor(MUTED).stroke().undash();
  y += 8;

  // Articles
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(6.8).text('ARTICLE', margin, y);
  doc.text('TOTAL', margin, y, { width: w, align: 'right' });
  y += 11;
  for (const it of items) {
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.6).text(pdfSafe(it.product_name), margin, y, { width: w });
    y = doc.y + 1;
    doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(
      `${it.quantity} x ${fmtNum(it.unit_price)}${it.price_currency === 'USD' && it.unit_price_fx > 0 ? ` (${fmtNum(it.unit_price_fx)} USD)` : ''}${it.batch_number ? '  (Lot ' + pdfSafe(it.batch_number) + ')' : ''}`,
      margin,
      y,
      { width: w - 62 },
    );
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.6).text(fmtNum(it.line_total), pageW - margin - 62, y, { width: 62, align: 'right' });
    y = Math.max(doc.y, y + 9) + 3;
  }
  doc.moveTo(margin, y).lineTo(pageW - margin, y).dash(2, { space: 2 }).strokeColor(MUTED).stroke().undash();
  y += 6;

  const row = (label: string, value: string, bold = false) => {
    doc.fillColor(bold ? INK : MUTED).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9 : 7.8).text(pdfSafe(label), margin, y, { width: 85 });
    doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9.5 : 7.8).text(pdfSafe(value), margin, y, { width: w, align: 'right' });
    y += bold ? 15 : 12;
  };
  row('Sous-total', fmtMoney(sale.subtotal));
  if (sale.discount_amount > 0) row('Remise', `- ${fmtMoney(sale.discount_amount)}`);
  row('NET A PAYER', fmtMoney(sale.total), true);
  row('Recu', fmtMoney(sale.amount_received));
  row('Monnaie', fmtMoney(sale.change_due));
  y += 3;
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.2).text(`Paiement : ${pdfSafe(paymentLabel(sale))}`, margin, y, { width: w, align: 'center' });
  y = doc.y + 8;
  if (sale.status === 'cancelled') {
    doc.fillColor('#B91C1C').font('Helvetica-Bold').fontSize(7.5).text('*** VENTE ANNULEE ***', margin, y, { width: w, align: 'center' });
    y += 12;
  }
  doc.moveTo(margin, y).lineTo(pageW - margin, y).dash(2, { space: 2 }).strokeColor(MUTED).stroke().undash();
  y += 8;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(8).text(pdfSafe(s.invoice_footer), margin, y, { width: w, align: 'center' });
  y += 12;
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8).text('A bientot et bonne sante !', margin, y, { width: w, align: 'center' });

  return bufferToPromise(doc);
}

/** Génère et archive la facture A4 d'une vente. */
export async function archiveInvoicePdf(saleId: number): Promise<string> {
  const { getSaleDetail } = await import('./sales');
  const sale: SaleDetail = getSaleDetail(saleId);
  const buffer = await generateInvoiceA4Buffer(sale);
  const dir = paths(currentTenantSlug()).invoices;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sale.invoice_number}.pdf`);
  fs.writeFileSync(file, buffer);
  return file;
}

export function invoiceArchivePath(invoiceNumber: string): string {
  const safe = invoiceNumber.replace(/[^A-Za-z0-9_-]/g, '_');
  return path.join(paths(currentTenantSlug()).invoices, `${safe}.pdf`);
}

export async function getInvoicePdf(saleId: number, format: 'a4' | 'thermal'): Promise<{ buffer: Buffer; filename: string }> {
  const { getSaleDetail } = await import('./sales');
  const sale: SaleDetail = getSaleDetail(saleId);
  if (format === 'thermal') {
    return { buffer: await generateInvoiceThermalBuffer(sale), filename: `${sale.invoice_number}-80mm.pdf` };
  }
  const archived = invoiceArchivePath(sale.invoice_number);
  if (fs.existsSync(archived)) {
    return { buffer: fs.readFileSync(archived), filename: `${sale.invoice_number}.pdf` };
  }
  return { buffer: await generateInvoiceA4Buffer(sale), filename: `${sale.invoice_number}.pdf` };
}
