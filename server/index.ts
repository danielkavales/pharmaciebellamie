import { createApp } from './app';
import { PORT } from './config';
import { closeDb, getDb } from './db/db';
import { seedIfEmpty } from './db/seed';
import { maybeAutoBackup } from './services/backups';
import { ensureSettings } from './services/settings';

// Initialisation de la base : schéma, paramètres, rôles et données de démonstration
getDb();
ensureSettings();
const seededNow = seedIfEmpty();

const app = createApp();
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  PHARMACIE BELLAMIE — serveur prêt sur http://127.0.0.1:${PORT}`);
  console.log(`  Base de données : data/pharmacie.db${seededNow ? ' (initialisée avec les données de démonstration)' : ''}`);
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
