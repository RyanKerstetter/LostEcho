import fs from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/** Serves the built page from a folder. Only plain files inside that folder can be reached. */
export async function servePage(folder: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const root = path.resolve(folder)
  let wanted: string
  try {
    wanted = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  } catch {
    response.writeHead(400).end('Bad address')
    return
  }
  const file = path.join(root, wanted === '/' ? 'index.html' : wanted)
  const type = TYPES[path.extname(file)]
  if (!type || !file.startsWith(root + path.sep)) {
    response.writeHead(404).end('Not found')
    return
  }
  try {
    const body = await fs.readFile(file)
    // Built files have a fingerprint in their name, so they can be kept forever. The page itself must stay fresh.
    const caching = wanted.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    response.writeHead(200, { 'content-type': type, 'cache-control': caching }).end(body)
  } catch {
    const missing = wanted === '/' ? 'The page has not been built. Run "npm run build" first.' : 'Not found'
    response.writeHead(404).end(missing)
  }
}
