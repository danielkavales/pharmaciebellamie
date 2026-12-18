# Documentation technique — PHARMACIE BELLAMIE

## 1. Vue d'ensemble

Application web monolithique servie par un seul processus Node.js :

- **Frontend** : React 19, React Router 7, TypeScript, Tailwind CSS v4, Recharts, lucide-react. Compilé par Vite 8 dans `dist/` (fichiers statiques servis par Express, repli SPA sur `index.html` pour toute route non `/api`).
- **Backend** : Express 5 en TypeScript, exécuté par `tsx` (`npm start` → `server/index.ts`), API JSON sous `/api`.
- **Base de données** : SQLite via `better-sqlite3` (mode WAL, clés étrangères activées), fichier `data/pharmacie.db`.
- **Documents** : factures PDF (`pdfkit`, A4 et ticket 80 mm) archivées dans `data/invoices/` ; exports de rapports PDF/Excel (`pdfkit`, `exceljs`) ; sauvegardes dans `data/backups/`.
- **Tests** : `vitest` + `supertest` (`tests/app.test.ts`), base temporaire isolée.

Choix de conception : le projet demandé initialement en JavaFX a été livré en **application web** sur demande explicite (« Application web »). Aucun binaire natif n'est produit ; le lanceur Windows est `PHARMACIE-BELLAMIE.bat`.

## 2. Arborescence

```
server/
  index.ts              point d'entrée : init DB, seed, écoute 127.0.0.1:3001, sauvegarde auto
  app.ts                createApp() : routes /api, statique dist/, gestion d'erreurs
  config.ts             PROJECT_ROOT, dataDir()/paths(), PORT, libellés paiements, catégories dépenses
  db/
    schema.sql          schéma complet (tables, index, vue v_product_stock)
    db.ts               singleton getDb(), closeDb(), reopenDb(), restoreDbFromFile()
    seed.ts / seed-cli  rôles + permissions + paramètres (idempotent) ; données de démonstration
  middleware/auth.ts    sessions par cookie, requireAuth, requirePermission, hasPermission
  security/             permissions.ts (30 codes), passwords (scrypt), politique de mot de passe
  services/
    products.ts         normalisation, validation, doublons, code auto, statut de stock
    sales.ts            createSale (FEFO, paiements, remises), getSaleDetail, createReturn, cancelSale
    purchases.ts        commandes, envoi, annulation, réception (création de lots), paiements
    stock.ts (routes)   lots, mouvements, ajustements, entrées, inventaires
    pdf.ts              facture A4 / ticket 80 mm, archivage et régénération
    report-export.ts    export PDF paysage + XLSX
    reports.ts          22 rapports + catalogue (REPORT_CATALOG)
    dashboard.ts        indicateurs et séries
    notifications.ts    synchronisation des alertes (clés de déduplication) + notifications d'événements
    backups.ts          sauvegarde (API backup SQLite), SHA-256, vérification, restauration, rétention
    settings.ts         paramètres applicatifs (lecture/écriture typées)
    activity.ts         journal d'activité (logFromRequest)
  routes/               auth, dashboard, sales, products, products-io, stock, purchases, suppliers,
                        finance, reports, users (+ audit), system (settings, backups, notifications, search)
src/
  main.tsx, App.tsx     providers (thème, toasts, auth) et routes protégées par permission
  lib.tsx               client API, formatage CDF/nombres/dates, hooks et composants UI
  Layout.tsx            navigation filtrée, recherche globale, notifications, mot de passe
  pages/                Login, Dashboard, POS, Sales (+ InvoicesPage), Products, Stock, Purchases
                        (+ SuppliersPage), Cash, Reports, Admin (UsersPage, SettingsPage)
tests/app.test.ts       tests d'intégration API
data/                   pharmacie.db, invoices/, backups/
```

## 3. Configuration

| Élément | Valeur |
|---|---|
| Écoute | `127.0.0.1:3001` (`PORT` valide et > 0 accepté, sinon 3001) |
| Dossier de données | `PB_DATA_DIR` si défini, sinon `<racine projet>/data` (indépendant du répertoire courant) |
| Mode test | `NODE_ENV=test` |
| Devise | `CDF` |

Tous les chemins (base, factures, sauvegardes, `dist/`) sont résolus depuis `PROJECT_ROOT` (`server/config.ts`), ce qui rend le serveur indépendant du répertoire de lancement.

## 4. Modèle de données (`server/db/schema.sql`)

- **Sécurité & organisation** : `roles`, `permissions`, `role_permissions`, `users`, `user_permissions`, `sessions`, `login_history`, `activity_logs`, `application_settings`.
- **Catalogue** : `categories`, `suppliers`, `products` (code unique, prix entiers, seuil `min_stock`, `active`), `product_batches` (n° de lot, fabrication, expiration, `quantity_received`, `quantity_remaining`, prix d'achat, fournisseur, commande d'origine ; unicité produit + lot + expiration), vue `v_product_stock`.
- **Achats** : `purchases` (statuts `draft`, `ordered`, `partially_received`, `received`, `cancelled`), `purchase_items`, `purchase_receipts`, `purchase_receipt_items`, `supplier_payments`.
- **Ventes** : `customers`, `sales` (référence unique `VTE-AAAAMMJJ-NNNN`, statuts `completed`, `partially_returned`, `returned`, `cancelled`, remises, totaux), `sale_items` (lot, quantité, prix, coût), `payments`, `returns` (`RET-…`), `return_items`.
- **Stock** : `stock_movements` (type, quantité signée, coût unitaire, lot, motif, utilisateur, référence), `stock_adjustments` (`AJU-…`), `inventories` (`INV-…`), `inventory_items`.
- **Finance** : `expenses` (`DEP-…`), `cash_registers` (`CAI-AAAAMMJJ-NNNN`), `cash_movements`.
- **Système** : `notifications` (clé de déduplication), `backups`.

Conventions : montants en **entiers CDF** (aucun flottant monétaire) ; horodatages locaux `YYYY-MM-DD HH:mm:ss` ; dates `YYYY-MM-DD` ; fuseau `Africa/Kinshasa` (`server/utils/time.ts`).

## 5. Règles métier

### 5.1 Ventes et FEFO
- `createSale` s'exécute dans une transaction : validation des lignes, allocation **FEFO** sur les lots du produit triés par `expiry_date` croissante, **en excluant tout lot expiré** (`expiry_date < aujourd'hui`) et les lots à quantité restante nulle.
- Refus si le stock vendable est insuffisant (aucune vente partielle). Les lignes sont fusionnées par produit.
- Remise : type `percent` ou `amount`, calculée en entiers ; permission `sales.discount.unlimited` sans plafond, `sales.discount` plafonnée par `max_discount_percent`, sinon remise interdite. Le total ne peut pas être négatif.
- Paiements : `cash`, `mobile_money`, `bank_transfer`, `card` (le POS propose aussi un paiement mixte = espèces + Mobile Money, enregistré comme deux paiements). La somme des paiements doit couvrir le total.
- Après validation : décrément des lots, mouvements `sale`, numérotation de la vente, archivage de la facture A4 (`data/invoices/FAC-<référence>.pdf`), imputation à la caisse ouverte de l'agent (espèces uniquement) et notifications/alertes.
- `cancelSale` : motif obligatoire, interdit si déjà annulée ou si un retour existe ; restaure les quantités dans les lots d'origine, enregistre un mouvement `cancellation`, crée le remboursement (en espèces : sortie de caisse de l'agent qui annule s'il a une caisse ouverte) et une notification. Aucune suppression physique de vente validée.
- `createReturn` : quantités limitées aux quantités déjà vendues et non déjà retournées ; remboursement au prorata du prix net payé, remise en stock optionnelle (mouvement `return`), statut de vente mis à jour.

### 5.2 Achats
- Création en `draft` ou `ordered` ; envoi (`POST /:id/send`) ; modification limitée aux commandes sans réception ; annulation motivée avant réception.
- Réception totale ou partielle (`POST /:id/receive`) : quantités ≤ reliquat, n° de lot et date d'expiration future obligatoires ; création ou complément de lot, mouvement `purchase`, bon de réception `BR-…`, statut `partially_received` ou `received`.
- Paiements : montant ≤ solde restant dû ; en espèces avec caisse ouverte de l'agent → mouvement de caisse `supplier_payment`.

### 5.3 Stock
- Toute variation passe par un mouvement de stock (entrées manuelles, ajustements, pertes, inventaires, ventes, retours, annulations, réceptions).
- Ajustements : types `increase`, `decrease`, `loss`, `damage`, `expired` avec motif ; référence `AJU-…` ; quantité bornée par le stock du lot pour les sorties.
- Inventaires : un seul inventaire `in_progress` à la fois ; `counted_qty` nullable (non compté) ; clôture = création d'ajustements `inventory` pour chaque écart non nul, statut `completed` ; annulation sans ajustement.
- Stock « vendable » = somme des quantités restantes des lots non expirés ; « ruptures » et « stock faible » sont calculés sur ce stock vendable.

### 5.4 Caisse
- Une caisse ouverte au maximum par utilisateur. Mouvements `in` / `out` : `sale`, `refund`, `expense`, `supplier_payment`, `deposit`, `withdrawal`, `other`.
- Clôture : `physical_balance` obligatoire, `expected = opening_balance + total_in − total_out`, `difference = physique − théorique` ; écart non nul → notification aux responsables.
- Sans caisse ouverte, la vente et les paiements restent possibles mais sans mouvement de caisse.

### 5.5 Alertes et notifications
`syncAlerts()` crée/met à jour les notifications de stock (rupture, stock faible, expirés, expiration proche selon `expiry_alert_days`), commandes en retard/non réceptionnées et dettes fournisseurs, avec déduplication par clé et résolution automatique quand la situation disparaît. Les événements (vente annulée, retour, écart de caisse, sauvegarde, échec de sauvegarde) créent des notifications ponctuelles.

### 5.6 Sauvegardes
- API de sauvegarde en ligne SQLite (`db.backup`) → fichier `backups/pharmacie-AAAAMMJJ-HHMMSS-<type>.db`, empreinte SHA-256, vérification d'intégrité, statut `success`.
- Automatiques : tentative au démarrage (+5 s) puis vérification horaire ; déclenchement si la dernière sauvegarde automatique réussie date de plus de `auto_backup_frequency_hours` (si `auto_backup_enabled`).
- Rétention : conservation des `backup_retention` sauvegardes réussies les plus récentes.
- Restauration : confirmation `RESTAURER` exigée, sauvegarde de sécurité préalable, remplacement de la base, fermeture/réouverture de la connexion, invalidation des sessions.

## 6. API HTTP

Toutes les routes sont sous `/api`. Authentification par cookie de session `pb_session` (HttpOnly, SameSite=Lax). Les erreurs sont renvoyées au format `{ error, code?, details? }` ; les violations de règles métier utilisent 400/403/409.

| Domaine | Routes principales |
|---|---|
| Santé | `GET /health` |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Tableau de bord | `GET /dashboard` |
| Ventes | `GET /sales` (filtres, pagination), `POST /sales`, `GET /sales/meta`, `GET /sales/:id`, `POST /sales/:id/cancel`, `POST /sales/:id/returns`, `GET /sales/:id/invoice.pdf?format=a4\|thermal`, `GET /invoices` (liste des factures archivées) |
| Produits | `GET /products/meta`, `GET /products/check-duplicate`, `GET/POST /products`, `GET/PUT/DELETE /products/:id`, `GET /products/export`, `GET /products/template`, `POST /products/import` ; catégories : `GET/POST /products/categories`, `PUT/DELETE /products/categories/:id` |
| Stock | `GET /stock/overview`, `GET /stock/alerts`, `GET /stock/batches`, `POST /stock/batches`, `GET /stock/movements`, `GET /stock/adjustments`, `POST /stock/adjustments`, `GET/POST /stock/inventories`, `GET /stock/inventories/:id`, `PUT /stock/inventories/:id/items`, `POST /stock/inventories/:id/complete`, `POST /stock/inventories/:id/cancel` |
| Achats | `GET/POST /purchases`, `GET/PUT /purchases/:id`, `POST /purchases/:id/send`, `POST /purchases/:id/cancel`, `POST /purchases/:id/receive`, `POST /purchases/:id/payments` |
| Fournisseurs | `GET/POST /suppliers`, `GET/PUT/DELETE /suppliers/:id` |
| Finance | `GET/POST /expenses`, `GET /expenses/categories`, `GET /cash/current`, `GET /cash/registers`, `GET /cash/registers/:id`, `POST /cash/open`, `POST /cash/registers/:id/close`, `POST /cash/registers/:id/movements` |
| Rapports | `GET /reports/catalog`, `GET /reports/:type?from=&to=`, `GET /reports/:type/export?format=pdf\|xlsx&from=&to=` |
| Utilisateurs & audit | `GET /users`, `GET /users/meta`, `POST /users`, `PUT /users/:id`, `POST /users/:id/reset-password`, `DELETE /users/:id` (désactivation), `GET /audit/activity`, `GET /audit/logins` |
| Système | `GET/PUT /settings`, `GET/POST /backups`, `GET /backups/integrity`, `POST /backups/restore`, `GET /backups/:id/download`, `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET /search?q=` |

Les permissions sont vérifiées par `requirePermission(code)` côté serveur ; l'interface masque en plus les écrans non autorisés (défense en profondeur).

## 7. Sécurité

- **Mots de passe** : hachage `scrypt` avec sel aléatoire ; politique 8+ caractères, majuscule, minuscule, chiffre ; obligation de changement paramétrable ; réinitialisation par un administrateur.
- **Sessions** : jeton aléatoire stocké en base (`sessions`), cookie HttpOnly, expiration par inactivité (`session_timeout_minutes`), invalidation à la déconnexion, au changement de mot de passe et à la restauration.
- **Connexion** : limitation des tentatives (rate limit par identifiant/adresse), historique `login_history` (succès/échec, motif, IP, agent utilisateur).
- **Autorisations** : 30 codes de permission répartis en modules ; 5 rôles par défaut (admin, manager, cashier, stock_manager, accountant) ; surcharges individuelles dans `user_permissions` ; `admin` possède toutes les permissions.
- **Traçabilité** : `activity_logs` pour les actions sensibles ; annulations, retours et ajustements ne suppriment jamais l'historique.
- **Entrées** : validation systématique côté serveur (types, entiers, dates, longueurs) ; requêtes paramétrées SQLite ; en-têtes de sécurité et limites de taille des requêtes JSON.

## 8. Rapports

`REPORT_CATALOG` (22 entrées, groupées en Ventes / Approvisionnements / Stocks / Financier). Chaque rapport renvoie `{ type, title, subtitle, period, columns, rows, summary }` ; les colonnes portent un format (`cdf`, `number`, `date`, `text`). Les rapports `finance` et `supplier-debts` exigent `reports.financial`. Période par défaut : du 1er du mois au jour courant ; certains rapports de situation (`no_period`) ignorent la période. Export PDF paysage (pdfkit) et XLSX (exceljs) construits à partir du même résultat.

## 9. Frontend

- `App.tsx` : `BrowserRouter` + providers ; routes protégées par `Guard` (permissions) et `HomeGate` (redirige vers le premier écran autorisé) ; page 403.
- `lib.tsx` : client `api` (fetch, JSON, gestion du 401 → événement `pb:unauthorized`), helpers de formatage (CDF avec espaces insécables, dates JJ/MM/AAAA, fuseau Kinshasa), contextes Auth/Thème/Toasts, composants (Modal, Confirm, Pagination, Badge, Loader, Empty, LogoMark…).
- `Layout.tsx` : barre latérale filtrée par permissions, menu mobile, recherche globale (Ctrl+K, débouncée), notifications (sondage 30 s), thème persistant (`pb-theme`), changement de mot de passe obligatoire.
- Pages : `Login`, `Dashboard`, `POS`, `Sales` (+ `InvoicesPage`), `Products`, `Stock`, `Purchases` (+ `SuppliersPage`, `PaymentModal`), `Cash`, `Reports`, `Admin` (`UsersPage`, `SettingsPage`).
- Aucun bouton factice : chaque action appelle l'API et rafraîchit les données ; les erreurs serveur sont affichées via toasts.

## 10. Exploitation

- **Démarrage** : `npm run build` puis `npm start` (ou `PHARMACIE-BELLAMIE.bat`). `npm run dev` lance l'API (3001) et Vite (5173, proxy `/api`).
- **Réinitialisation démo** : `npm run seed` (efface `data/pharmacie.db`, les factures et recrée les données de démonstration).
- **Sauvegarde/restauration externes** : copier `data/pharmacie.db` (base arrêtée) ou utiliser les sauvegardes intégrées (`data/backups/`).
- **Contrôles** : `npm run typecheck`, `npm run build`, `npm test` (17 tests d'intégration : santé/auth/403, création produit + lot, refus doublon, refus stock insuffisant, vente + facture PDF, exclusion des lots expirés, références uniques, plafond de remise, annulation motivée + restauration du stock, double annulation refusée, rapports, exports PDF/XLSX, sauvegarde + intégrité).

## 11. Limites connues et choix

- Interface web uniquement (pas de JavaFX, JAR ni installateur `.exe`).
- Paiement mixte limité à espèces + Mobile Money dans le POS ; l'API accepte n'importe quelle combinaison de modes.
- Les rapports sont au format journalier (pas de regroupement hebdomadaire/mensuel prédéfini).
- Le serveur écoute sur `127.0.0.1` (accès local) ; aucune authentification HTTPS intégrée (à placer derrière un reverse proxy si exposition réseau).
