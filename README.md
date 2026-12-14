# StockFlow

Application web de gestion de stocks et de mouvements de marchandises, pensée pour les petites entreprises : produits, entrées, sorties, ajustements, lots et péremptions, alertes, historique, audit et exports. **Elle continue de fonctionner sans réseau** et se synchronise ensuite sans perte ni doublon.

![Tests](https://github.com/Abdoul-dev412/stockflow/actions/workflows/tests.yml/badge.svg)
![E2E](https://github.com/Abdoul-dev412/stockflow/actions/workflows/e2e.yml/badge.svg)

> Projet de portfolio Full Stack. **Version actuelle : v0.3 (mode hors ligne).** Prochaine étape : v1.0 (déploiement, Docker, démonstration, traduction française complète).

## Fonctionnalités

- **Produits, catégories, fournisseurs** : création, modification, désactivation, recherche, filtres combinables, tri, pagination côté serveur.
- **Mouvements de stock** : entrées, sorties, ajustements d'inventaire (par quantité constatée) et corrections documentées. Chaque mouvement est tracé (avant, après, motif, utilisateur, appareil, date).
- **Fiabilité** : stock mis à jour et mouvement enregistré dans une seule transaction, verrou de ligne contre les opérations simultanées, stock jamais négatif, mouvements immuables.
- **Alertes** : stock faible et rupture, triés par urgence, avec accès direct à l'entrée de stock.
- **Tableau de bord** : indicateurs calculés depuis la base, mouvements récents, produits à réapprovisionner.
- **Journal d'audit** en lecture seule et **exports CSV** (produits, niveaux de stock, historique) avec neutralisation des formules.
- **Utilisateurs et rôles** (administrateur, gestionnaire) avec contrôle des droits côté serveur, mots de passe temporaires à changer à la première connexion.
- **Lots et péremptions** : numéro de lot et date de péremption à l'entrée, sorties en **FEFO** (le lot qui expire en premier), retrait des lots expirés, alertes de péremption.
- **Aide à la décision** : couverture en jours (date de rupture estimée), réapprovisionnement en un clic avec message WhatsApp ou email pré-rempli, tableau de bord « Actions du jour » trié par gravité.
- **Vérifiable** : `php artisan stock:verify` contrôle la cohérence du stock (quantités, chaîne avant/après, lots) et `php artisan audit:verify` détecte toute modification ou suppression du journal d'audit grâce à une chaîne de hachage.
- **Anomalies** : quatre règles explicables (sortie exceptionnelle, ajustements négatifs répétés, pertes anormales, sortie sur produit dormant), traitées par l'administrateur.
- **Analyse** : classification ABC, produits dormants et capital immobilisé, valorisation du stock, coût des pertes par motif.
- **Mode hors ligne** : application installable (PWA). Le catalogue, la recherche, les alertes et le scan par caméra restent disponibles sans réseau ; les entrées, sorties et inventaires saisis hors ligne attendent dans une file locale qui survit au rechargement et à la fermeture du navigateur.
- **Synchronisation fiable** : chaque opération porte un UUID, donc un renvoi n'est jamais appliqué deux fois ; chaque opération est traitée dans sa propre transaction, avec les mêmes règles que la saisie en ligne.
- **Conflits et validations** : une sortie supérieure au stock devient un conflit (le stock n'est jamais négatif) qui se résout en trois issues ; un inventaire saisi hors ligne n'est jamais appliqué automatiquement et attend la validation d'un administrateur.
- **Appareils** : jetons à durée limitée, affichés une seule fois et hachés en base, renouvelables par leur propriétaire et révocables par l'administrateur.

## Pile technique

PHP 8.2 · Laravel 12 · Blade · Tailwind CSS · Alpine.js · MySQL 8 / MariaDB 10.4 · Pest · Dexie.js (IndexedDB) · Service Worker · ZXing · Playwright · GitHub Actions

## Installation locale (Windows et XAMPP)

Prérequis : PHP 8.2 ou plus, Composer, Node.js 22 ou plus, Git, MySQL ou MariaDB (XAMPP convient).

```bash
git clone https://github.com/Abdoul-dev412/stockflow.git
cd stockflow
composer install
npm install
copy .env.example .env
php artisan key:generate
```

1. Démarre MySQL (panneau de contrôle XAMPP).
2. Crée deux bases en `utf8mb4_unicode_ci` : `stockflow` et `stockflow_test`.
3. Vérifie la section `DB_*` du fichier `.env`.

```bash
php artisan migrate --seed
npm run dev        # dans un premier terminal
php artisan serve  # dans un second terminal
```

Ouvre <http://127.0.0.1:8000>.

### Comptes de démonstration

Mot de passe de tous les comptes : `password`.

| Compte | Rôle |
|---|---|
| admin@stockflow.test | Administrateur |
| gestionnaire@stockflow.test | Gestionnaire |

> Le seeder de démonstration refuse de s'exécuter en production.

## Mode hors ligne

StockFlow s'installe comme une application web (PWA) et reste utilisable sans réseau pour le travail de terrain : entrepôt, magasin, exploitation.

### Utiliser le mode hors ligne

1. Connecté à ton compte, ouvre `/app` (menu du profil, « Mode hors ligne »).
2. Donne un nom à l'appareil, puis clique sur « Enregistrer et télécharger le catalogue ». Un jeton valable 7 jours reste sur l'appareil ; il se renouvelle depuis la même page.
3. Sans réseau, tu peux consulter le catalogue, chercher un produit (nom, référence, code-barres, scan par caméra), voir les alertes, enregistrer des entrées, des sorties et des inventaires. Les opérations attendent dans une file locale et partent dès le retour du réseau, sans jamais être dupliquées.
4. Un conflit (sortie supérieure au stock) ou un inventaire à valider se traite dans l'écran **Synchronisation** de l'application en ligne. L'appareil en apprend le résultat à sa synchronisation suivante.

Le stock affiché hors ligne est une **estimation** : dernier stock connu, modifié par les opérations en attente. Un inventaire saisi hors ligne n'est jamais appliqué automatiquement : un administrateur le valide.

| Possible hors ligne | Nécessite une connexion |
|---|---|
| Consulter, rechercher, scanner | Créer ou modifier produits, catégories, fournisseurs |
| Entrées et sorties | Gérer utilisateurs et appareils |
| Inventaires (en attente de validation) | Journal d'audit, anomalies, exports |
| Alertes de stock et de péremption | Corrections, validation d'inventaires, résolution de conflits |

L'installation de l'application et la caméra exigent HTTPS (sauf sur `localhost`).

## Tests

```bash
php artisan test                              # PHP : unitaires, fonctionnels, concurrence
php artisan test --testsuite=Unit,Feature     # PHP sans la suite de concurrence (plus rapide)
npm run test:js                               # logique du mode hors ligne, sans navigateur
npm run build && npm run test:e2e             # bout en bout (Playwright, Chromium)
composer audit && npm audit                   # sécurité des dépendances
```

- Les tests PHP utilisent la base `stockflow_test` : elle est vidée à chaque exécution. Ne la fais jamais pointer sur `stockflow`.
- La suite `Concurrency` lance de vrais processus PHP simultanés pour prouver qu'on ne peut pas consommer plus de stock qu'il n'en reste, y compris par la synchronisation. Elle prend une vingtaine de secondes.
- `npm run test:js` (`node --test`) couvre toute la logique du mode hors ligne qui ne dépend pas du navigateur : recherche, alertes, validation, file d'opérations, stock estimé, synchronisation, lecteur de codes.
- Le fichier `tests/fixtures/sync-contract.json` est le **contrat** entre l'application hors ligne et le serveur : les tests JavaScript vérifient que le code produit exactement ces opérations, et un test PHP les envoie au vrai serveur.
- Les tests de bout en bout pilotent un vrai navigateur et coupent vraiment le réseau : enregistrement d'un appareil, saisie hors ligne, rechargement, retour du réseau, conflit, validation, scan. La base et le cache sont réinitialisés avant chaque test.
- La CI exécute les tests PHP et JavaScript (`tests.yml`) puis les tests de bout en bout (`e2e.yml`) sur MySQL 8 ; en local, le développement a été fait sur MariaDB 10.4.

### Prérequis des tests de bout en bout

- Une base `stockflow_e2e`, distincte de `stockflow` et de `stockflow_test` :

  ```sql
  CREATE DATABASE stockflow_e2e CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  ```

- `npx playwright install chromium`, une seule fois.
- Les ressources compilées (`npm run build`) et **pas** de `npm run dev` en cours : le Service Worker n'existe que dans la version compilée.
- `php` accessible depuis le PATH.

## Architecture

| Élément | Rôle |
|---|---|
| `app/Services/StockMovementService.php` | Seul point d'entrée qui modifie le stock : transaction, verrou, règles métier |
| `app/Services/AuditLogger.php` | Seul point d'entrée du journal d'audit |
| `app/Services/UserManager.php` | Gestion des comptes et invariants (dernier administrateur, auto-protection) |
| `app/Services/DeviceManager.php` | Appareils : jetons (empreinte SHA-256), renouvellement, révocation |
| `app/Services/SyncService.php` | Traitement des opérations envoyées par les appareils : idempotence, conflits, FEFO |
| `app/Services/SyncResolver.php` | Résolution des conflits et validation des inventaires saisis hors ligne |
| `app/Services/SyncCatalog.php` | Catalogue (sans prix) et sort des opérations renvoyés aux appareils |
| `routes/sync.php` | Points d'accès JSON de synchronisation, authentifiés par jeton d'appareil |
| `app/Policies` | Droits d'accès, vérifiés côté serveur |
| `app/Http/Requests` | Validation des données |
| `app/Support/CsvExport.php` | Génération des CSV et neutralisation des formules |
| `resources/js/offline/` | Application hors ligne : file d'opérations, stock estimé, synchronisation, scan |
| `public/sw.js` | Service Worker : enveloppe `/app` et fichiers compilés en cache |
| `tests/fixtures/sync-contract.json` | Contrat partagé entre l'application hors ligne et le serveur |
| `e2e/` | Tests de bout en bout (Playwright) |

## Règles métier essentielles

- Un produit est créé avec un stock de 0 ; son stock initial est une entrée de stock.
- Une sortie ne peut jamais rendre le stock négatif.
- Un mouvement appliqué n'est ni modifié ni supprimé : toute erreur se corrige par une correction justifiée, réservée à l'administrateur, une seule fois par mouvement.
- Un ajustement se saisit par la quantité constatée ; l'écart est calculé par le système.
- Au moins un administrateur actif existe toujours.
- Une opération saisie hors ligne porte un UUID : l'envoyer plusieurs fois ne l'applique qu'une fois.
- Une sortie supérieure au stock du serveur devient un conflit, jamais un stock négatif.
- Un inventaire saisi hors ligne n'est jamais appliqué automatiquement : un administrateur le valide ou le refuse.

## Sécurité

Autorisations côté serveur (Policies) · validation de toutes les entrées · protection CSRF · échappement des sorties · mots de passe hachés · limitation des tentatives de connexion et du débit de synchronisation · en-têtes de sécurité · exports réservés à l'administrateur avec neutralisation des formules · journal d'audit sans secret et protégé par une chaîne de hachage · jetons d'appareil hachés en base, à durée limitée et révocables · enveloppe hors ligne publique sans aucune donnée personnelle · catalogue local sans prix · audit régulier des dépendances (`composer audit`, `npm audit`) · `.env` exclu du dépôt.

## Mise en production

```bash
composer install --no-dev --optimize-autoloader
npm ci && npm run build
php artisan migrate --force
php artisan stockflow:create-admin   # crée le premier administrateur
php artisan config:cache && php artisan route:cache && php artisan view:cache
```

- Le planificateur doit tourner : ajoute cette entrée cron (`crontab -e`), qui exécute les vérifications d'intégrité (02:00 et 02:15) et la détection d'anomalies (03:00) :

  `* * * * * cd /chemin/vers/stockflow && php artisan schedule:run >> /dev/null 2>&1`

- `APP_ENV=production`, `APP_DEBUG=false`, une `APP_KEY` propre, `SESSION_SECURE_COOKIE=true`, HTTPS obligatoire (indispensable à l'installation de l'application et à la caméra).
- Ne lance **jamais** le seeder de démonstration en production et utilise un mot de passe fort pour la base.
- N'exécute pas `npm run dev` en production : le Service Worker ne fonctionne qu'avec les ressources compilées.
- Préfère PHP 8.3 ou plus récent pour un déploiement : PHP 8.2 ne reçoit plus de correctifs de sécurité après le 31 décembre 2026.
- Sauvegarde régulière : `mysqldump -u <utilisateur> -p stockflow > sauvegarde.sql`.

## Limites connues

- Les mouvements sont immuables au niveau applicatif ; une modification directe en SQL reste techniquement possible. Les vérifications d'intégrité permettent de détecter certaines incohérences.
- Les textes fournis par Breeze (connexion, profil) restent en anglais ; la traduction complète est prévue pour la v1.0.
- Le « mot de passe oublié » nécessite un service d'envoi d'emails configuré ; en attendant, l'administrateur réinitialise les mots de passe.
- Pas de synchronisation en arrière-plan quand aucune fenêtre de l'application n'est ouverte.
- Le catalogue est copié sur l'appareil sans pagination : prévu pour quelques milliers de produits.
- Hors ligne, les alertes couvrent les ruptures, les stocks faibles et les péremptions ; la couverture en jours et le réapprovisionnement exigent une connexion.
- Le stock affiché hors ligne est une estimation, pas une garantie.
- La déconnexion de l'application web ne vide pas la file locale ; l'effacement des données locales demande une confirmation quand des opérations n'ont pas été envoyées.
- Le décodage réel des codes-barres se vérifie à la main ; les tests de bout en bout ne couvrent que Chromium, Safari et iOS ne sont pas testés.
- PHP 8.2 atteint la fin de son support de sécurité le 31 décembre 2026 : la migration du projet vers PHP 8.3 ou 8.4 est prévue au début de la v1.0.

## Feuille de route

- **v0.1** (livrée) : cœur de la gestion de stock, rôles, audit, exports.
- **v0.2** (livrée) : lots et FEFO, couverture en jours, réapprovisionnement, intégrité vérifiable, détection d'anomalies, classification ABC, valorisation.
- **v0.3** (livrée) : mode hors ligne (PWA), synchronisation idempotente, gestion des conflits, validation des inventaires, scan par caméra, tests de bout en bout.
- **v1.0** : migration PHP, déploiement en HTTPS, Docker, démonstration et captures, traduction française complète, regroupement du menu de navigation, document de décisions techniques.


<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

<p align="center">
<a href="https://github.com/laravel/framework/actions"><img src="https://github.com/laravel/framework/workflows/tests/badge.svg" alt="Build Status"></a>
<a href="https://packagist.org/packages/laravel/framework"><img src="https://img.shields.io/packagist/dt/laravel/framework" alt="Total Downloads"></a>
<a href="https://packagist.org/packages/laravel/framework"><img src="https://img.shields.io/packagist/v/laravel/framework" alt="Latest Stable Version"></a>
<a href="https://packagist.org/packages/laravel/framework"><img src="https://img.shields.io/packagist/l/laravel/framework" alt="License"></a>
</p>


## Security Vulnerabilities

If you discover a security vulnerability within Laravel, please send an e-mail to Taylor Otwell via [taylor@laravel.com](mailto:taylor@laravel.com). All security vulnerabilities will be promptly addressed.

## License

The Laravel framework is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).
