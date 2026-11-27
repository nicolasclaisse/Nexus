import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'
import { readManifest } from './addon-registry.mjs'

const repository = 'nicolasclaisse/Nexus'
const catalog = Object.freeze(Object.fromEntries(['devdash', 'github', 'markdown', 'trello'].map(id => [id, { prefix: `addon/${id}/v`, archive: version => `${id}-${version}.zip` }])))
const maxArchive = 100 * 1024 * 1024, maxExtracted = 250 * 1024 * 1024
const compare = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] }

async function readResponse(response, limit) {
  if (!response.ok || !response.body) throw new Error(`Téléchargement impossible (HTTP ${response.status}).`)
  const chunks = []; let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > limit) throw new Error('Fichier téléchargé trop volumineux.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function github(url, fetcher, limit) {
  const response = await fetcher(url, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) })
  return readResponse(response, limit)
}

export async function findRelease(id, fetcher = fetch) {
  const item = catalog[id]
  if (!item) throw new Error('Add-on officiel inconnu.')
  const releases = []
  for (let page = 1; page <= 10; page++) {
    const list = JSON.parse((await github(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`, fetcher, 5 * 1024 * 1024)).toString('utf8'))
    if (!Array.isArray(list)) throw new Error('Catalogue des releases invalide.')
    releases.push(...list)
    if (list.length < 100) break
  }
  const candidates = releases.filter(release => !release.draft && !release.prerelease && typeof release.tag_name === 'string' && release.tag_name.startsWith(item.prefix) && /^\d+\.\d+\.\d+$/.test(release.tag_name.slice(item.prefix.length)))
  candidates.sort((a, b) => compare(b.tag_name.slice(item.prefix.length), a.tag_name.slice(item.prefix.length)))
  const release = candidates[0]
  if (!release) throw new Error('Aucune release officielle de cet add-on n’est disponible pour le moment.')
  const version = release.tag_name.slice(item.prefix.length)
  const asset = release.assets?.find(value => value.name === item.archive(version))
  if (!asset || typeof asset.browser_download_url !== 'string' || !asset.browser_download_url.startsWith(`https://github.com/${repository}/releases/download/`)) throw new Error('Archive de la release introuvable.')
  if (!/^sha256:[0-9a-f]{64}$/.test(asset.digest || '')) throw new Error('Empreinte SHA-256 de la release indisponible.')
  return { id, version, url: asset.browser_download_url, sha256: asset.digest.slice(7) }
}

async function extractArchive(buffer, destination, id) {
  const zip = await new Promise((resolveZip, reject) => yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error, value) => error ? reject(error) : resolveZip(value)))
  let total = 0, count = 0
  const seen = new Set()
  try {
    await new Promise((resolveZip, reject) => {
      zip.on('error', reject)
      zip.on('end', resolveZip)
      zip.on('entry', entry => {
        ;(async () => {
          if (++count > 10000) throw Error('Archive trop volumineuse.')
          const name = entry.fileName
          if (name.startsWith('__MACOSX/')) { zip.readEntry(); return }
          if (!name.startsWith(`${id}/`) || name.includes('\\') || name.split('/').some(part => part === '..' || part === '.')) throw Error('Chemin d’archive invalide.')
          const mode = (entry.externalFileAttributes >>> 16) & 0o170000
          if (mode && mode !== 0o100000 && mode !== 0o040000) throw Error('Type de fichier interdit dans l’archive.')
          total += entry.uncompressedSize
          if (total > maxExtracted) throw Error('Archive décompressée trop volumineuse.')
          const target = resolve(destination, name.slice(id.length + 1))
          if (target !== destination && !target.startsWith(destination + sep)) throw Error('Chemin d’archive invalide.')
          if (name.endsWith('/')) await mkdir(target, { recursive: true })
          else {
            if (seen.has(target)) throw Error('Fichier dupliqué dans l’archive.')
            seen.add(target); await mkdir(dirname(target), { recursive: true })
            const stream = await new Promise((ok, fail) => zip.openReadStream(entry, (error, value) => error ? fail(error) : ok(value)))
            await pipeline(stream, createWriteStream(target, { flags: 'wx', mode: 0o600 }))
          }
          zip.readEntry()
        })().catch(reject)
      })
      zip.readEntry()
    })
  } finally { zip.close() }
}

export async function installOfficialAddon(id, parent, fetcher = fetch) {
  const release = await findRelease(id, fetcher)
  const archive = await github(release.url, fetcher, maxArchive)
  if (createHash('sha256').update(archive).digest('hex') !== release.sha256) throw new Error('L’empreinte de l’archive ne correspond pas à la release.')
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(parent, '.install-'))
  let destination
  try {
    await extractArchive(archive, staging, id)
    const manifest = readManifest(staging)
    if (manifest.id !== id || manifest.version !== release.version) throw Error('Le manifeste ne correspond pas à la release.')
    destination = join(parent, `${release.version}-${randomUUID()}`)
    await rename(staging, destination)
    return destination
  } finally { await rm(staging, { recursive: true, force: true }) }
}

// The local preview uses separately built add-ons until releases are published.
export async function installPreviewAddon(id, root, parent) {
  if (!catalog[id]) throw new Error('Add-on officiel inconnu.')
  const source = join(root, id)
  const manifest = readManifest(source)
  if (manifest.id !== id) throw new Error('Le manifeste ne correspond pas à l’add-on demandé.')
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(parent, '.install-'))
  try {
    await cp(source, staging, { recursive: true })
    const copied = readManifest(staging)
    if (copied.id !== id || copied.version !== manifest.version) throw new Error('Le manifeste de l’add-on copié est invalide.')
    const destination = join(parent, `${manifest.version}-${randomUUID()}`)
    await rename(staging, destination)
    return destination
  } finally { await rm(staging, { recursive: true, force: true }) }
}
