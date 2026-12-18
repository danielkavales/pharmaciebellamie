import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';

/**
 * Tests d'intégration de l'API PHARMACIE BELLAMIE.
 * Une base SQLite temporaire et isolée est créée dans le dossier temporaire du système.
 */
let app: Express;
let admin: ReturnType<typeof request.agent>;
let cashier: ReturnType<typeof request.agent>;
let db: any;
let tmpDir: string;
let productId = 0;

const DAY = 86_400_000;
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kinshasa' }).format(new Date());
const addDays = (n: number) => new Date(Date.now() + n * DAY).toLocaleDateString('en-CA', { timeZone: 'Africa/Kinshasa' });

/** Stock total et stock vendable (lots non expirés) d'un produit, calculés depuis ses lots. */
async function stockOf() {
  const d = (await admin.get(`/api/products/${productId}`)).body;
  const today = todayISO();
  const batches = (d.batches ?? []) as { quantity_remaining: number; expiry_date: string }[];
  return {
    total: batches.reduce((s, b) => s + b.quantity_remaining, 0),
    sellable: batches.filter((b) => b.expiry_date >= today).reduce((s, b) => s + b.quantity_remaining, 0),
  };
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-test-'));
  process.env.NODE_ENV = 'test';
  process.env.PB_DATA_DIR = tmpDir;
  const config = await import('../server/config');
  config.ensureDataDirs();
  const seed = await import('../server/db/seed');
  seed.seedIfEmpty();
  const dbMod = await import('../server/db/db');
  db = dbMod.getDb();
  const appMod = await import('../server/app');
  app = appMod.createApp();
  admin = request.agent(app);
  cashier = request.agent(app);
}, 180_000);

afterAll(async () => {
  try {
    const dbMod = await import('../server/db/db');
    dbMod.closeDb();
  } catch { /* ignore */ }
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
});

describe('Santé, authentification et sécurité', () => {
  it('répond au contrôle de santé', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('refuse les routes protégées sans session', async () => {
    const res = await request(app).get('/api/products');
    expect(res.status).toBe(401);
  });

  it('refuse un mauvais mot de passe et trace la tentative', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Mauvais@2026' });
    expect(res.status).toBe(401);
    const logs = await admin.get('/api/audit/logins?success=0');
    expect(logs.status).toBe(401);
  });

  it('connecte l’administrateur et le caissier', async () => {
    const r1 = await admin.post('/api/auth/login').send({ username: 'admin', password: 'Admin@2026' });
    expect(r1.status).toBe(200);
    expect(r1.body.user.role_code).toBe('admin');
    const r2 = await cashier.post('/api/auth/login').send({ username: 'caissier', password: 'Caisse@2026' });
    expect(r2.status).toBe(200);
    expect(r2.body.user.role_code).toBe('cashier');
  });

  it('refuse l’accès aux utilisateurs pour un caissier (403)', async () => {
    const res = await cashier.get('/api/users');
    expect(res.status).toBe(403);
  });
});

describe('Produits et stock FEFO', () => {
  it('crée un produit avec un lot initial', async () => {
    const res = await admin.post('/api/products').send({
      name: 'Essai Clinique ZX9 123 mg', dci: 'Substance Essai ZX9', dosage: '123 mg', form: 'Gélule', sale_price: 2000, purchase_price: 1000, min_stock: 3,
      initial_batch: { batch_number: 'LOT-TEST-1', expiry_date: addDays(400), quantity: 10 },
    });
    expect(res.status).toBe(201);
    productId = res.body.id;
    expect(productId).toBeGreaterThan(0);
    const detail = await admin.get(`/api/products/${productId}`);
    expect(detail.status).toBe(200);
    const s = await stockOf();
    expect(s.total).toBe(10);
    expect(s.sellable).toBe(10);
  });

  it('refuse un doublon de produit sans confirmation', async () => {
    const res = await admin.post('/api/products').send({ name: 'Essai Clinique ZX9 123 mg', sale_price: 2000, purchase_price: 1000 });
    expect([400, 409]).toContain(res.status);
  });

  it('refuse une vente avec stock insuffisant', async () => {
    const res = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 11 }], payments: [{ method: 'cash', amount: 22000 }] });
    expect(res.status).toBe(409);
    expect((await stockOf()).total).toBe(10);
  });
});

describe('Ventes, factures, remises et annulations', () => {
  let saleId = 0;
  let saleRef = '';
  let saleTotal = 0;

  it('enregistre une vente en espèces et archive la facture PDF', async () => {
    const res = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 4 }], payments: [{ method: 'cash', amount: 8000 }], discount_type: 'none', discount_value: 0 });
    expect(res.status).toBe(201);
    saleId = res.body.id; saleRef = res.body.reference; saleTotal = res.body.total;
    expect(saleTotal).toBe(8000);
    expect(saleRef).toMatch(/^VTE-\d{8}-\d{4}$/);
    const pdf = await admin.get(`/api/sales/${saleId}/invoice.pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(String(pdf.headers['content-type'])).toContain('application/pdf');
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await stockOf()).sellable).toBe(6);
  });

  it('ne vend jamais un lot expiré et l’ignore dans le FEFO', async () => {
    const now = `${todayISO()} 10:00:00`;
    db.prepare(
      'INSERT INTO product_batches (product_id, batch_number, expiry_date, quantity_received, quantity_remaining, purchase_price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(productId, 'LOT-EXPIRE', addDays(-5), 5, 5, 1000, now);
    const tooMany = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 7 }], payments: [{ method: 'cash', amount: 14000 }] });
    expect(tooMany.status).toBe(409);
    const ok = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    expect(ok.status).toBe(201);
    const expired = db.prepare("SELECT quantity_remaining FROM product_batches WHERE batch_number = 'LOT-EXPIRE'").get() as { quantity_remaining: number };
    expect(expired.quantity_remaining).toBe(5);
    const after = await stockOf();
    expect(after.total).toBe(5 + 5);
    expect(after.sellable).toBe(5);
  });

  it('génère des références de vente uniques', async () => {
    const a = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    const b = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    expect(a.status).toBe(201); expect(b.status).toBe(201);
    expect(a.body.reference).not.toBe(b.body.reference);
  });

  it('plafonne la remise du caissier à 10 % et autorise l’administrateur sans plafond', async () => {
    const over = await cashier.post('/api/sales').send({ items: [{ product_id: productId, quantity: 1 }], payments: [{ method: 'cash', amount: 1600 }], discount_type: 'percent', discount_value: 20 });
    expect([400, 403, 409]).toContain(over.status);
    const within = await cashier.post('/api/sales').send({ items: [{ product_id: productId, quantity: 1 }], payments: [{ method: 'cash', amount: 1800 }], discount_type: 'percent', discount_value: 10 });
    expect(within.status).toBe(201);
    expect(within.body.total).toBe(1800);
    expect(within.body.discount_amount).toBe(200);
    const adminUnlimited = await admin.post('/api/sales').send({ items: [{ product_id: productId, quantity: 1 }], payments: [{ method: 'cash', amount: 1200 }], discount_type: 'percent', discount_value: 40 });
    expect(adminUnlimited.status).toBe(201);
    expect(adminUnlimited.body.total).toBe(1200);
  });

  it('exige un motif pour annuler et restaure le stock', async () => {
    const before = (await stockOf()).sellable;
    const noReason = await admin.post(`/api/sales/${saleId}/cancel`).send({});
    expect(noReason.status).toBe(400);
    const ok = await admin.post(`/api/sales/${saleId}/cancel`).send({ reason: 'Erreur de saisie du client (test)' });
    expect(ok.status).toBe(200);
    const after = (await stockOf()).sellable;
    expect(after).toBe(before + 4);
    const detail = await admin.get(`/api/sales/${saleId}`);
    expect(detail.body.status).toBe('cancelled');
  });

  it('refuse une deuxième annulation de la même vente', async () => {
    const res = await admin.post(`/api/sales/${saleId}/cancel`).send({ reason: 'Nouvelle tentative' });
    expect(res.status).toBe(409);
  });
});

describe('Rapports, sauvegardes et intégrité', () => {
  it('génère les rapports ventes et stock sans erreur', async () => {
    const sales = await admin.get('/api/reports/sales');
    expect(sales.status).toBe(200);
    expect(Array.isArray(sales.body.rows)).toBe(true);
    const stock = await admin.get('/api/reports/stock-current');
    expect(stock.status).toBe(200);
    expect(stock.body.columns.length).toBeGreaterThan(2);
  });

  it('exporte un rapport en PDF et en Excel', async () => {
    const pdf = await admin.get('/api/reports/sales/export?format=pdf').buffer(true);
    expect(pdf.status).toBe(200);
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await admin.get('/api/reports/sales/export?format=xlsx').buffer(true);
    expect(xlsx.status).toBe(200);
    expect(String(xlsx.headers['content-type'])).toContain('spreadsheetml');
  });

  it('crée une sauvegarde et vérifie l’intégrité de la base', async () => {
    const created = await admin.post('/api/backups').send({ note: 'Sauvegarde de test' });
    expect(created.status).toBe(201);
    const list = await admin.get('/api/backups');
    expect(list.status).toBe(200);
    expect(list.body.items.some((b: any) => b.id === created.body.id && b.status === 'success')).toBe(true);
    const integrity = await admin.get('/api/backups/integrity');
    expect(integrity.status).toBe(200);
    expect(integrity.body.ok).toBe(true);
  });
});
