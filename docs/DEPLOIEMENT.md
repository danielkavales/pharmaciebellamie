# Déploiement en ligne (Docker, multi-pharmacies)

Ce guide explique comment mettre PHARMACIE BELLAMIE en ligne pour plusieurs pharmacies.
Chaque pharmacie qui s'inscrit obtient son propre code pharmacie et sa propre base SQLite isolée.

## 1. Ce qu'il faut fournir

| Élément | Détail |
|---|---|
| Serveur (VPS) | Linux, Ubuntu 24.04 LTS, 2 Go de RAM minimum, 20 Go de disque, 1 vCPU. Exemples : Hetzner Cloud (CX22), DigitalOcean (Droplet 2 Go), Contabo. |
| Accès serveur | Adresse IP publique + accès SSH (utilisateur `root` ou `sudo`), ports 22, 80 et 443 ouverts. |
| Nom de domaine | Un domaine ou sous-domaine (ex. `pharmacie.mondomaine.com`) avec un enregistrement DNS `A` qui pointe vers l'adresse IP du serveur. |
| E-mail de contact | Pour l'alerte de renouvellement des certificats HTTPS (facultatif). |

Sans domaine : pour un test, utiliser un nom gratuit de la forme `203-0-113-10.sslip.io` (remplacer les points de l'IP par des tirets). Le certificat HTTPS est obtenu automatiquement.

## 2. Installation sur le serveur

Se connecter au serveur en SSH, puis :

```bash
# 1. Installer Docker Engine et le plugin Compose (une seule fois)
curl -fsSL https://get.docker.com | sh

# 2. Récupérer le code
git clone https://github.com/danielkavales/pharmaciebellamie.git
cd pharmaciebellamie

# 3. Déclarer le domaine
cp .env.example .env
nano .env        # remplacer DOMAIN=... par votre domaine

# 4. Construire et démarrer l'application + HTTPS
docker compose -f docker-compose.prod.yml up -d --build

# 5. Vérifier
docker compose -f docker-compose.prod.yml ps
curl https://VOTRE_DOMAINE/api/health
```

Caddy (inclus dans `docker-compose.prod.yml`) écoute sur les ports 80 et 443, obtient et renouvelle automatiquement le certificat HTTPS, puis transmet le trafic à l'application sur le port interne 3001.

## 3. Première pharmacie

1. Ouvrir `https://VOTRE_DOMAINE/register`.
2. Choisir un code pharmacie (au moins 3 caractères, lettres et chiffres), le nom de la pharmacie, puis le compte administrateur.
3. Se connecter ensuite sur `https://VOTRE_DOMAINE/login` avec le code pharmacie, le nom d'utilisateur et le mot de passe.
4. Changer le mot de passe par défaut et compléter les paramètres (nom, adresse, téléphone).

Chaque nouvelle pharmacie refait uniquement l'étape 1 depuis la page `/register`.
Les données de chaque pharmacie sont dans `/app/data/tenants/{code}/` (volume Docker `pharmacie-data`), inaccessible aux autres pharmacies.

## 4. Données et sauvegardes

- Volume Docker : `pharmacie-data` monté sur `/app/data`.
- Bases : `/app/data/tenants/{code}/pharmacie.db`.
- Factures PDF : `/app/data/tenants/{code}/invoices/`.
- Sauvegardes automatiques : `/app/data/tenants/{code}/backups/` (horaire + sauvegarde avant chaque opération sensible).

Sauvegarde manuelle du volume :

```bash
docker run --rm -v pharmaciebellamie_pharmacie-data:/data -v "$(pwd)":/backup alpine \
  tar czf /backup/pharmacie-backup-$(date +%F).tar.gz -C /data .
```

Restaurer : replacer l'archive dans le volume, puis `docker compose -f docker-compose.prod.yml restart`.

## 5. Mise à jour

```bash
cd pharmaciebellamie
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

Les données du volume sont conservées.

## 6. Dépannage

| Problème | Vérification |
|---|---|
| Page HTTPS inaccessible | Le DNS `A` pointe-t-il vers l'IP ? Ports 80/443 ouverts ? Voir `docker compose -f docker-compose.prod.yml logs caddy`. |
| Erreur 502 | `docker compose -f docker-compose.prod.yml logs pharmacie-bellamie` ; attendre la fin du démarrage (healthcheck). |
| Connexion impossible sur HTTP simple | En production les cookies sont « secure ». Utiliser HTTPS (Caddy), ou pour un test local mettre `PB_COOKIE_SECURE=0`. |
| Sauvegarder avant mise à jour | Lancer la commande de sauvegarde de la section 4. |

## 7. Mode local (sans HTTPS)

Pour un test local uniquement :

```bash
docker compose up -d --build
# http://localhost:3001
```

Ne pas exposer ce mode directement sur Internet : les mots de passe circuleraient en clair.
