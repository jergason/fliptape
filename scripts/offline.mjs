import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'

const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => (entry.parentPath + '/' + entry.name).replaceAll('\\', '/').replace(/^dist\//, ''))
  .sort()
const version = createHash('sha256')
for (const file of files) version.update(file).update(await readFile('dist/' + file))
const worker = await readFile('scripts/worker.js', 'utf8')
const hash = version.update(worker).digest('hex').slice(0, 16)
await writeFile('dist/sw.js', `const version = '${hash}'\nconst files = ${JSON.stringify(files)}\n${worker}`)
