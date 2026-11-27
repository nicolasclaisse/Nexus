import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'

export async function initialAddonDirectory(file, home) {
  try {
    const { directory } = JSON.parse(await readFile(file, 'utf8'))
    if (typeof directory !== 'string' || !isAbsolute(directory)) return home
    const resolved = await realpath(directory)
    return (await stat(resolved)).isDirectory() ? resolved : home
  } catch { return home }
}
export async function rememberAddonDirectory(file, directory) {
  if (typeof directory !== 'string' || !isAbsolute(directory)) throw new Error('Dossier invalide.')
  const resolved = await realpath(directory)
  if (!(await stat(resolved)).isDirectory()) throw new Error('Dossier invalide.')
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify({ directory: resolved }) + '\n', { mode: 0o600 })
  await rename(temporary, file)
}
