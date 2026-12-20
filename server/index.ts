import { createApp } from './app';
import { PORT } from './config';
import { closeDb, getDb } from './db/db';
import { seedIfEmpty } from './db/seed';
import { maybeAutoBackup } from './services/backups';
import { ensureSettings } from './services/settings';

// Données de démonstration : activées par défaut en développement/test, désactivées en production
// (sauf si PB_DEMO=1 / PB_NO_DEMO=0 est défini explicitement).
const demoMode =
  process.env.PB_NO_DEMO === '1' || process.env.PB_NO_DEMO === 'true'
    ? false
    : process.env.PB_DEMO === '1' || process.env.PB_DEMO === 'true'
      ? true
      : process.env.NODE_ENV !== 'production';

// Initialisation de la base : schéma, paramètres, rôles et (éventuellement) données de démonstration
getDb();
ensureSettings();
const seededNow = seedIfEmpty(demoMode);

const app = createApp();
const HOST = process.env.HOST || '127.0.0.1';
const server = app.listen(PORT, HOST, () => {
  console.log(`\n  PHARMACIE BELLAMIE — serveur prêt sur http://${HOST}:${PORT}`);
  console.log(`  Base de données : data/pharmacie.db${seededNow ? (demoMode ? ' (initialisée avec les données de démonstration)' : ' (initialisée en mode vierge)') : ''}`);
  console.log('  Compte administrateur par défaut : admin / Admin@2026 (à modifier après la première connexion)\n');
});

// Sauvegarde automatique : vérification au démarrage puis toutes les heures
const autoBackupTick = () => {
  maybeAutoBackup()
    .then((r) => {
      if (r.ran && r.reason !== 'failed') console.log(`[sauvegarde automatique] créée (id ${r.id})`);
    })
    .catch((err) => console.error('[sauvegarde automatique]', err));
};
setTimeout(autoBackupTick, 5000);
const backupTimer = setInterval(autoBackupTick, 60 * 60 * 1000);

function shutdown() {
  clearInterval(backupTimer);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
