# PHARMACIE BELLAMIE — Gestion pharmaceutique

Application **web** complète de gestion d'officine : ventes au comptoir (POS) avec lots **FEFO**, factures PDF archivées, produits et catégories, stocks et inventaires physiques, commandes fournisseurs et réceptions, fournisseurs et dettes, caisse et dépenses, rapports PDF/Excel, utilisateurs/rôles/permissions, notifications, journal d'audit et sauvegardes.

- **Devise** : franc congolais (CDF), montants stockés en entiers.
- **Langue** : français. **Dates** : JJ/MM/AAAA. **Fuseau** : Africa/Kinshasa.
- **Interface** : React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + Recharts.
- **Serveur** : Express 5 + SQLite (`better-sqlite3`), PDF (`pdfkit`), Excel (`exceljs`).

## Démarrage rapide (Windows)

### Installation (version finale)

Lancez **`Pharmacie-Bellamie-Setup.exe`** (installateur Windows, aucune connaissance technique requise) :

1. L'installation se fait pour l'utilisateur courant (aucun droit administrateur demandé) et crée deux raccourcis (Bureau et menu Démarrer) :
   - **Pharmacie Bellamie** — mode production (base vierge dans `data/`).
   - **Pharmacie Bellamie (Formation)** — mode formation (données de démonstration dans `data-demo/`, isolées de la production, port 3002).
2. Cliquez sur l'icône : l'application démarre **sans fenêtre de terminal** et s'ouvre dans votre navigateur (production : <http://127.0.0.1:3001>, formation : <http://127.0.0.1:3002>). Un journal technique est écrit dans `logs/`.
3. **Aucune perte de données** : une mise à jour ou une réinstallation arrête l'application, remplace uniquement les fichiers du programme et conserve `data/`, `data-demo/` et `logs/`. La base `data/pharmacie.db` est copiée dans `data/pre-upgrade-backups/` avant chaque mise à jour. La désinstallation conserve les données et indique leur emplacement.
4. Le compte par défaut est `admin` / `Admin@2026` (à changer après la première connexion).

Pour les développeurs, les lanceurs en ligne de commande restent disponibles :

- **`PHARMACIE-BELLAMIE.bat`** — mode production (base vierge dans `data/`).
- **`PHARMACIE-BELLAMIE-DEMO.bat`** — mode formation (données de démonstration dans `data-demo/`, port 3002).

1. Double-cliquez sur le lanceur correspondant à votre usage (installe les dépendances et compile si nécessaire, démarre le serveur et ouvre le navigateur).
2. Connectez-vous avec un compte de démonstration :

| Rôle | Identifiant | Mot de passe |
|---|---|---|
| Administrateur | `admin` | `Admin@2026` |
| Gérant | `gerant` | `Gerant@2026` |
| Caissier | `caissier` | `Caisse@2026` |
| Gestionnaire de stock | `stock` | `Stock@2026` |
| Comptable | `comptable` | `Compta@2026` |

> Le lanceur de production démarre en mode vierge (compte `admin` uniquement). Le lanceur de formation démarre en mode démonstration (comptes `admin`, `gerant`, `caissier`, `stock`, `comptable` et données de démonstration).
>
> **Modifiez les mots de passe avant toute utilisation réelle.**
>
> Pour réinitialiser la base de formation : lancez `npm run seed` (démo) ou `npm run seed:clean` (vierge). Les deux bases (production `data/` et formation `data-demo/`) sont indépendantes.

### Ligne de commande

```bash
npm install          # dépendances
npm run build        # vérifie les types et compile l'interface dans dist/
npm start            # démarre le serveur sur http://127.0.0.1:3001 (sert l'interface compilée)
npm run dev          # mode développement (API 3001 + Vite 5173 avec proxy /api)
npm run seed         # RÉINITIALISE la base et les factures avec les données de démonstration
npm run seed:clean   # RÉINITIALISE la base en mode VIERGE (rôles + compte admin uniquement, sans démo)
npm test             # 17 tests d'intégration API (base temporaire isolée)
npm run typecheck    # vérifie les types frontend et serveur
```

## Comptes rendus / fonctionnalités clés

- **Ventes (POS)** : panier, remise (plafonnée par paramètre sauf permission illimitée), paiements espèces / Mobile Money / carte / virement / mixte, rendu de monnaie, blocage si stock vendable insuffisant, **vente impossible sur lot expiré**, facture A4 et ticket 80 mm, archivage PDF automatique.
- **Ventes & retours** : historique filtrable, détail, annulation avec motif obligatoire (jamais de suppression), retours partiels ou totaux avec remboursement et remise en stock optionnelle.
- **Produits** : catalogue, alerte de doublons (nom ou DCI + dosage + forme), lot initial, catégories, import/export CSV.
- **Stocks** : lots et péremptions, alertes rupture / stock faible / expiration, entrées manuelles, ajustements et pertes tracés, mouvements, inventaires physiques avec clôture et ajustement des écarts.
- **Achats** : commandes brouillon/envoyée, envoi, annulation motivée, réceptions totales ou partielles avec création de lots, paiements fournisseurs, dettes.
- **Caisse & dépenses** : ouverture/clôture avec comptage physique et écart, alimentations/retraits, dépenses ; les ventes espèces, remboursements, dépenses et paiements fournisseurs en espèces alimentent la caisse ouverte.
- **Rapports** : 22 rapports (ventes, marges, encaissements, annulations, retours, achats, dettes, stocks, mouvements, inventaire, financier), export PDF paysage et Excel.
- **Administration** : utilisateurs, rôles, permissions personnalisables, réinitialisation de mot de passe, journal d'activité et historique des connexions, paramètres, sauvegardes (manuelles/automatiques, vérifiées SHA-256, restauration contrôlée), intégrité de la base.

## Arborescence

```
server/            API Express (config, db, services, routes, middleware, utils)
server/db/schema.sql   schéma SQL complet (source de vérité)
server/db/seed.ts      rôles, permissions, paramètres, données de démonstration
src/               interface React (Layout, pages, composants, client API)
tests/app.test.ts  tests d'intégration (vitest + supertest)
docs/MANUEL_UTILISATION.md      guide utilisateur par rôle
docs/DOCUMENTATION_TECHNIQUE.md architecture, modèle de données, API, sécurité
data/              base SQLite pharmacie.db, factures/ (PDF archivés), backups/
dist/              interface compilée servie par Express
PHARMACIE-BELLAMIE.bat         lanceur Windows — mode production (base vierge)
PHARMACIE-BELLAMIE-DEMO.bat    lanceur Windows — mode formation (base de démonstration, port 3002)
Pharmacie-Bellamie-Setup.exe   installateur Windows (raccourcis Bureau et menu Démarrer)
installer/                     sources de l'installateur (Inno Setup, lanceur C#, icône) et README de construction
```

## Documentation

- [Manuel d'utilisation](docs/MANUEL_UTILISATION.md)
- [Documentation technique](docs/DOCUMENTATION_TECHNIQUE.md)

## Remarques

- Le projet initialement envisagé en JavaFX a été réalisé en **application web** à la demande : accès par navigateur, aucun JAR. Un installateur Windows autonome (`Pharmacie-Bellamie-Setup.exe`, Node.js embarqué) est également fourni, avec le lanceur `PHARMACIE-BELLAMIE.bat`.
- Sauvegardes : `data/backups/` (créées automatiquement au démarrage puis toutes les heures selon la fréquence configurée, et manuellement depuis l'application).
- Les montants sont des entiers de CDF ; aucune virgule flottante n'est utilisée pour les calculs monétaires.

## Hébergement en ligne et multi-pharmacies

L'application peut être hébergée en ligne pour plusieurs pharmacies distinctes.
Chaque pharmacie dispose de son propre code et de son propre espace de données (base SQLite isolée).

- Créer une pharmacie : page `/register` ou `POST /api/tenants/register`.
- Connexion : saisir le code pharmacie (champ « Code pharmacie ») avec le nom d'utilisateur et le mot de passe.
- Guide complet (serveur, domaine, HTTPS, sauvegardes, mise à jour) : [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md).

Déploiement en ligne avec HTTPS automatique (Caddy) :

```bash
cp .env.example .env    # définir DOMAIN=...
docker compose -f docker-compose.prod.yml up -d --build
```

Les données sont stockées dans le volume Docker `pharmacie-data` (`/app/data/tenants/{code}/`).
Pour un test local sans HTTPS : `docker compose up -d --build` puis `http://localhost:3001`.

## Auteur

**Daniel Kavale** — développeur de PHARMACIE BELLAMIE
- Téléphone : +243 972 050 606
- E-mail : danielkavales@gmail.com
