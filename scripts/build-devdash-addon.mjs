import { cpSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const target = join(root, '.build/addons/devdash')
mkdirSync(join(target, 'node_modules/@qg'), { recursive: true })
for (const part of ['server', 'ports']) cpSync(join(root, 'addons/devdash', part), join(target, part), { recursive: true, filter: path => !path.endsWith('.test.mjs') })
cpSync(join(root, 'packages/http'), join(target, 'node_modules/@qg/http'), { recursive: true })
cpSync(join(root, 'addons/devdash/qg-addon.json'), join(target, 'qg-addon.json'))
const build = spawnSync(join(root, 'node_modules/.bin/vite'), ['build', join(root, 'addons/devdash'), '--outDir', join(target, 'web'), '--emptyOutDir'], { cwd: root, stdio:'inherit' })
if (build.error) throw build.error
if (build.status !== 0) throw new Error(`Construction DevDash échouée (${build.status})`)
console.log(`Add-on DevDash prêt : ${target}`)
