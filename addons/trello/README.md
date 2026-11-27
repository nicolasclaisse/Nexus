# Trello pour Nexus

Add-on officiel pour consulter ses tableaux, créer, modifier, supprimer et déplacer des cartes, ainsi que créer et renommer des listes. Les données sont actualisées à l'ouverture, après une modification et sur demande.

Installe Trello depuis le Market de Nexus. Dans ses réglages, renseigne l'identifiant d'un client OAuth Trello public autorisé à lire et modifier les tableaux (`read:board:trello` et `write:board:trello`), avec cette URL de retour :

`http://127.0.0.1:17847/trello/oauth/callback`

L'add-on demande également `offline_access` pour renouveler la connexion. Les jetons sont conservés dans le trousseau macOS. Le port local 17847 est ouvert temporairement pendant la connexion, pour cinq minutes au maximum.

Depuis la racine de Nexus, `yarn build:trello-release` construit l'archive de distribution. Les tests peuvent être lancés avec `node --test addons/trello/server/*.test.mjs`.
