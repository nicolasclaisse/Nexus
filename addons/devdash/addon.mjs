// Manifest for the first QG add-on. The server entry points are relative to the
// project root while the add-on loader is still being extracted from the hub.
export default Object.freeze({
  id: 'devdash',
  name: 'DevDash et Ports',
  version: '0.1.0',
  contract: 1,
  prefixes: ['/api/devdash/', '/api/ports'],
  services: ['addons/devdash/server/index.mjs', 'addons/devdash/ports/index.mjs'],
})
