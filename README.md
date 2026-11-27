# Nexus

Nexus est une application macOS modulaire qui rassemble des outils dans une seule fenêtre. Son socle gère l'installation des add-ons et le cycle de vie de leurs services, avec un suivi de leur mémoire dans les réglages.

## Add-ons

- **DevDash** : gestionnaire de processus et de ports, premier add-on officiel. Son code se trouve dans [`addons/devdash`](addons/devdash).
- **GitHub** : pull requests et CI pour les dépôts choisis, avec connexion via GitHub CLI. Son code est dans [`addons/github`](addons/github).
- **Markdown** : lecteur de fichiers dans un dossier choisi. Son code est dans [`addons/markdown`](addons/markdown).
- **Trello** : gestion des tableaux, listes et cartes. Son code est dans [`addons/trello`](addons/trello).
- **Add-ons locaux** : choisissez un dossier depuis les réglages. Nexus conserve ce dossier à son emplacement d'origine ; les add-ons locaux ne sont pas publiés dans ce dépôt.

Le format et le fonctionnement sont décrits dans [docs/addons.md](docs/addons.md). Un add-on local exécute du code avec les droits de l'utilisateur : installez uniquement des add-ons de confiance.

## État du projet

Nexus est en préparation. Il n'existe pas encore de version Homebrew prête à installer. Le Market installe les add-ons officiels depuis leurs releases stables GitHub ; aucune release n'a encore été publiée. La mise à jour automatique des add-ons installés reste à développer. GitHub nécessite GitHub CLI sur le Mac.

À terme, Nexus pourra être installé via un cask du [tap Homebrew de nicolasclaisse](https://github.com/nicolasclaisse/homebrew-tap), et les add-ons officiels seront distribués séparément par GitHub Releases.

## Développement

Sur macOS, installer Node.js et Yarn 1, puis :

```sh
yarn install --frozen-lockfile
yarn build:electron
yarn test
yarn build:release-preview
yarn build:devdash-release
yarn build:github-release
yarn build:markdown-release
yarn build:trello-release
```

La première commande de build produit une application de prévisualisation dans `.release/` ; la seconde construit une archive DevDash indépendante. Ces constructions locales ne sont ni signées avec un certificat Developer ID ni notarisées. Voir [la distribution](docs/distribution.md) pour les limites et les versions.

## Versions des add-ons

Les add-ons possèdent leurs propres versions et tags, indépendants de Nexus : par exemple `addon/devdash/v0.1.0` ou `addon/trello/v0.1.0`. Le workflow de release vérifie que la version du tag correspond au manifeste de l'add-on, construit l'archive et publie ses empreintes sur la release associée. Un tag d'add-on ne crée pas de version de Nexus.

Le format prévu pour les futures versions de l'application est `app/vX.Y.Z`. Voir [docs/distribution.md](docs/distribution.md) pour les étapes restant à réaliser avant publication.
