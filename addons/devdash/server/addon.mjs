import { handleApi as devdash } from './index.mjs'
import { handleApi as ports } from '../ports/index.mjs'
export { beforeStop, beforeRestart, afterRestart, beforeShutdown } from './index.mjs'
export async function handleApi(req, res) {
  return await devdash(req, res) || await ports(req, res)
}
