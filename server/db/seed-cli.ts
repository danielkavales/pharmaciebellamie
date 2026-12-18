import { closeDb, getDb } from './db';
import { wipeAndSeed } from './seed';

console.log('Réinitialisation de la base de données PHARMACIE BELLAMIE...');
const started = Date.now();
wipeAndSeed();
const db = getDb();
const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
console.log('Base réinitialisée avec les données de démonstration :');
console.log(`  Utilisateurs : ${count('users')}`);
console.log(`  Produits : ${count('products')}  |  Lots : ${count('product_batches')}`);
console.log(`  Ventes : ${count('sales')}  |  Achats : ${count('purchases')}`);
console.log(`  Mouvements de stock : ${count('stock_movements')}`);
console.log(`  Dépenses : ${count('expenses')}  |  Notifications : ${count('notifications')}`);
console.log(`Terminé en ${((Date.now() - started) / 1000).toFixed(1)} s.`);
console.log('Comptes : admin / Admin@2026 — gerant / Gerant@2026 — caissier / Caisse@2026 — stock / Stock@2026 — comptable / Compta@2026');
closeDb();
