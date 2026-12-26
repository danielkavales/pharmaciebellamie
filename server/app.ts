import express, { type ErrorRequestHandler } from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from './config';
import { runWithTenant } from './db/db';
import { ApiError } from './utils/errors';
import { requireAuth, requirePermission } from './middleware/auth';
import authRouter from './routes/auth';
import dashboardRouter from './routes/dashboard';
import productsIoRouter from './routes/products-io';
import productsRouter from './routes/products';
import stockRouter from './routes/stock';
import purchasesRouter from './routes/purchases';
import suppliersRouter from './routes/suppliers';
import salesRouter, { listInvoicesHandler } from './routes/sales';
import reportsRouter from './routes/reports';
import financeRouter from './routes/finance';
import usersRouter, { auditRouter } from './routes/users';
import { backupsRouter, notificationsRouter, searchRouter, settingsRouter } from './routes/system';
import tenantsRouter from './routes/tenants';
import licenseRouter from './routes/license';
import { licenseGate } from './middleware/license';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));
  app.use(cookieParser());
  app.set('trust proxy', 1);
  // Contexte pharmacie (multi-tenant) a partir du cookie de session
  app.use((req, _res, next) => {
    const slug = req.cookies?.pb_tenant;
    runWithTenant(slug ? String(slug) : undefined, () => next());
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'PHARMACIE BELLAMIE', time: new Date().toISOString() });
  });

  // Authentification (public)
  app.use('/api/auth', authRouter);
  // Pharmacies (multi-tenant, public pour l'inscription)
  app.use('/api/tenants', tenantsRouter);

  // Licence du produit : accessible connecté, même essai terminé (pour saisir la clé)
  app.use('/api/license', licenseRouter);

  // Tant que l'essai de 30 jours est terminé sans licence valide, les routes métier sont bloquées.
  app.use('/api', licenseGate);

  // Routes protégées
  app.use('/api/dashboard', requireAuth, dashboardRouter);
  app.use('/api/products', requireAuth, productsIoRouter);
  app.use('/api/products', requireAuth, productsRouter);
  app.use('/api/stock', requireAuth, stockRouter);
  app.use('/api/purchases', requireAuth, purchasesRouter);
  app.use('/api/suppliers', requireAuth, suppliersRouter);
  app.use('/api/sales', requireAuth, salesRouter);
  app.get('/api/invoices', requireAuth, requirePermission('sales.view'), listInvoicesHandler);
  app.use('/api/reports', requireAuth, reportsRouter);
  app.use('/api', requireAuth, financeRouter);
  app.use('/api/users', requireAuth, usersRouter);
  app.use('/api/audit', requireAuth, auditRouter);
  app.use('/api/settings', requireAuth, settingsRouter);
  app.use('/api/backups', requireAuth, backupsRouter);
  app.use('/api/notifications', requireAuth, notificationsRouter);
  app.use('/api/search', requireAuth, searchRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Route API introuvable.', code: 'NOT_FOUND' });
  });

  // Interface web compilée (npm run build)
  const dist = path.join(PROJECT_ROOT, 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        try {
          const html = fs.readFileSync(path.join(dist, 'index.html'));
          res.type('html').send(html);
        } catch (e) {
          next(e);
        }
        return;
      }
      next();
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        app: 'PHARMACIE BELLAMIE',
        message: "L'interface web n'est pas encore compilée. Lancez « npm run build » puis « npm start », ou utilisez « npm run dev ».",
      });
    });
  }

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (res.headersSent) return;
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
      return;
    }
    if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Données JSON invalides.', code: 'BAD_JSON' });
      return;
    }
    const code = String((err as { code?: string })?.code ?? '');
    if (code.startsWith('SQLITE_CONSTRAINT')) {
      const map: Record<string, string> = {
        SQLITE_CONSTRAINT_UNIQUE: 'Cette valeur existe déjà (doublon interdit).',
        SQLITE_CONSTRAINT_FOREIGNKEY: 'Opération refusée : cet élément est lié à d’autres données.',
        SQLITE_CONSTRAINT_CHECK: 'Une contrainte de validité des données n’est pas respectée.',
        SQLITE_CONSTRAINT_NOTNULL: 'Un champ obligatoire est manquant.',
      };
      res.status(409).json({ error: map[code] ?? 'Contrainte de base de données non respectée.', code: 'DB_CONSTRAINT' });
      return;
    }
    if (code === 'SQLITE_BUSY') {
      res.status(503).json({ error: 'La base de données est occupée. Réessayez dans un instant.', code: 'DB_BUSY' });
      return;
    }
    console.error('[erreur serveur]', err);
    const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 500;
    res.status(status).json({ error: status === 413 ? 'Données trop volumineuses.' : 'Erreur interne du serveur. Consultez les journaux.', code: 'SERVER_ERROR' });
  };
  app.use(errorHandler);

  return app;
}
