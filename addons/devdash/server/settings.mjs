import { access, mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join } from 'node:path'
import { QG_ROOT } from './discover.mjs'

const settingsFile = () => join(process.env.QG_ADDON_DATA || process.env.QG_SETTINGS_ROOT || join(QG_ROOT, '.settings'), 'devdash.json')
const defaults = () => ({ projectsRoot: dirname(QG_ROOT), command: '' })
export async function readSettings() {
  try {
    let raw
    try { raw = await readFile(settingsFile(), 'utf8') }
    catch (error) {
      if (error.code !== 'ENOENT' || !process.env.QG_ADDON_DATA || !process.env.QG_SETTINGS_ROOT) throw error
      raw = await readFile(join(process.env.QG_SETTINGS_ROOT, 'devdash.json'), 'utf8')
    }
    const value = JSON.parse(raw)
    if (typeof value.projectsRoot !== 'string' || !isAbsolute(value.projectsRoot) || typeof value.command !== 'string' || (value.command && !isAbsolute(value.command))) throw new Error('Réglages DevDash invalides.')
    return { projectsRoot: value.projectsRoot, command: value.command }
  } catch (error) { if (error.code === 'ENOENT') return defaults(); throw error }
}
export async function saveSettings(value) {
  if (!value || Object.keys(value).some(key => !['projectsRoot', 'command'].includes(key)) || typeof value.projectsRoot !== 'string' || !isAbsolute(value.projectsRoot) || typeof value.command !== 'string' || (value.command && !isAbsolute(value.command))) throw new Error('Indique des chemins absolus valides.')
  const projectsRoot = await realpath(value.projectsRoot)
  if (!(await stat(projectsRoot)).isDirectory()) throw new Error('Le dossier des projets est invalide.')
  const command = value.command ? await realpath(value.command) : ''
  if (command) { if (!(await stat(command)).isFile()) throw new Error('La commande DevDash est invalide.'); await access(command, constants.X_OK) }
  const file = settingsFile()
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify({ projectsRoot, command }, null, 2) + '\n', { mode: 0o600 })
  await rename(tmp, file)
  return { projectsRoot, command }
}

const selectionFile = () => join(process.env.QG_ADDON_DATA || process.env.QG_SETTINGS_ROOT || join(QG_ROOT, '.settings'), 'devdash-selection.json')
const validSelection = value => typeof value === 'string' && (value === '' || /^project:[a-zA-Z0-9][\w.-]{0,127}$/.test(value) || /^instance:\d+:\d+$/.test(value))
export async function readSelection() {
  try { const value = JSON.parse(await readFile(selectionFile(), 'utf8')); return validSelection(value.choice) ? value.choice : '' }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error }
}
let selectionQueue = Promise.resolve()
export function saveSelection(choice) {
  if (!validSelection(choice)) throw new Error('Sélection invalide.')
  const operation = selectionQueue.then(async () => {
    const file = selectionFile(); await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const tmp = `${file}.${randomUUID()}.tmp`
    await writeFile(tmp, JSON.stringify({ choice }) + '\n', { mode: 0o600 }); await rename(tmp, file)
    return choice
  })
  selectionQueue = operation.catch(() => {})
  return operation
}
