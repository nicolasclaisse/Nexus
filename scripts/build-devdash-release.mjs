import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
execFileSync(process.execPath, [join(root, 'scripts/build-devdash-addon.mjs')], { cwd: root, stdio: 'inherit' })
const addon = join(root, '.build/addons/devdash'), manifest = JSON.parse(readFileSync(join(addon, 'qg-addon.json'), 'utf8'))
if (manifest.id !== 'devdash' || !/^\d+\.\d+\.\d+$/.test(manifest.version)) throw Error('Manifeste DevDash invalide.')
const output = join(root, '.release'); mkdirSync(output, { recursive: true })
const archive = join(output, `devdash-${manifest.version}.zip`)
execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', addon, archive], { cwd: root, stdio: 'inherit' })
const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex')
writeFileSync(`${archive}.sha256`, `${checksum}  devdash-${manifest.version}.zip\n`)
console.log(`Archive locale : ${archive}\nSHA-256 : ${checksum}`)
