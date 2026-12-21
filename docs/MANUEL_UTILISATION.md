# Manuel d'utilisation — PHARMACIE BELLAMIE

## 1. Installation, lancement et connexion

**Installer l'application (Windows)**

1. Exécutez `Pharmacie-Bellamie-Setup.exe`. L'installation se fait pour l'utilisateur courant ; aucun droit administrateur n'est demandé.
2. Deux raccourcis sont créés sur le Bureau et dans le menu Démarrer :
   - **Pharmacie Bellamie** : utilisation réelle, base vierge dans `data/`, adresse `http://127.0.0.1:3001`.
   - **Pharmacie Bellamie (Formation)** : formation avec des données de démonstration, base isolée `data-demo/`, adresse `http://127.0.0.1:3002`. Elle ne touche jamais aux données réelles.
3. Double-cliquez sur l'icône : l'application démarre en arrière-plan, sans fenêtre de terminal (ni PowerShell ni cmd), puis s'ouvre dans votre navigateur. Si l'application tourne déjà, un clic ouvre simplement le navigateur.
4. Les deux applications (réelle et formation) peuvent fonctionner en même temps. Un journal technique est écrit dans `logs/`.

**Mettre à jour ou désinstaller sans perdre les données**

- **Mise à jour** : lancez le nouvel installateur. Il arrête proprement l'application, remplace uniquement les fichiers du programme et conserve `data/`, `data-demo/` et `logs/`. La base `data/pharmacie.db` est copiée dans `data/pre-upgrade-backups/` avant l'opération.
- **Réinstallation** : les données existantes sont retrouvées automatiquement.
- **Désinstallation** (Windows, Applications installées) : le programme est retiré, les données sont conservées et leur emplacement est affiché à la fin.
- Ne supprimez pas les dossiers `data` et `data-demo` si vous voulez garder vos données.

**Se connecter**

1. Ouvrir l'application avec l'icône **Pharmacie Bellamie** (ou ouvrir `http://127.0.0.1:3001` une fois l'application lancée ; formation : `http://127.0.0.1:3002`).
2. Saisir l'identifiant et le mot de passe, puis **Se connecter**. Les boutons « Comptes de démonstration » pré-remplissent un compte selon le rôle.
3. À la première connexion d'un compte créé avec l'option correspondante, un changement de mot de passe est imposé.
4. La session se ferme automatiquement après la durée d'inactivité configurée (30 min par défaut).

Le menu de gauche n'affiche que les rubriques autorisées par votre rôle et vos permissions. La barre du haut propose la recherche globale (**Ctrl+K**), les notifications, le thème clair/sombre et le menu du compte (mot de passe, déconnexion).

## 2. Rôles et permissions

| Rôle | Usage principal |
|---|---|
| Administrateur | Accès complet : utilisateurs, permissions, paramètres, sauvegardes, audit |
| Gérant | Pilotage : ventes, stock, achats, fournisseurs, caisse, rapports, utilisateurs |
| Caissier | Ventes au comptoir, consultation des ventes, produits et stocks, sa caisse |
| Gestionnaire de stock | Produits, lots, inventaires, commandes, réceptions, fournisseurs |
| Comptable | Dépenses, caisse, rapports financiers, audit, lecture des ventes et achats |

Un administrateur peut accorder ou retirer des permissions individuellement à un utilisateur (case « Personnaliser les permissions » dans la fiche utilisateur). Sans personnalisation, l'utilisateur reçoit exactement les permissions de son rôle.

## 3. Tableau de bord

Aperçu du jour : chiffre d'affaires du jour, de la semaine et du mois, bénéfice brut estimé, nombre de ventes, produits actifs, ruptures, alertes de stock et d'expiration, courbe des ventes sur 30 jours, répartition par catégorie, meilleures ventes et dernières ventes. Le bouton **Actualiser** recharge les indicateurs.

## 4. Ventes au comptoir (Nouvelle vente)

1. Recherchez un produit par nom, code ou DCI et cliquez dessus (ou sur **+**) pour l'ajouter au panier. Le stock vendable s'affiche ; un produit sans stock vendable ou dont seuls des lots expirés restent ne peut pas être vendu.
2. Ajustez les quantités dans le panier. Les lots sont choisis automatiquement selon la méthode **FEFO** (lot qui expire le plus tôt d'abord, lots expirés exclus).
3. Renseignez éventuellement le client (nom, téléphone).
4. Appliquez une remise en pourcentage ou en montant :
   - sans la permission « Accorder une remise » : aucune remise possible ;
   - avec la permission « Accorder une remise » : plafonnée au pourcentage défini dans les paramètres (10 % par défaut) ;
   - avec la permission « Remise illimitée » : aucun plafond.
5. Choisissez le mode de paiement : espèces, Mobile Money, carte, virement ou paiement mixte (espèces + Mobile Money). Pour les espèces, saisissez le montant reçu : le rendu de monnaie est calculé.
6. Cliquez sur **Valider la vente**. La vente est enregistrée ou refusée en bloc si le stock est insuffisant ou un lot expiré. La fenêtre de confirmation permet d'ouvrir la **facture A4** ou le **ticket 80 mm** (PDF archivé dans `data/invoices`).

**Caisse** : si vous avez une caisse ouverte, les ventes en espèces y sont automatiquement créditées. Sans caisse ouverte, la vente reste possible mais aucun mouvement de caisse n'est créé.

## 5. Ventes, retours et factures archivées

- **Ventes & retours** : filtres (période, statut, mode de paiement, vendeur, recherche), tableau des ventes, pagination. Le bouton **Ouvrir** affiche le détail : articles et lots vendus, paiements, remises, client, vendeur.
- **Annuler une vente** : motif obligatoire. La vente passe au statut « Annulée » (jamais supprimée), le stock vendable est restauré dans les lots d'origine, le remboursement est tracé et, en espèces avec caisse ouverte, imputé à la caisse de l'agent qui annule. Une vente ne peut être annulée qu'une fois et une vente avec retours déjà enregistrés ne peut plus être annulée.
- **Retour** : onglet « Retour » du détail d'une vente. Saisissez les quantités retournées par article, le mode de remboursement, cochez la remise en stock si les produits sont réutilisables. Le montant remboursé est calculé au prorata du prix payé. Chaque retour est numéroté et tracé.
- **Factures archivées** : toutes les factures PDF des ventes validées ; recherche par référence, client, date ; réimpression A4 ou ticket à tout moment (le PDF est régénéré à l'identique si le fichier archive manque).

## 6. Produits et catégories

- **Nouveau produit** : nom commercial obligatoire, DCI, catégorie, forme, dosage, conditionnement, fabricant, prix d'achat et de vente (entiers CDF), seuil minimal de stock, fournisseur, description. Possibilité de saisir un **lot initial** (n° de lot, date d'expiration future, quantité, date de fabrication) pour créer du stock immédiatement.
- **Alerte de doublon** : si le nom existe déjà, ou si DCI + dosage + forme sont identiques, une confirmation explicite est demandée avant l'enregistrement.
- **Fiche produit** : onglets informations, lots (quantité restante, expiration, statut), historique des achats et des ventes. Désactivation possible (le produit reste dans l'historique ; la suppression définitive est refusée s'il a des ventes ou mouvements).
- **Catégories** : création, renommage, suppression (refusée si des produits y sont rattachés).
- **Import / Export CSV** : téléchargez le modèle, complétez-le (séparateur `;`), importez. Option « mettre à jour les produits existants ». Chaque ligne est validée et le rapport d'import indique les succès et les erreurs.

## 7. Stocks et inventaires

- **Lots en stock** : filtre par état (vendables, OK, expiration proche, expirés), jours restants, valeur du lot. La synthèse en haut affiche valeur d'achat, valeur de vente, unités, lots, stock faible, ruptures, lots proches de l'expiration ou expirés.
- **Alertes de stock** : ruptures (aucun stock vendable) et stocks faibles (stock vendable sous le seuil minimum).
- **Mouvements** : historique complet et filtrable (achat, vente, retour, annulation, ajustement, inventaire, perte, entrée manuelle, stock initial) avec utilisateur, lot, quantité signée et motif.
- **Entrée de stock** (permission « Ajuster le stock ») : ajoute un lot ou complète un lot existant (même produit + même n° de lot + même expiration) sans commande fournisseur.
- **Ajustement / perte** : augmentation, diminution, perte, produit endommagé ou expiré, sur un lot précis, avec motif obligatoire. Chaque ajustement reçoit une référence `AJU-…`.
- **Inventaires physiques** : démarrez un inventaire (un seul à la fois). Saisissez les quantités réellement comptées ligne par ligne (les champs vides signifient « non compté »), enregistrez le brouillon autant que nécessaire, puis **Clôturer et ajuster** : les écarts deviennent des ajustements de stock tracés et l'inventaire est archivé. Un inventaire en cours peut être annulé (aucun ajustement appliqué).

## 8. Commandes et fournisseurs

- **Nouvelle commande** : fournisseur, date, arrivée prévue, lignes produit + quantité + prix d'achat (pré-rempli), note. Enregistrer en brouillon ou envoyer immédiatement.
- **Cycle** : Brouillon → Envoyée (en attente) → Partiellement réceptionnée → Réceptionnée. Une commande non réceptionnée peut être annulée avec motif. Une commande déjà partiellement réceptionnée ne peut plus être annulée.
- **Réception** : pour chaque ligne, saisissez la quantité reçue (≤ reliquat), le n° de lot et la date d'expiration obligatoires (date future). Les lots sont créés et le stock augmente automatiquement ; un bon de réception numéroté est archivé. Une réception partielle laisse la commande ouverte.
- **Paiement fournisseur** : montant libre ≤ solde dû, mode de paiement, date, référence. Un paiement en espèces est imputé à la caisse ouverte de l'agent qui l'enregistre (sinon il est enregistré sans mouvement de caisse).
- **Fournisseurs** : répertoire avec total achats, payé, solde dû ; fiche détaillée (commandes et paiement direct depuis la fiche, historique des paiements, produits fournis, délai moyen de livraison), création/modification, désactivation. La suppression définitive n'est possible que sans commande ni produit lié.

## 9. Caisse et dépenses

- **Ma caisse** : si aucune caisse n'est ouverte, indiquez le fonds initial et cliquez **Ouvrir ma caisse**. Une seule caisse ouverte par utilisateur. Encaissez les ventes, remboursez les retours, payez les dépenses et fournisseurs en espèces : chaque mouvement apparaît dans le tableau. **Alimentation** et **Retrait** permettent d'ajouter ou de retirer des espèces avec description.
- **Clôturer la caisse** : saisissez le montant physique réellement compté ; l'écart (excédent ou manquant) est enregistré, notifié aux responsables et visible dans l'historique. La caisse clôturée n'accepte plus de mouvements.
- **Dépenses** : catégorie, description, montant entier positif, date, mode de paiement. Les dépenses en espèces avec caisse ouverte sont imputées à la caisse. Filtres par période, catégorie et recherche ; total et répartition par catégorie.
- **Historique des caisses** : toutes les caisses (ouvertes et clôturées), détail des mouvements, écart de clôture.

## 10. Rapports

Le catalogue regroupe 22 rapports : Ventes (par jour, par vendeur, par produit, par catégorie, par mode de paiement, annulations, retours), Approvisionnements (achats par jour, par fournisseur, produits achetés, commandes en attente, dettes fournisseurs), Stocks (état actuel, ruptures, stock faible, expirations proches, expirés, valorisation, mouvements, inventaire), Financier (compte de résultat simplifié, dettes fournisseurs).

Choisissez un rapport, une période (Aujourd'hui, 7 jours, 30 jours, Ce mois, Mois dernier, Cette année ou dates personnalisées), puis consultez les indicateurs et le tableau. **PDF** et **Excel** exportent le rapport affiché ; **Imprimer la page** lance l'impression navigateur. Les rapports marqués FIN nécessitent la permission « Consulter les rapports financiers ».

## 11. Administration

- **Utilisateurs** : création (identifiant, nom complet, e-mail, téléphone, rôle, mot de passe initial conforme à la politique : 8+ caractères, majuscule, minuscule, chiffre), modification, activation/désactivation, réinitialisation de mot de passe, permissions personnalisées. On ne peut pas désactiver son propre compte.
- **Journal d'activité** : date, utilisateur, action, module, référence, détails ; filtres par recherche, module et période ; pagination. Les actions sensibles (connexions, ventes, annulations, retours, réceptions, ajustements, inventaires, paramètres, sauvegardes, utilisateurs) sont tracées.
- **Historique des connexions** : date, identifiant, résultat (réussie/échouée), motif d'échec, adresse IP, navigateur.
- **Paramètres généraux** : identité de la pharmacie (nom, slogan, adresse, téléphone, e-mail, RCCM, identifiant national, message de bas de facture), remise maximale (%), seuil d'alerte d'expiration (jours), délai d'inactivité (5 à 480 min), sauvegardes automatiques (activation, fréquence en heures, nombre conservé). Ces valeurs s'appliquent immédiatement (factures, alertes, plafonds).
- **Sauvegardes & intégrité** : état d'intégrité de la base (PRAGMA integrity_check, clés étrangères, taille, compteurs par table), création d'une sauvegarde manuelle avec note, téléchargement, restauration. La liste indique type (manuelle/automatique), date, taille, statut, empreinte de contrôle.
  - **Restaurer** : saisissez exactement `RESTAURER`. Une sauvegarde de sécurité de la base actuelle est d'abord créée, puis la base est remplacée et tous les utilisateurs sont déconnectés (reconnexion obligatoire). Les données postérieures à la sauvegarde restaurée sont perdues.

## 12. Notifications et recherche

- Cloche en haut à droite : alertes de rupture, stock faible, produits expirés ou proches de l'expiration, commandes en retard ou non réceptionnées, dettes fournisseurs, écarts de caisse, plus les événements (vente annulée, retour, écart, sauvegarde…). Compteur non lus, « Tout marquer comme lu », clic pour ouvrir l'élément concerné.
- **Recherche globale (Ctrl+K)** : produits, ventes, clients, fournisseurs, commandes.

## 13. Pannes courantes

| Symptôme | Solution |
|---|---|
| Le navigateur n'affiche pas l'application | Cliquer de nouveau sur l'icône **Pharmacie Bellamie** ; vérifier l'adresse `http://127.0.0.1:3001` (formation : `http://127.0.0.1:3002`) et le journal dans `logs\serveur.log` |
| Message d'erreur au lancement | Lire `logs\serveur.log` puis réinstaller avec `Pharmacie-Bellamie-Setup.exe` (les données sont conservées) |
| « Accès refusé » | Le rôle ne dispose pas de la permission : demander à un administrateur |
| Vente refusée « stock insuffisant » | Le stock vendable (lots non expirés) est inférieur à la quantité demandée : réceptionner ou ajuster le stock |
| Caisse : boutons désactivés | La caisse est clôturée ou vous n'avez pas la permission « Gérer la caisse » |
| Mot de passe oublié | Un administrateur réinitialise le mot de passe depuis « Utilisateurs » |
| Réinitialiser la démonstration | Utiliser la base de formation `data-demo` ou lancer `npm run seed` (efface la base et les factures, puis recrée les données de démonstration) |

## 14. Contact et support

Pour toute question, assistance technique ou demande d'évolution, contactez le développeur :

**Daniel Kavale**
- Téléphone : +243 972 050 606
- E-mail : danielkavales@gmail.com

---

*PHARMACIE BELLAMIE — Manuel d'utilisation v1.2.0*
*Développé par Daniel Kavale — danielkavales@gmail.com — +243 972 050 606*
