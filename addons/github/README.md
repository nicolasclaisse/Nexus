# Add-on GitHub

GitHub affiche les PR et les tâches CI des dépôts sélectionnés dans ses réglages. Chaque dépôt possède sa branche cible pour l'action de mise à jour des PR. Les réglages sont stockés dans les données de l'add-on, sans jeton.

L'add-on utilise GitHub CLI (`gh`) et son compte actif sur le Mac. Si aucun compte n'est connecté, les réglages acceptent un jeton personnel classique : `gh auth login --with-token` requiert les droits `repo`, `read:org` et `gist`. La connexion modifie la configuration GitHub CLI du compte macOS, partagée avec les autres usages de `gh`. GitHub CLI utilise le trousseau système lorsqu'il est disponible et peut sinon stocker le jeton dans son fichier de configuration.

Les listes sont actualisées à la demande. Les actions de mise à jour s'appliquent uniquement aux PR de l'utilisateur connecté et à la branche cible configurée pour chaque dépôt.
