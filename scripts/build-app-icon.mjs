import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const output = process.argv[2] && resolve(process.argv[2])
if (!output || !output.endsWith('.icns')) throw Error('Indiquer un fichier .icns de destination.')
const catalog = join(root, 'native/Assets.xcassets/AppIcon.appiconset')
const { images } = JSON.parse(readFileSync(join(catalog, 'Contents.json'), 'utf8'))
const staging = mkdtempSync(join(tmpdir(), 'nexus-icon-')), iconset = join(staging, 'AppIcon.iconset')
try {
  mkdirSync(iconset)
  for (const image of images) cpSync(join(catalog, image.filename), join(iconset, image.filename))
  mkdirSync(dirname(output), { recursive: true })
  const result = spawnSync('iconutil', ['-c', 'icns', iconset, '-o', output], { stdio:'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Compilation de l’icône impossible.')
} finally { rmSync(staging, { recursive: true, force: true }) }
