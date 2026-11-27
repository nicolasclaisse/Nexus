import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const id = process.argv[2] || 'github'
if (!['github', 'markdown', 'trello'].includes(id)) throw Error('Add-on inconnu.')
const addon = join(root, `.build/addons/${id}`)
rmSync(addon, { recursive: true, force: true })
mkdirSync(join(addon, 'node_modules/@qg'), { recursive: true })
cpSync(join(root, `addons/${id}/server`), join(addon, 'server'), { recursive: true, filter: path => !path.endsWith('.test.mjs') })
cpSync(join(root, 'packages/http'), join(addon, 'node_modules/@qg/http'), { recursive: true, filter: path => !path.endsWith('.test.mjs') })
if (id === 'github') cpSync(join(root, 'node_modules/yaml'), join(addon, 'node_modules/yaml'), { recursive: true })
cpSync(join(root, `addons/${id}/qg-addon.json`), join(addon, 'qg-addon.json'))
execFileSync(join(root, 'node_modules/.bin/vite'), ['build', join(root, `addons/${id}`), '--outDir', join(addon, 'web'), '--emptyOutDir'], { cwd: root, stdio: 'inherit' })
const manifest = JSON.parse(readFileSync(join(addon, 'qg-addon.json'), 'utf8'))
if (manifest.id !== id || !/^\d+\.\d+\.\d+$/.test(manifest.version)) throw Error('Manifeste invalide.')
const output = join(root, '.release'); mkdirSync(output, { recursive: true })
const archive = join(output, `${id}-${manifest.version}.zip`)
execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', addon, archive], { cwd: root, stdio: 'inherit' })
const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex')
writeFileSync(`${archive}.sha256`, `${checksum}  ${id}-${manifest.version}.zip\n`)
console.log(`Archive locale : ${archive}\nSHA-256 : ${checksum}`)
