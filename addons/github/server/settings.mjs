import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const directory = () => process.env.QG_ADDON_DATA
export async function readSettings() {
  if (!directory()) return { repositories: [] }
  try { return JSON.parse(await readFile(join(directory(), 'github.json'), 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return { repositories: [] }; throw error }
}
export async function saveSettings(value) {
  if (!directory() || !value || !Array.isArray(value.repositories) || value.repositories.length > 100) throw Error('Liste des dépôts invalide.')
  const seen = new Set()
  const repositories = value.repositories.map(item => {
    if (!item || typeof item.repo !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(item.repo) || typeof item.base !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(item.base)) throw Error('Dépôt ou branche invalide.')
    const key = item.repo.toLowerCase(); if (seen.has(key)) throw Error('Dépôt en double.'); seen.add(key)
    return { repo: item.repo, base: item.base }
  })
  await mkdir(directory(), { recursive: true, mode: 0o700 })
  const target = join(directory(), 'github.json'), temp = `${target}.${randomUUID()}.tmp`
  await writeFile(temp, JSON.stringify({ repositories }, null, 2) + '\n', { mode: 0o600 }); await rename(temp, target)
  return { repositories }
}
