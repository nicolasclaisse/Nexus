// Local distribution candidate. It is not signed for public distribution.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const electron = createRequire(import.meta.url)('electron')
const output = join(root, '.release'), destination = join(output, 'Nexus.app'), archive = join(output, 'Nexus-Preview-macos.zip')
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} a échoué (${result.status})`)
}
if (process.platform !== 'darwin') throw Error('La construction de l’app macOS nécessite macOS.')
if (existsSync(destination) && spawnSync('pgrep', ['-f', join(destination, 'Contents/MacOS/Electron')]).status === 0) throw Error('Ferme QG Preview avant de reconstruire.')
run('yarn', ['build:electron'])
// These remain outside the app bundle and are only used by this local preview.
for (const addon of ['devdash', 'github', 'markdown', 'trello']) run('yarn', [`build:${addon}-release`])
mkdirSync(output, { recursive: true })
const staging = mkdtempSync(join(output, '.build-')), bundle = join(staging, 'Nexus.app')
let old
try {
  run('cp', ['-cR', resolve(dirname(electron), '../..'), bundle])
  const resources = join(bundle, 'Contents/Resources'), appDir = join(resources, 'app'), project = join(appDir, 'project')
  for (const dir of ['native/electron', 'server', 'src', 'node_modules/@qg/http', '.electron-test/web']) mkdirSync(join(project, dir), { recursive:true })
  const nativeFiles = ['main.mjs','server.mjs','app-manager.mjs','app-worker.mjs','addon-registry.mjs','official-addons.mjs','service-supervisor.mjs','policy.mjs','preload.cjs','music-preload.cjs','local-addon-directory.mjs']
  for (const file of nativeFiles) cpSync(join(root, 'native/electron', file), join(project, 'native/electron', file))
  // The public shell contains no private built-in modules. Add-ons are loaded separately.
  writeFileSync(join(project, 'native/electron/app-catalog.mjs'), "export const APPS = Object.freeze({})\nexport const appForPath = () => null\nexport const appForModule = () => null\n")
  cpSync(join(root, 'src/conversation-url.js'), join(project, 'src/conversation-url.js'))
  for (const file of ['static.mjs','app-order.mjs']) cpSync(join(root,'server',file), join(project,'server',file))
  cpSync(join(root,'packages/http'), join(project,'node_modules/@qg/http'), { recursive:true })
  cpSync(join(root,'.electron-test/web'), join(project,'.electron-test/web'), { recursive:true })
  for (const dependency of ['yauzl', 'pend']) cpSync(join(root, 'node_modules', dependency), join(project, 'node_modules', dependency), { recursive:true })
  writeFileSync(join(project,'package.json'), '{"type":"module"}\n')
  writeFileSync(join(appDir,'package.json'), JSON.stringify({name:'qg-release-preview',productName:'Nexus',version:'0.1.0',type:'module',main:'bootstrap.mjs'}))
  writeFileSync(join(appDir,'runtime.json'), JSON.stringify({variant:'release',bundleProject:true,previewAddonsRoot:join(root,'.build/addons')}))
  writeFileSync(join(appDir,'bootstrap.mjs'), "import { join } from 'node:path'\nimport { pathToFileURL } from 'node:url'\ntry { await import(pathToFileURL(join(process.resourcesPath, 'app/project/native/electron/main.mjs')).href) } catch (error) { console.error('[nexus:startup]', error); throw error }\n")
  const plist = join(bundle,'Contents/Info.plist')
  for (const [key,value] of [['CFBundleName','Nexus'],['CFBundleDisplayName','Nexus'],['CFBundleIdentifier','local.nexus.release-preview']]) {
    const exists = spawnSync('plutil',['-extract',key,'raw','-o','-',plist]).status === 0
    run('plutil',[exists ? '-replace' : '-insert',key,'-string',value,plist])
  }
  run(process.execPath, [join(root, 'scripts/build-app-icon.mjs'), join(resources, 'AppIcon.icns')])
  run('plutil', ['-replace', 'CFBundleIconFile', '-string', 'AppIcon', plist])
  run('codesign',['--force','--deep','--sign','-','--preserve-metadata=entitlements,flags',bundle])
  run('codesign',['--verify','--deep','--strict',bundle])
  const builtZip = join(staging,'Nexus-Preview-macos.zip')
  run('ditto',['-c','-k','--sequesterRsrc','--keepParent',bundle,builtZip])
  if (existsSync(destination)) { old = join(staging,'previous.app'); renameSync(destination,old) }
  renameSync(bundle,destination)
  renameSync(builtZip,archive)
  const hash = spawnSync('shasum', ['-a', '256', archive], { encoding:'utf8' })
  if (hash.status !== 0 || !/^[a-f0-9]{64}/.test(hash.stdout)) throw Error('Calcul SHA-256 impossible.')
  writeFileSync(`${archive}.sha256`, `${hash.stdout.slice(0, 64)}  Nexus-Preview-macos.zip\n`)
  console.log(`Candidat local : ${destination}\nArchive : ${archive}\nSignature locale uniquement ; distribution publique non prête.`)
} catch (error) {
  if (old && !existsSync(destination)) renameSync(old,destination)
  throw error
} finally { if (!old || existsSync(destination)) rmSync(staging,{recursive:true,force:true}) }
