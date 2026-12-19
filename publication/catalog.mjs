import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const catalogSlot = /<script type="application\/json" id="guideline-catalog">[^<]*<\/script>/
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function embedCatalog(html, versions) {
  const content = JSON.stringify(versions).replaceAll('<', '\\u003c')
  const slot = '<script type="application/json" id="guideline-catalog">' + content + '</script>'
  if (catalogSlot.test(html)) return html.replace(catalogSlot, () => slot)
  assert.ok(html.includes('</body>'), 'Missing HTML body')
  return html.replace('</body>', () => slot + '</body>')
}

export function rewritePublishedArchive(directory, versions, workerSource) {
  const home = directory + '/index.html'
  writeFileSync(directory + '/guidelines/catalog.json', JSON.stringify(versions, null, 2) + '\n')
  const previousHome = readFileSync(home, 'utf8')
  assert.ok(catalogSlot.test(previousHome), 'Deploy an app build that reads the version catalog first')
  writeFileSync(home, embedCatalog(previousHome, versions))

  const paths = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && !['.nojekyll', 'sw.js'].includes(entry.name))
    .map(entry => entry.parentPath.slice(directory.length + 1) + '/' + entry.name)
    .map(path => path.replace(/^\//, ''))
    .sort()
  const hash = createHash('sha256')
  for (const path of paths) hash.update(path).update(readFileSync(directory + '/' + path))
  const revision = hash.update(workerSource).digest('hex').slice(0, 16)
  writeFileSync(directory + '/sw.js',
    'const PREFIX="lung-navigator-v4:"+self.registration.scope+":", CACHE=PREFIX+"' +
    revision + '", SHELL=' + JSON.stringify(paths) + ';\n' + workerSource)
}
