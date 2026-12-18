import { closeDb, getDb } from './db';
import { wipeAndSeed } from './seed';

const clean = process.argv.includes('--clean') || process.argv.includes('--no-demo');
console.log(clean
  ? 'Réinitialisation de la base de données PHARMACIE BELLAMIE (mode vierge, sans données de démonstration)...'
  : 'Réinitialisation de la base de données PHARMACIE BELLAMIE...');
const started = Date.now();
wipeAndSeed(!clean);
const db = getDb();
const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
console.log(clean ? 'Base réinitialisée en mode vierge :' : 'Base réinitialisée avec les données de démonstration :');
console.log(`  Utilisateurs : ${count('users')}`);
console.log(`  Produits : ${count('products')}  |  Lots : ${count('product_batches')}`);
console.log(`  Ventes : ${count('sales')}  |  Achats : ${count('purchases')}`);
console.log(`  Mouvements de stock : ${count('stock_movements')}`);
console.log(`  Dépenses : ${count('expenses')}  |  Notifications : ${count('notifications')}`);
console.log(`Terminé en ${((Date.now() - started) / 1000).toFixed(1)} s.`);
if (!clean) console.log('Comptes : admin / Admin@2026 — gerant / Gerant@2026 — caissier / Caisse@2026 — stock / Stock@2026 — comptable / Compta@2026');
else console.log('Compte : admin / Admin@2026 (à modifier après la première connexion)');
closeDb();