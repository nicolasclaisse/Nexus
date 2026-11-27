# Interface des add-ons officiels

Les add-ons officiels partagent `@qg/ui` : le thème Chakra et les couleurs viennent des mêmes tokens CSS que Nexus. Importer `@qg/ui/tokens.css`, `@qg/ui/settings.css` et utiliser `QgProvider` à la racine.

Pour les réglages, utiliser `SettingsDialog`, `SettingsLayout`, `SettingsField`, `SettingsActions` et `SettingsToolbar` depuis `@qg/ui/chakra`, avec les composants `Button`, `Input` et `Notice`. Les composants conservent le comportement propre à chaque add-on ; ils ne stockent pas les réglages.

Les add-ons sont construits et distribués séparément : leur build embarque cette version des composants. Une modification du socle visuel demande donc de reconstruire et publier chaque add-on concerné ; les add-ons déjà installés ne changent pas automatiquement.
