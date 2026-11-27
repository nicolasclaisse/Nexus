# Add-ons

Les add-ons locaux et officiels utilisent le même socle.

## Socle local v1

Un dossier de confiance contient un fichier `qg-addon.json` :

```json
{
  "id": "exemple",
  "name": "Exemple",
  "version": "1.0.0",
  "apiVersion": 1,
  "frontend": "web",
  "backend": "server.mjs"
}
```

`frontend` désigne un dossier contenant `index.html` et ses ressources statiques. `backend` est facultatif ; s'il est présent, c'est un module `.mjs` qui exporte une fonction asynchrone `handleApi(req, res)` : elle renvoie `true` après avoir répondu, ou `false` si la route ne lui appartient pas. Les chemins sont relatifs au dossier de l'add-on et ne peuvent pas en sortir. Les routes de l'add-on utilisent `/api/addons/<id>/...`. L'interface est chargée depuis le serveur local propre à l'add-on, dans un cadre sur une origine distincte ; elle peut appeler ses routes avec des URL relatives.

Ajouter le dossier dans **Réglages → Add-ons locaux**. Un add-on local est du code de confiance : son service s'exécute avec les droits du compte utilisateur, il ne constitue pas une isolation de sécurité ni un système de permissions. Seuls les dossiers de confiance doivent être ajoutés. Le QG valide le manifeste et les chemins, protège les identifiants des apps intégrées et conserve la liste des add-ons dans son profil. Les dossiers ne sont pas copiés ; leur disparition ou une modification du manifeste sont signalées au prochain démarrage.

Le service est démarré à l'ouverture, visible dans **Services** et peut être arrêté ou relancé. `QG_ADDON_DATA` contient le chemin du dossier de données propre à l'add-on dans le profil du QG. Retirer un add-on l'arrête et le retire de la liste ; son dossier et ses données sont conservés.

Le Market propose DevDash, GitHub et Markdown à partir de leurs releases GitHub. Les mises à jour automatiques, les permissions granulaires et les comptes partagés restent à développer. Les modules personnels peuvent être installés depuis un dossier local et ne sont pas inclus dans ce dépôt.

## Panneau au survol

Un add-on peut déclarer une page HTML dans son dossier `frontend` :

```json
"hoverPanel": { "entry": "mini.html", "width": 350, "height": 160 }
```

Les dimensions sont exprimées en pixels CSS (largeur de 180 à 600, hauteur de 100 à 500). Nexus affiche la page au survol ou au focus de l'icône, ajuste sa position et gère sa fermeture. La page est chargée sur l'origine de l'add-on, dans un cadre isolé. Le module `@qg/ui/hover-panel` permet de demander `hoverPanel.hold()`, `hoverPanel.hide()` ou `hoverPanel.dismiss()` ; l'add-on doit intégrer ce module à son build. Il peut écouter Échap pour fermer le panneau.

Pendant que la vue YouTube Music reste dans Nexus, `hoverPanel.music` fournit un adaptateur réservé à cet add-on (`getState`, `subscribe`, `command`). Il ne s'agit pas encore d'une API musicale générique. Un add-on local reste du code de confiance et ne bénéficie pas de permissions granulaires.

## Connexions web persistantes

Un add-on peut déclarer les services web qu'il utilise dans son manifeste :

```json
"connections": [{
  "id": "exemple",
  "name": "Exemple",
  "loginUrl": "https://login.example.com/",
  "hosts": ["login.example.com", "app.example.com"]
}]
```

Les URL doivent utiliser HTTPS et chaque domaine, y compris ceux utilisés pour les redirections de connexion, doit figurer explicitement dans `hosts`. Nexus ouvre la connexion dans une fenêtre Chromium isolée, conserve sa session entre les redémarrages et permet de l'effacer dans Réglages. Les mots de passe sont saisis sur le site ; aucun mot de passe ou cookie n'est transmis via le SDK. Le même identifiant de connexion utilise la même session entre add-ons. L'identifiant `google` reprend la session YouTube Music existante.

Un add-on peut appeler `openConnection('exemple')` depuis `@qg/ui/connections`. Pour intégrer un site de la liste dans son interface, `mountConnectionView(element, 'exemple', 'https://app.example.com/')` affiche une vue Chromium au-dessus de l'élément et renvoie une fonction de nettoyage. La vue doit être nettoyée à sa destruction. Les domaines de connexion sont propres à chaque add-on : le partage d'une session ne donne pas accès aux domaines déclarés uniquement par un autre add-on. Un service qui exige une authentification externe à sa liste de domaines peut nécessiter une déclaration complémentaire ; les protections et restrictions du fournisseur continuent de s'appliquer.
