# Préparation de la distribution

Le code de l'application et les add-ons officiels partagent un même dépôt ; les anciennes applications privées restent locales. Avant toute mise en ligne, vérifier le contenu exact du dépôt et son historique : un fichier ignoré peut déjà être suivi par Git.

## Constructions locales

- `yarn build:release-preview` construit `.release/Nexus.app`, une archive macOS et son SHA-256. L'app inclut son moteur Electron et le socle, sans DevDash ni les anciennes applications locales.
- `yarn build:devdash-release` construit une archive indépendante de DevDash et son SHA-256. Son code source est dans `addons/devdash` ; l'archive est assemblée dans `.build`, puis déposée dans `.release`.
- Le Market de la future version distribuée cherche la dernière release stable de chaque add-on par tag `addon/<id>/vX.Y.Z`, vérifie l'empreinte SHA-256 fournie par GitHub et installe l'archive dans le profil Nexus. L'aperçu local installe à la place une copie des add-ons construits séparément dans `.build/addons` par `build:release-preview` ; il dépend donc de ce dossier sur la machine de développement. Les add-ons locaux choisis manuellement restent dans leur dossier d'origine. Les add-ons installés ne se mettent pas encore à jour automatiquement.

Ces fichiers sont des candidats de test, pas des releases publiques. L'app est signée localement ad hoc, sans signature Developer ID ni notarisation Apple. Le nom, l'icône, les identifiants et l'architecture macOS ciblée doivent être décidés avant publication.

## Releases futures

Les tags d'add-on sont indépendants, par exemple `addon/devdash/v1.0.0`, `addon/github/v1.0.0`, `addon/markdown/v1.0.0` et `addon/trello/v1.0.0`. Le workflow vérifie la version, exécute les tests et publie l'archive et son empreinte dans une release dédiée. Le format `app/v1.0.0` est réservé aux futures versions de l'application ; son workflow reste à créer. Le catalogue sélectionne la dernière version stable de chaque produit, puis vérifie sa compatibilité à l'installation ; il ne recherche pas encore une version compatible plus ancienne.

Avant de publier une version de Nexus : gérer les mises à jour et retours arrière, configurer la signature Developer ID et la notarisation, puis tester sur un Mac sans environnement de développement personnel. La vérification SHA-256 garantit l'intégrité de l'archive par rapport aux métadonnées de la release GitHub ; la confiance repose sur le dépôt et ses droits de publication.

Pour Homebrew, préparer ensuite un cask dans le tap choisi, pointant vers l'archive de l'app et son SHA-256. Nexus sera installé par Homebrew ; les add-ons seront gérés par l'application. Aucune publication, création de tag ou modification de tap n'est effectuée par les commandes de construction locales.
