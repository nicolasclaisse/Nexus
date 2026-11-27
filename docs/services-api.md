# API locale des services

L'API Nexus écoute uniquement sur `127.0.0.1`, sur un port choisi au démarrage. Dans l'aperçu macOS actuel, son adresse est enregistrée dans `~/Library/Application Support/Nexus Release Preview/settings/api.json`, sous la forme `{ "origin": "http://127.0.0.1:PORT", "pid": 123 }`. Le fichier est privé au compte utilisateur. Il est supprimé à l'arrêt normal ; après un arrêt brutal, vérifier que le processus correspond toujours et que `GET /health` répond avec le même PID.

L'API est destinée aux programmes locaux de confiance du compte. Elle n'a pas de jeton d'authentification : elle vérifie l'adresse d'hôte et refuse les origines web étrangères.

- `GET /api/services` retourne `{ "services": [{ "id": "trello", "name": "Trello", "status": "running" }] }` pour les add-ons installés.
- `POST /api/services/{id}/restart` relance l'add-on indiqué avec le même cycle de vie que le bouton de Nexus et retourne `{ "id": "trello", "status": "running" }` après la relance.

Exemple, en remplaçant `PORT` par celui du fichier `api.json` :

```sh
curl --request POST http://127.0.0.1:PORT/api/services/trello/restart
```

Le service de Nexus lui-même ne peut pas être relancé par cette route. Une opération déjà en cours renvoie `409`, un service inconnu `404`, et une erreur de relance `502`. Si la requête expire, vérifier l'état avec `GET /api/services` avant de réessayer : la relance a pu se poursuivre.
