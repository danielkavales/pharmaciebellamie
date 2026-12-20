import fs from 'node:fs';
import { paths } from '../config';
import { currentTenantSlug } from '../db/db';
import { closeDb, getDb, reopenDb } from './db';
import { PERMISSIONS, ROLES } from '../security/permissions';
import { hashPassword, type SessionUser } from '../security/auth';
import { ensureSettings } from '../services/settings';
import { syncSystemAlerts } from '../services/notifications';
import { createSale } from '../services/sales';
import { addDays, nowLocal, todayLocal } from '../utils/time';

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Crée les permissions et rôles manquants (idempotent). */
export function seedRolesAndPermissions(): void {
  const db = getDb();
  const now = nowLocal();
  const insPerm = db.prepare('INSERT OR IGNORE INTO permissions (code, label, module) VALUES (?, ?, ?)');
  const insRole = db.prepare('INSERT OR IGNORE INTO roles (code, name, description) VALUES (?, ?, ?)');
  const tx = db.transaction(() => {
    for (const p of PERMISSIONS) insPerm.run(p.code, p.label, p.module);
    for (const r of ROLES) {
      insRole.run(r.code, r.name, r.description);
      const role = db.prepare('SELECT id FROM roles WHERE code = ?').get(r.code) as { id: number };
      const insRp = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, (SELECT id FROM permissions WHERE code = ?))');
      for (const code of r.permissions) insRp.run(role.id, code);
    }
  });
  tx();
  void now;
}

interface ProductDef {
  code: string;
  name: string;
  dci: string;
  cat: string;
  form: string;
  dosage: string;
  unit: string;
  lab: string;
  country: string;
  buy: number;
  sell: number;
  min: number;
  sup: number | null;
  desc: string;
  qty: number; // stock cible pour les produits hors ventes simulées
  months: number;
  pop: number;
  pool: boolean;
}

const PRODUCTS: ProductDef[] = [
  { code: 'PAR-500', name: 'Paracétamol 500 mg', dci: 'Paracétamol', cat: 'Antalgiques & antipyrétiques', form: 'Comprimé', dosage: '500 mg', unit: 'Plaquette de 10', lab: 'Pharmalab', country: 'France', buy: 900, sell: 1500, min: 20, sup: 0, desc: 'Antalgique et antipyrétique de première intention.', qty: 0, months: 18, pop: 5, pool: true },
  { code: 'AMX-500', name: 'Amoxicilline 500 mg', dci: 'Amoxicilline', cat: 'Antibiotiques', form: 'Gélule', dosage: '500 mg', unit: 'Boîte de 16', lab: 'Zenpharma', country: 'Inde', buy: 4200, sell: 6500, min: 15, sup: 1, desc: 'Antibiotique de la famille des pénicillines.', qty: 0, months: 15, pop: 4, pool: true },
  { code: 'ART-20120', name: 'Coartém 20/120 mg', dci: 'Artéméther + Lunéfantrine', cat: 'Antipaludiques', form: 'Comprimé', dosage: '20/120 mg', unit: 'Boîte de 6', lab: 'Novartis', country: 'Suisse', buy: 4800, sell: 7500, min: 15, sup: 3, desc: 'Traitement du paludisme simple à Plasmodium falciparum.', qty: 0, months: 20, pop: 5, pool: true },
  { code: 'IBU-400', name: 'Ibuprofène 400 mg', dci: 'Ibuprofène', cat: 'Anti-inflammatoires', form: 'Comprimé', dosage: '400 mg', unit: 'Plaquette de 10', lab: 'Pharmalab', country: 'France', buy: 1200, sell: 2000, min: 20, sup: 0, desc: 'Anti-inflammatoire non stéroïdien.', qty: 0, months: 16, pop: 3, pool: true },
  { code: 'PAR-1G', name: 'Paracétamol 1 g effervescent', dci: 'Paracétamol', cat: 'Antalgiques & antipyrétiques', form: 'Comprimé effervescent', dosage: '1 g', unit: 'Boîte de 8', lab: 'Kin Pharma', country: 'RD Congo', buy: 1800, sell: 3000, min: 12, sup: 2, desc: 'Forme effervescente pour douleurs intenses.', qty: 0, months: 12, pop: 2, pool: true },
  { code: 'AMX-CLA', name: 'Augmentin 500/62,5 mg', dci: 'Amoxicilline + Acide clavulanique', cat: 'Antibiotiques', form: 'Comprimé', dosage: '500/62,5 mg', unit: 'Boîte de 12', lab: 'GSK', country: 'Royaume-Uni', buy: 9500, sell: 14000, min: 10, sup: 3, desc: 'Antibiotique à large spectre.', qty: 0, months: 14, pop: 2, pool: true },
  { code: 'AZI-500', name: 'Azithromycine 500 mg', dci: 'Azithromycine', cat: 'Antibiotiques', form: 'Comprimé', dosage: '500 mg', unit: 'Boîte de 3', lab: 'Zenpharma', country: 'Inde', buy: 3800, sell: 6000, min: 10, sup: 1, desc: 'Antibiotique macrolide en prise courte.', qty: 0, months: 18, pop: 2, pool: true },
  { code: 'CIP-500', name: 'Ciprofloxacine 500 mg', dci: 'Ciprofloxacine', cat: 'Antibiotiques', form: 'Comprimé', dosage: '500 mg', unit: 'Boîte de 10', lab: 'Kin Pharma', country: 'RD Congo', buy: 3500, sell: 5500, min: 10, sup: 2, desc: 'Fluoroquinolone utilisée dans les infections urinaires.', qty: 0, months: 17, pop: 1, pool: true },
  { code: 'MTQ-250', name: 'Métronidazole 250 mg', dci: 'Métronidazole', cat: 'Antibiotiques', form: 'Comprimé', dosage: '250 mg', unit: 'Plaquette de 20', lab: 'Pharmalab', country: 'France', buy: 1500, sell: 2500, min: 15, sup: 0, desc: 'Anti-infectieux actif sur les anaérobies et parasites.', qty: 0, months: 22, pop: 1, pool: true },
  { code: 'ASQ-100', name: 'Artésunate 100 mg', dci: 'Artésunate', cat: 'Antipaludiques', form: 'Comprimé', dosage: '100 mg', unit: 'Boîte de 6', lab: 'Congo Medical', country: 'RD Congo', buy: 4200, sell: 6500, min: 12, sup: 4, desc: 'Dérivé de l’artémisinine pour le paludisme.', qty: 0, months: 13, pop: 3, pool: true },
  { code: 'QN-300', name: 'Quinine 300 mg', dci: 'Quinine', cat: 'Antipaludiques', form: 'Comprimé', dosage: '300 mg', unit: 'Boîte de 20', lab: 'Kin Pharma', country: 'RD Congo', buy: 4500, sell: 7000, min: 10, sup: 2, desc: 'Antipaludique utilisé dans les formes résistantes.', qty: 0, months: 19, pop: 1, pool: true },
  { code: 'DIC-50', name: 'Diclofénac 50 mg', dci: 'Diclofénac', cat: 'Anti-inflammatoires', form: 'Comprimé', dosage: '50 mg', unit: 'Plaquette de 10', lab: 'Pharmalab', country: 'France', buy: 1000, sell: 1800, min: 20, sup: 0, desc: 'Anti-inflammatoire et antalgique.', qty: 0, months: 21, pop: 2, pool: true },
  { code: 'DIC-GEL', name: 'Diclofénac gel 1 %', dci: 'Diclofénac', cat: 'Anti-inflammatoires', form: 'Gel', dosage: '1 %', unit: 'Tube de 50 g', lab: 'Zenpharma', country: 'Inde', buy: 3200, sell: 5000, min: 8, sup: 1, desc: 'Application locale contre les douleurs musculaires.', qty: 0, months: 15, pop: 1, pool: true },
  { code: 'AML-5', name: 'Amlodipine 5 mg', dci: 'Amlodipine', cat: 'Cardiovasculaires', form: 'Comprimé', dosage: '5 mg', unit: 'Boîte de 30', lab: 'Zenpharma', country: 'Inde', buy: 2800, sell: 4500, min: 15, sup: 1, desc: 'Inhibiteur calcique pour l’hypertension artérielle.', qty: 0, months: 23, pop: 3, pool: true },
  { code: 'LOS-50', name: 'Losartan 50 mg', dci: 'Losartan', cat: 'Cardiovasculaires', form: 'Comprimé', dosage: '50 mg', unit: 'Boîte de 30', lab: 'Pharmalab', country: 'France', buy: 4500, sell: 7000, min: 10, sup: 0, desc: 'Sartan utilisé dans l’hypertension et l’insuffisance cardiaque.', qty: 0, months: 20, pop: 2, pool: true },
  { code: 'ATE-50', name: 'Aténolol 50 mg', dci: 'Aténolol', cat: 'Cardiovasculaires', form: 'Comprimé', dosage: '50 mg', unit: 'Boîte de 28', lab: 'Kin Pharma', country: 'RD Congo', buy: 3000, sell: 4800, min: 10, sup: 2, desc: 'Bêtabloquant cardio-sélectif.', qty: 0, months: 16, pop: 1, pool: true },
  { code: 'MET-500', name: 'Metformine 500 mg', dci: 'Metformine', cat: 'Diabète', form: 'Comprimé', dosage: '500 mg', unit: 'Boîte de 30', lab: 'Zenpharma', country: 'Inde', buy: 3200, sell: 5000, min: 15, sup: 1, desc: 'Antidiabétique oral de première intention (DT2).', qty: 0, months: 24, pop: 2, pool: true },
  { code: 'GLI-5', name: 'Glibenclamide 5 mg', dci: 'Glibenclamide', cat: 'Diabète', form: 'Comprimé', dosage: '5 mg', unit: 'Boîte de 30', lab: 'Congo Medical', country: 'RD Congo', buy: 2500, sell: 4000, min: 10, sup: 4, desc: 'Sulfamide hypoglycémiant.', qty: 0, months: 18, pop: 1, pool: true },
  { code: 'INS-LAN', name: 'Insuline Lantus 100 UI/mL', dci: 'Insuline glargine', cat: 'Diabète', form: 'Solution injectable', dosage: '100 UI/mL', unit: 'Flacon de 10 mL', lab: 'Sanofi', country: 'France', buy: 28000, sell: 38000, min: 8, sup: 3, desc: 'Insuline basale à action prolongée. À conserver entre 2 et 8 °C.', qty: 3, months: 10, pop: 0, pool: false },
  { code: 'OMP-20', name: 'Oméprazole 20 mg', dci: 'Oméprazole', cat: 'Digestif', form: 'Gélule', dosage: '20 mg', unit: 'Boîte de 14', lab: 'Zenpharma', country: 'Inde', buy: 2400, sell: 4000, min: 15, sup: 1, desc: 'Inhibiteur de la pompe à protons.', qty: 0, months: 21, pop: 3, pool: true },
  { code: 'MTP-10', name: 'Métoclopramide 10 mg', dci: 'Métoclopramide', cat: 'Digestif', form: 'Comprimé', dosage: '10 mg', unit: 'Plaquette de 10', lab: 'Pharmalab', country: 'France', buy: 1100, sell: 2000, min: 15, sup: 0, desc: 'Antiémétique et prokinétique.', qty: 0, months: 19, pop: 1, pool: true },
  { code: 'SRO-01', name: 'Sels de réhydratation orale (SRO)', dci: 'Sels de réhydratation', cat: 'Digestif', form: 'Poudre', dosage: '20,5 g', unit: 'Sachet', lab: 'Kin Pharma', country: 'RD Congo', buy: 450, sell: 900, min: 30, sup: 2, desc: 'Prévention et traitement de la déshydratation.', qty: 0, months: 26, pop: 3, pool: true },
  { code: 'SAL-100', name: 'Salbutamol spray 100 µg', dci: 'Salbutamol', cat: 'Respiratoire', form: 'Aérosol', dosage: '100 µg/dose', unit: 'Inhalateur 200 doses', lab: 'GSK', country: 'Royaume-Uni', buy: 6500, sell: 9500, min: 8, sup: 3, desc: 'Bronchodilatateur de secours dans l’asthme.', qty: 2, months: 11, pop: 0, pool: false },
  { code: 'AMB-SIR', name: 'Ambroxol sirop 15 mg/5 mL', dci: 'Ambroxol', cat: 'Respiratoire', form: 'Sirop', dosage: '15 mg/5 mL', unit: 'Flacon de 100 mL', lab: 'Congo Medical', country: 'RD Congo', buy: 3200, sell: 5000, min: 10, sup: 4, desc: 'Fluidifiant bronchique.', qty: 0, months: 14, pop: 2, pool: true },
  { code: 'PAR-SIR', name: 'Paracétamol sirop 120 mg/5 mL', dci: 'Paracétamol', cat: 'Antalgiques & antipyrétiques', form: 'Sirop', dosage: '120 mg/5 mL', unit: 'Flacon de 60 mL', lab: 'Pharmalab', country: 'France', buy: 1900, sell: 3200, min: 15, sup: 0, desc: 'Antalgique pédiatrique.', qty: 0, months: 16, pop: 2, pool: true },
  { code: 'VIT-C', name: 'Vitamine C 500 mg', dci: 'Acide ascorbique', cat: 'Vitamines & compléments', form: 'Comprimé effervescent', dosage: '500 mg', unit: 'Tube de 20', lab: 'Zenpharma', country: 'Inde', buy: 2500, sell: 4200, min: 10, sup: 1, desc: 'Complément vitaminique.', qty: 0, months: 22, pop: 2, pool: true },
  { code: 'FER-B12', name: 'Fer + Vitamine B12', dci: 'Sulfate ferreux + Cyanocobalamine', cat: 'Vitamines & compléments', form: 'Comprimé', dosage: '200 mg / 100 µg', unit: 'Boîte de 30', lab: 'Kin Pharma', country: 'RD Congo', buy: 3500, sell: 5500, min: 10, sup: 2, desc: 'Traitement de l’anémie ferriprive.', qty: 0, months: 20, pop: 2, pool: true },
  { code: 'CET-10', name: 'Cétirizine 10 mg', dci: 'Cétirizine', cat: 'Antihistaminiques', form: 'Comprimé', dosage: '10 mg', unit: 'Plaquette de 10', lab: 'Pharmalab', country: 'France', buy: 1300, sell: 2200, min: 15, sup: 0, desc: 'Antihistaminique H1 de deuxième génération.', qty: 0, months: 23, pop: 2, pool: true },
  { code: 'BET-CR', name: 'Bétaméthasone crème 0,1 %', dci: 'Bétaméthasone', cat: 'Dermatologie', form: 'Crème', dosage: '0,1 %', unit: 'Tube de 15 g', lab: 'Congo Medical', country: 'RD Congo', buy: 2200, sell: 3800, min: 8, sup: 4, desc: 'Corticoïde topique.', qty: 0, months: 17, pop: 1, pool: true },
  { code: 'CLT-1', name: 'Clotrimazole crème 1 %', dci: 'Clotrimazole', cat: 'Dermatologie', form: 'Crème', dosage: '1 %', unit: 'Tube de 20 g', lab: 'Zenpharma', country: 'Inde', buy: 2600, sell: 4200, min: 8, sup: 1, desc: 'Antifongique local.', qty: 0, months: 19, pop: 1, pool: true },
  { code: 'DIO-3G', name: 'Diosmectite 3 g', dci: 'Diosmectite', cat: 'Digestif', form: 'Poudre', dosage: '3 g', unit: 'Boîte de 30 sachets', lab: 'Zenpharma', country: 'Inde', buy: 4800, sell: 7500, min: 8, sup: 1, desc: 'Antidiarrhéique adsorbant.', qty: 0, months: 18, pop: 1, pool: true },
  { code: 'BAN-10', name: 'Bande de gaze stérile 10 cm', dci: '—', cat: 'Soins & pansements', form: 'Pansement', dosage: '10 cm x 4 m', unit: 'Rouleau', lab: 'Kin Medical', country: 'RD Congo', buy: 1200, sell: 2200, min: 20, sup: 0, desc: 'Pansement stérile pour soins courants.', qty: 0, months: 30, pop: 1, pool: true },
  { code: 'ALC-70', name: 'Alcool éthylique 70°', dci: 'Éthanol', cat: 'Soins & pansements', form: 'Solution', dosage: '70 %', unit: 'Flacon de 250 mL', lab: 'Kin Medical', country: 'RD Congo', buy: 1500, sell: 2800, min: 15, sup: 0, desc: 'Antiseptique pour usage externe.', qty: 0, months: 24, pop: 1, pool: true },
  { code: 'SER-SAL', name: 'Sérum physiologique 0,9 %', dci: 'Chlorure de sodium', cat: 'Soins & pansements', form: 'Solution', dosage: '0,9 %', unit: 'Boîte de 20 unidoses', lab: 'Kin Medical', country: 'RD Congo', buy: 2200, sell: 3800, min: 15, sup: 0, desc: 'Solution isotonique pour lavage et soins.', qty: 0, months: 25, pop: 2, pool: true },
  { code: 'ADR-1', name: 'Adrénaline 1 mg/mL', dci: 'Épinéphrine', cat: 'Urgences', form: 'Solution injectable', dosage: '1 mg/mL', unit: 'Boîte de 5 ampoules', lab: 'Sanofi', country: 'France', buy: 4500, sell: 7500, min: 6, sup: null, desc: 'Traitement d’urgence du choc anaphylactique.', qty: 0, months: 14, pop: 0, pool: false },
];

const CATEGORIES = [
  'Antalgiques & antipyrétiques', 'Antibiotiques', 'Antipaludiques', 'Anti-inflammatoires', 'Cardiovasculaires',
  'Diabète', 'Digestif', 'Respiratoire', 'Vitamines & compléments', 'Dermatologie', 'Antihistaminiques', 'Soins & pansements', 'Urgences',
];

const SUPPLIERS = [
  { name: 'Pharmatel Distribution', contact: 'M. Alain Tshimanga', phone: '+243 81 555 0101', email: 'commandes@pharmatel.cd', address: '12, Avenue du Port, Gombe, Kinshasa', tax: 'CD/KIN/RCCM/12-B-0345' },
  { name: 'Zenith Pharma RDC', contact: 'Mme Nadine Ekofo', phone: '+243 82 555 0202', email: 'ventes@zenithpharma.cd', address: '45, Boulevard Lumumba, Limete, Kinshasa', tax: 'CD/KIN/RCCM/14-B-0781' },
  { name: 'Kin Médical Supply', contact: 'M. Serge Lukusa', phone: '+243 89 555 0303', email: 'info@kinmedical.cd', address: '8, Rue de la Santé, Kintambo, Kinshasa', tax: 'CD/KIN/RCCM/11-B-0210' },
  { name: 'Afrique Médicaments SARL', contact: 'M. Ibrahim Diallo', phone: '+243 97 555 0404', email: 'contact@afriquemedicaments.cd', address: '27, Avenue Kasa-Vubu, Kasa-Vubu, Kinshasa', tax: 'CD/KIN/RCCM/16-B-1102' },
  { name: 'Congo Medical Import', contact: 'Mme Chantal Mbuyi', phone: '+243 81 555 0505', email: 'achats@congomedical.cd', address: '5, Avenue de l’Université, Gombe, Kinshasa', tax: 'CD/KIN/RCCM/13-B-0654' },
];

const CUSTOMERS = [
  ['Marie Kanku', '+243 81 234 5678'], ['Jean Mukendi', '+243 82 345 6789'], ['Alice Tshibangu', '+243 89 456 7890'],
  ['Paul Ilunga', '+243 97 567 8901'], ['Grâce Nsimba', '+243 81 678 9012'], ['David Lukusa', '+243 82 789 0123'],
  ['Esther Mbuyi', '+243 89 890 1234'], ['Fiston Kalala', '+243 97 901 2345'],
];

export function seedIfEmpty(demo = true): boolean {
  const db = getDb();
  ensureSettings();
  seedRolesAndPermissions();
  const existing = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  if (existing > 0) return false;

  const today = todayLocal();
  const now = nowLocal();
  const rnd = mulberry32(20261218);
  const pickup = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];

  // ------------------------- Utilisateurs -----------------------------
  const roleId = (code: string) => (db.prepare('SELECT id FROM roles WHERE code = ?').get(code) as { id: number }).id;
  const userDefs = demo
    ? [
        { username: 'admin', name: 'Administrateur Système', role: 'admin', pwd: 'Admin@2026', email: 'admin@pharmaciebellamie.cd', phone: '+243 970 000 001' },
        { username: 'gerant', name: 'Josué Kabasele', role: 'manager', pwd: 'Gerant@2026', email: 'gerant@pharmaciebellamie.cd', phone: '+243 970 000 002' },
        { username: 'caissier', name: 'Sarah Ilunga', role: 'cashier', pwd: 'Caisse@2026', email: 'caisse@pharmaciebellamie.cd', phone: '+243 970 000 003' },
        { username: 'stock', name: 'Patrick Mwamba', role: 'stock_manager', pwd: 'Stock@2026', email: 'stock@pharmaciebellamie.cd', phone: '+243 970 000 004' },
        { username: 'comptable', name: 'Béatrice Nzuzi', role: 'accountant', pwd: 'Compta@2026', email: 'compta@pharmaciebellamie.cd', phone: '+243 970 000 005' },
      ]
    : [{ username: 'admin', name: 'Administrateur Système', role: 'admin', pwd: 'Admin@2026', email: 'admin@pharmaciebellamie.cd', phone: '+243 970 000 001' }];
  const insUser = db.prepare(
    'INSERT INTO users (username, full_name, email, phone, password_hash, role_id, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
  );
  const userIds: Record<string, number> = {};
  for (const u of userDefs) userIds[u.role] = Number(insUser.run(u.username, u.name, u.email, u.phone, hashPassword(u.pwd), roleId(u.role), now, now).lastInsertRowid);
  const adminId = userIds.admin;

  if (!demo) {
    db.prepare('INSERT INTO activity_logs (user_id, username, action, module, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      adminId, 'admin', 'Initialisation de l’application', 'Administration', 'Base de données initialisée en mode vierge (sans données de démonstration).', now,
    );
    syncSystemAlerts();
    return true;
  }

  // ------------------------- Catégories & fournisseurs ----------------
  const catIds: Record<string, number> = {};
  const insCat = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)');
  for (const c of CATEGORIES) catIds[c] = Number(insCat.run(c, now).lastInsertRowid);

  const supIds: number[] = [];
  const insSup = db.prepare('INSERT INTO suppliers (name, contact_name, address, phone, email, tax_id, notes, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)');
  for (const s of SUPPLIERS) supIds.push(Number(insSup.run(s.name, s.contact, s.address, s.phone, s.email, s.tax, 'Fournisseur agréé — produits pharmaceutiques.', now, now).lastInsertRowid));

  // ------------------------- Produits, achats reçus et lots -----------
  const orderDate = addDays(today, -200);
  const recvDate = addDays(today, -195);
  const compactOrder = orderDate.replace(/-/g, '');
  const compactRecv = recvDate.replace(/-/g, '');
  const insProduct = db.prepare(
    `INSERT INTO products (code, name, dci, category_id, form, dosage, packaging_unit, manufacturer, country, purchase_price, sale_price, min_stock, supplier_id, description, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  );
  const insBatch = db.prepare(
    `INSERT INTO product_batches (product_id, batch_number, manufacture_date, expiry_date, quantity_received, quantity_remaining, purchase_price, supplier_id, purchase_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insPurchaseItem = db.prepare('INSERT INTO purchase_items (purchase_id, product_id, quantity_ordered, quantity_received, unit_cost, subtotal) VALUES (?, ?, ?, ?, ?, ?)');
  const insReceipt = db.prepare('INSERT INTO purchase_receipts (purchase_id, receipt_number, received_by, received_at, notes) VALUES (?, ?, ?, ?, ?)');
  const insReceiptItem = db.prepare(
    'INSERT INTO purchase_receipt_items (receipt_id, purchase_item_id, product_id, batch_id, batch_number, expiry_date, manufacture_date, quantity, unit_cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const insMove = db.prepare(
    `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
     VALUES (?, ?, 'purchase', ?, ?, ?, 'purchase_receipt', ?, ?, ?)`,
  );

  const productIds: Record<string, number> = {};
  const pool: { id: number; name: string; price: number; pop: number }[] = [];

  const seedAll = db.transaction(() => {
    // Regrouper les produits par fournisseur
    const bySupplier = new Map<number, ProductDef[]>();
    for (const p of PRODUCTS) {
      if (p.sup === null) continue;
      if (!bySupplier.has(p.sup)) bySupplier.set(p.sup, []);
      bySupplier.get(p.sup)!.push(p);
    }
    const stockTargets = new Map<string, number>();
    for (const p of PRODUCTS) {
      if (!p.pool) stockTargets.set(p.code, p.qty);
      else stockTargets.set(p.code, 190 + Math.floor(rnd() * 130) + (p.pop >= 4 ? 70 : 0));
    }

    let supCounter = 0;
    for (const [supIdx, defs] of [...bySupplier.entries()].sort((a, b) => a[0] - b[0])) {
      supCounter++;
      const total = defs.reduce((s, p) => s + stockTargets.get(p.code)! * p.buy, 0);
      const purchaseRef = `CMD-${compactOrder}-${String(supCounter).padStart(4, '0')}`;
      const puInfo = db
        .prepare(
          `INSERT INTO purchases (reference, supplier_id, status, order_date, expected_date, notes, total_amount, amount_paid, created_by, created_at, updated_at, received_at)
           VALUES (?, ?, 'received', ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        )
        .run(purchaseRef, supIds[supIdx], orderDate, addDays(orderDate, 5), 'Commande initiale — constitution du stock de la pharmacie.', total, userIds.stock_manager, `${orderDate} 09:00:00`, `${recvDate} 10:30:00`, `${recvDate} 10:30:00`);
      const purchaseId = Number(puInfo.lastInsertRowid);
      const rcInfo = db.prepare('INSERT INTO purchase_receipts (purchase_id, receipt_number, received_by, received_at, notes) VALUES (?, ?, ?, ?, ?)').run(
        purchaseId, `REC-${compactRecv}-${String(supCounter).padStart(4, '0')}`, userIds.stock_manager, `${recvDate} 10:30:00`, 'Réception conforme au bon de commande.',
      );
      const receiptId = Number(rcInfo.lastInsertRowid);

      for (const p of defs) {
        const catId = catIds[p.cat];
        const productId = Number(
          insProduct.run(p.code, p.name, p.dci === '—' ? null : p.dci, catId, p.form, p.dosage, p.unit, p.lab, p.country, p.buy, p.sell, p.min, supIds[p.sup as number], p.desc, `${orderDate} 08:00:00`, `${recvDate} 11:00:00`).lastInsertRowid,
        );
        productIds[p.code] = productId;
        if (p.pool) pool.push({ id: productId, name: p.name, price: p.sell, pop: p.pop });

        const qty = stockTargets.get(p.code)!;
        const expiry = addDays(today, p.months * 30);
        const mfg = addDays(today, p.months * 30 - 730);
        const lot = `L${String(2400 + supCounter * 10 + defs.indexOf(p)).padStart(4, '0')}`;
        const batchId = Number(insBatch.run(productId, lot, mfg < today ? mfg : addDays(today, -120), expiry, qty, qty, p.buy, supIds[supIdx], purchaseId, `${recvDate} 10:30:00`).lastInsertRowid);
        const piInfo = insPurchaseItem.run(purchaseId, productId, qty, qty, p.buy, qty * p.buy);
        insReceiptItem.run(receiptId, Number(piInfo.lastInsertRowid), productId, batchId, lot, expiry, mfg < today ? mfg : addDays(today, -120), qty, p.buy);
        insMove.run(productId, batchId, qty, p.buy, `Réception REC-${compactRecv}-${String(supCounter).padStart(4, '0')} — commande ${purchaseRef}`, receiptId, userIds.stock_manager, `${recvDate} 10:30:00`);
      }

      // Paiement fournisseur (total ou partiel selon le fournisseur)
      let paid = total;
      if (supIdx === 1) paid = Math.max(0, total - 450000);
      if (supIdx === 3) paid = Math.max(0, total - 275000);
      if (paid > 0) {
        db.prepare(
          'INSERT INTO supplier_payments (supplier_id, purchase_id, amount, payment_method, reference, payment_date, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(supIds[supIdx], purchaseId, paid, 'bank_transfer', `VIR-${compactRecv}-${supCounter}`, recvDate, paid === total ? 'Règlement intégral de la commande initiale.' : 'Règlement partiel — solde à échoir.', userIds.accountant, `${recvDate} 15:00:00`);
        db.prepare('UPDATE purchases SET amount_paid = ? WHERE id = ?').run(paid, purchaseId);
      }
    }

    // Produit en rupture (aucun lot)
    for (const p of PRODUCTS.filter((x) => x.sup === null)) {
      productIds[p.code] = Number(
        insProduct.run(p.code, p.name, p.dci === '—' ? null : p.dci, catIds[p.cat], p.form, p.dosage, p.unit, p.lab, p.country, p.buy, p.sell, p.min, supIds[3], p.desc, `${addDays(today, -90)} 08:00:00`, now).lastInsertRowid,
      );
    }

    // Commandes en attente (dont une en retard)
    const pendingOrders = [
      { supIdx: 1, days: -4, expected: 6, lines: [{ code: 'AMX-500', qty: 40 }, { code: 'AZI-500', qty: 30 }, { code: 'OMP-20', qty: 50 }] },
      { supIdx: 4, days: -9, expected: -2, lines: [{ code: 'AMB-SIR', qty: 30 }, { code: 'BET-CR', qty: 25 }] },
    ];
    for (const o of pendingOrders) {
      const od = addDays(today, o.days);
      const ref = `CMD-${od.replace(/-/g, '')}-0001`;
      const lines = o.lines.map((l) => ({ ...l, def: PRODUCTS.find((p) => p.code === l.code)! }));
      const amount = lines.reduce((s, l) => s + l.qty * l.def.buy, 0);
      const info = db
        .prepare(
          `INSERT INTO purchases (reference, supplier_id, status, order_date, expected_date, notes, total_amount, amount_paid, created_by, created_at, updated_at)
           VALUES (?, ?, 'ordered', ?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(ref, supIds[o.supIdx], od, addDays(today, o.expected), 'Commande de réapprovisionnement envoyée au fournisseur.', amount, userIds.stock_manager, `${od} 11:00:00`, `${od} 11:00:00`);
      for (const l of lines) insPurchaseItem.run(Number(info.lastInsertRowid), productIds[l.code], l.qty, 0, l.def.buy, l.qty * l.def.buy);
    }
  });
  seedAll();

  // ------------------------- Ventes simulées (180 jours) --------------
  const sellers: SessionUser[] = [
    { id: userIds.cashier, username: 'caissier', full_name: 'Sarah Ilunga', role_id: roleId('cashier'), role_code: 'cashier', role_name: 'Caissier', permissions: [] },
    { id: userIds.manager, username: 'gerant', full_name: 'Josué Kabasele', role_id: roleId('manager'), role_code: 'manager', role_name: 'Gérant', permissions: [] },
    { id: adminId, username: 'admin', full_name: 'Administrateur Système', role_id: roleId('admin'), role_code: 'admin', role_name: 'Administrateur', permissions: [] },
  ];
  const weightedPool: { id: number; price: number; pop: number }[] = [];
  for (const p of pool) for (let i = 0; i < Math.max(1, p.pop); i++) weightedPool.push(p);

  const pickProducts = (count: number) => {
    const picked: { id: number; price: number }[] = [];
    let guard = 0;
    while (picked.length < count && guard < 60) {
      guard++;
      const c = pickup(weightedPool);
      if (!picked.some((x) => x.id === c.id)) picked.push({ id: c.id, price: c.price });
    }
    return picked;
  };

  for (let offset = 179; offset >= 0; offset--) {
    const date = addDays(today, -offset);
    const dow = new Date(date + 'T00:00:00Z').getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    let salesCount = 2 + Math.floor(rnd() * 3) + (isWeekend ? 1 + Math.floor(rnd() * 2) : 0);
    if (offset === 0) salesCount = 3 + Math.floor(rnd() * 3);
    for (let s = 0; s < salesCount; s++) {
      const seller = pickup(sellers);
      const lineCount = 1 + Math.floor(rnd() * 3);
      const chosen = pickProducts(lineCount);
      const items = chosen.map((c) => ({ product_id: c.id, quantity: c.price >= 14000 ? 1 : 1 + Math.floor(rnd() * 3) }));
      const subtotal = chosen.reduce((sum, c, i) => sum + c.price * items[i].quantity, 0);

      // Remise occasionnelle (5 % ou 10 %)
      let discountType: 'percent' | 'amount' = 'amount';
      let discountValue = 0;
      let discountAmount = 0;
      const dr = rnd();
      if (dr < 0.08) { discountType = 'percent'; discountValue = 5; discountAmount = Math.round(subtotal * 5 / 100); }
      else if (dr < 0.11) { discountType = 'percent'; discountValue = 10; discountAmount = Math.round(subtotal * 10 / 100); }
      const total = subtotal - discountAmount;
      if (total <= 0) continue;

      // Paiement
      const pr = rnd();
      let payments: { method: 'cash' | 'mobile_money' | 'bank_transfer' | 'card'; amount: number; reference?: string }[];
      let cashReceived: number | undefined;
      if (pr < 0.55) {
        payments = [{ method: 'cash', amount: total }];
        cashReceived = Math.ceil(total / 1000) * 1000;
      } else if (pr < 0.83) {
        payments = [{ method: 'mobile_money', amount: total, reference: `MOMO-${Math.floor(100000 + rnd() * 899999)}` }];
      } else if (pr < 0.90) {
        payments = [{ method: 'card', amount: total, reference: `CB-${Math.floor(100000 + rnd() * 899999)}` }];
      } else if (pr < 0.95) {
        payments = [{ method: 'bank_transfer', amount: total, reference: `VIR-${Math.floor(100000 + rnd() * 899999)}` }];
      } else {
        const cashPart = Math.max(500, Math.ceil((total * 0.6) / 500) * 500);
        if (cashPart >= total) {
          payments = [{ method: 'cash', amount: total }];
          cashReceived = Math.ceil(total / 1000) * 1000;
        } else {
          payments = [
            { method: 'cash', amount: cashPart },
            { method: 'mobile_money', amount: total - cashPart, reference: `MOMO-${Math.floor(100000 + rnd() * 899999)}` },
          ];
          cashReceived = Math.ceil(cashPart / 1000) * 1000;
        }
      }

      let customerName: string | null = null;
      let customerPhone: string | null = null;
      if (rnd() < 0.3) {
        const c = pickup(CUSTOMERS);
        customerName = c[0];
        customerPhone = c[1];
      }
      const hour = offset === 0 ? 8 + Math.floor(rnd() * 9) : 8 + Math.floor(rnd() * 11);
      const minute = Math.floor(rnd() * 60);
      const at = `${date} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
      try {
        createSale(
          { customer_name: customerName, customer_phone: customerPhone, items, discount_type: discountType, discount_value: discountValue, payments, cash_received: cashReceived },
          seller,
          100,
          null,
          at,
        );
      } catch {
        // Stock insuffisant sur un produit : vente de démonstration ignorée
      }
    }
  }

  // ------------------------- Lots proches de l'expiration / expirés ---
  const extraBatches: { code: string; days: number; qty: number; reason: string; createdAt: string }[] = [
    { code: 'PAR-500', days: 28, qty: 18, reason: 'Reliquat de lot — contrôle de péremption', createdAt: `${addDays(today, -6)} 09:15:00` },
    { code: 'ART-20120', days: 45, qty: 12, reason: 'Reliquat de lot — contrôle de péremption', createdAt: `${addDays(today, -4)} 10:00:00` },
    { code: 'OMP-20', days: 62, qty: 16, reason: 'Reliquat de lot — contrôle de péremption', createdAt: `${addDays(today, -3)} 11:20:00` },
    { code: 'AMB-SIR', days: 80, qty: 9, reason: 'Reliquat de lot — contrôle de péremption', createdAt: `${addDays(today, -2)} 14:40:00` },
    { code: 'PAR-500', days: -18, qty: 8, reason: 'Lot ancien expiré — retiré de la vente, à détruire', createdAt: `${addDays(today, -210)} 09:00:00` },
    { code: 'AMX-500', days: -42, qty: 6, reason: 'Lot ancien expiré — retiré de la vente, à détruire', createdAt: `${addDays(today, -215)} 09:00:00` },
  ];
  const expiryDays = Number((db.prepare("SELECT value FROM application_settings WHERE key = 'expiry_alert_days'").get() as { value?: string } | undefined)?.value ?? 90);
  void expiryDays;
  let ebIndex = 0;
  for (const b of extraBatches) {
    ebIndex++;
    const pid = productIds[b.code];
    const def = PRODUCTS.find((p) => p.code === b.code)!;
    const expiry = addDays(today, b.days);
    const lot = `LOT-${b.days < 0 ? 'EXP' : 'PROX'}-${String(ebIndex).padStart(2, '0')}`;
    const info = db
      .prepare(
        `INSERT INTO product_batches (product_id, batch_number, manufacture_date, expiry_date, quantity_received, quantity_remaining, purchase_price, supplier_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(pid, lot, addDays(expiry, -730), expiry, b.qty, b.qty, def.buy, supIds[def.sup as number], b.createdAt);
    const batchId = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'entry', ?, ?, ?, 'batch', ?, ?, ?)`,
    ).run(pid, batchId, b.qty, def.buy, b.reason, batchId, userIds.stock_manager, b.createdAt);
  }

  // ------------------------- Dépenses ----------------------------------
  const expenses: [number, string, string, number, string][] = [
    [0, 'Loyer', 'Loyer mensuel du local — Avenue du Commerce', 650000, 'bank_transfer'],
    [-1, 'Salaires', 'Salaires du personnel (acompte)', 450000, 'cash'],
    [-3, 'Électricité', 'Facture SNEL — novembre', 185000, 'bank_transfer'],
    [-6, 'Eau', 'Facture REGIDESO', 42000, 'cash'],
    [-9, 'Transport', 'Frais de transport approvisionnement', 65000, 'cash'],
    [-12, 'Communication', 'Forfait internet et téléphone', 55000, 'mobile_money'],
    [-16, 'Entretien', 'Nettoyage et désinfection des locaux', 38000, 'cash'],
    [-21, 'Salaires', 'Salaires du personnel', 900000, 'bank_transfer'],
    [-27, 'Loyer', 'Loyer mensuel du local', 650000, 'bank_transfer'],
    [-33, 'Taxes et impôts', 'Impôt forfaitaire mensuel', 120000, 'bank_transfer'],
    [-41, 'Divers', 'Fournitures de bureau et papeterie', 47000, 'cash'],
    [-52, 'Assurance', 'Prime d’assurance responsabilité civile', 95000, 'bank_transfer'],
  ];
  const insExp = db.prepare(
    'INSERT INTO expenses (reference, category, description, amount, expense_date, payment_method, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  let eIdx = 0;
  for (const [off, cat, desc, amount, method] of expenses) {
    eIdx++;
    const d = addDays(today, off);
    insExp.run(`DEP-${d.replace(/-/g, '')}-${String(eIdx).padStart(4, '0')}`, cat, desc, amount, d, method, adminId, `${d} 16:00:00`);
  }

  // ------------------------- Caisse ouverte pour le caissier -----------
  const crRef = `CAI-${today.replace(/-/g, '')}-0001`;
  db.prepare("INSERT INTO cash_registers (reference, user_id, opened_at, opening_balance, status, notes) VALUES (?, ?, ?, ?, 'open', ?)").run(
    crRef, userIds.cashier, `${today} 07:45:00`, 50000, 'Fonds de caisse pour la journée.',
  );

  db.prepare('INSERT INTO activity_logs (user_id, username, action, module, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    adminId, 'admin', 'Initialisation de l’application', 'Administration', 'Base de données initialisée avec les rôles, le catalogue et un jeu de données de démonstration.', now,
  );
  syncSystemAlerts();
  return true;
}

/** Réinitialise complètement la base. Par défaut recharge les données de démonstration ; passer false pour un mode vierge. */
export function wipeAndSeed(demo = true): boolean {
  closeDb();
  const p = paths(currentTenantSlug());
  for (const f of [p.db, `${p.db}-wal`, `${p.db}-shm`]) {
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
  if (fs.existsSync(p.invoices)) {
    for (const f of fs.readdirSync(p.invoices)) fs.rmSync(`${p.invoices}/${f}`, { force: true });
  }
  reopenDb();
  return seedIfEmpty(demo);
}
