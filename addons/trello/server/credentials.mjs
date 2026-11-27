import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { userInfo } from 'node:os'

const execute = promisify(execFile)
const defaultService = 'nexus.addon.trello.credentials'
const chunkSize = 1400

export function createCredentialsStore({ keychain = '', username = userInfo().username, service = defaultService } = {}) {
  if (!/^[a-zA-Z0-9._-]+$/.test(username) || !/^[a-zA-Z0-9._-]+$/.test(service) || (keychain && !/^[a-zA-Z0-9/._-]+$/.test(keychain))) throw new Error('Configuration du trousseau invalide.')
  let queue = Promise.resolve()
  const serial = operation => { const result = queue.then(operation); queue = result.catch(() => {}); return result }
  const readEntry = async name => {
    try {
      const { stdout } = await execute('/usr/bin/security', ['find-generic-password', '-a', username, '-s', name, '-w', ...(keychain ? [keychain] : [])], { maxBuffer: 65536 })
      return stdout.trim()
    } catch (error) { if (error.code === 44) return null; throw new Error('Impossible de lire la connexion dans le trousseau.') }
  }
  const deleteEntry = async name => {
    try { await execute('/usr/bin/security', ['delete-generic-password', '-a', username, '-s', name, ...(keychain ? [keychain] : [])]) }
    catch (error) { if (error.code !== 44) throw new Error('Impossible de supprimer la connexion du trousseau.') }
  }
  const writeEntry = async (name, value) => {
    if (!/^[a-zA-Z0-9._-]+$/.test(name) || !/^[a-zA-Z0-9+/=]+$/.test(value)) throw new Error('Données du trousseau invalides.')
    await new Promise((resolve, reject) => {
      const child = spawn('/usr/bin/security', ['-i'], { stdio: ['pipe', 'ignore', 'pipe'] })
      let errors = ''
      child.stderr.on('data', value => { errors += value.toString().slice(0, 1024) })
      child.once('error', () => reject(new Error('Impossible d’enregistrer la connexion dans le trousseau.')))
      child.once('close', code => code === 0 && !/error|could not/i.test(errors) ? resolve() : reject(new Error('Impossible d’enregistrer la connexion dans le trousseau.')))
      child.stdin.end(`add-generic-password -U -a ${username} -s ${name} -w ${value}${keychain ? ` ${keychain}` : ''}\n`)
    })
  }
  const decode = value => { try { return JSON.parse(Buffer.from(value, 'base64').toString('utf8')) } catch { return null } }
  const manifest = async () => {
    const raw = await readEntry(service)
    if (!raw) return null
    const value = decode(raw)
    if (value?.version === 1 && /^[a-f0-9-]{36}$/.test(value.id || '') && Number.isInteger(value.count) && value.count > 0 && value.count <= 100) return value
    return value?.token ? { legacy: value } : null
  }
  const chunkName = (id, index) => `${service}.${id}.${index}`
  const removeChunks = async value => { if (value?.id) for (let index = 0; index < value.count; index++) await deleteEntry(chunkName(value.id, index)) }
  const read = async () => {
    const value = await manifest()
    if (value?.legacy) return value.legacy
    if (!value) return null
    const chunks = []
    for (let index = 0; index < value.count; index++) { const part = await readEntry(chunkName(value.id, index)); if (!part) throw new Error('Connexion incomplète dans le trousseau.'); chunks.push(part) }
    const result = decode(chunks.join(''))
    if (!result?.token) throw new Error('Connexion invalide dans le trousseau.')
    return result
  }
  const save = async value => {
    const encoded = Buffer.from(JSON.stringify(value)).toString('base64')
    const count = Math.ceil(encoded.length / chunkSize)
    if (!count || count > 100) throw new Error('Connexion trop volumineuse pour le trousseau.')
    const old = await manifest(), next = { version: 1, id: randomUUID(), count }
    try {
      for (let index = 0; index < count; index++) await writeEntry(chunkName(next.id, index), encoded.slice(index * chunkSize, (index + 1) * chunkSize))
      const parts = []
      for (let index = 0; index < count; index++) parts.push(await readEntry(chunkName(next.id, index)))
      if (parts.join('') !== encoded) throw new Error('Impossible de vérifier la connexion dans le trousseau.')
      await writeEntry(service, Buffer.from(JSON.stringify(next)).toString('base64'))
    } catch (error) { await removeChunks(next).catch(() => {}); throw error }
    await removeChunks(old).catch(() => {})
  }
  const remove = async () => { const old = await manifest(); await deleteEntry(service); await removeChunks(old) }
  return { read: () => serial(read), save: value => serial(() => save(value)), remove: () => serial(remove) }
}

const store = createCredentialsStore()
export const readCredentials = () => store.read()
export const saveCredentials = value => store.save(value)
export const deleteCredentials = () => store.remove()
