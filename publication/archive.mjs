import assert from 'node:assert/strict'
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { calendarDate, validateGuidelines } from './guidelines.ts'
import { rewritePublishedArchive, sha256 } from './catalog.mjs'

const docs = resolve('docs')
const archiveDirectory = docs + '/guidelines'
const catalog = JSON.parse(readFileSync(archiveDirectory + '/catalog.json', 'utf8'))
const worker = readFileSync(new URL('./worker.js', import.meta.url), 'utf8')
validateGuidelines(catalog)

for (const entry of catalog) {
  const pdf = readFileSync(archiveDirectory + '/' + entry.id + '.pdf')
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', entry.id)
  assert.equal(sha256(pdf), entry.sha256, 'The archived PDF was changed: ' + entry.id)
}

function currentQuarter() {
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date())
  const [year, month] = now.split('-')
  return 'SKH-LUNGCA-' + year + '.0' + Math.ceil(Number(month) / 3) + '-DRAFT'
}

async function render(source, expectedId) {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1123, height: 794 } })
    await context.route('**/*', route => route.request().url() === source.href ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(source.href)
    await page.evaluate(() => document.fonts.ready)
    const checkedOn = await page.locator('meta[name="guideline-checked-on"]').getAttribute('content')
    assert.ok(calendarDate(checkedOn ?? ''), 'The source needs its documented clinical review date')
    assert.equal(await page.locator('meta[name="guideline-id"]').getAttribute('content'), expectedId)
    const sizes = await page.locator('.page').evaluateAll(pages => pages.map(page => {
      const footer = page.querySelector('footer')
      if (!footer || !footer.textContent.includes('未生效')) return -1
      const contentEnd = Math.max(...[...page.children]
        .filter(child => child !== footer).map(child => child.getBoundingClientRect().bottom))
      return footer.getBoundingClientRect().top - contentEnd
    }))
    assert.ok(sizes.length && sizes.every(gap => gap >= 8), 'Check page layout and draft labels')
    assert.match(await page.locator('body').innerText(), /院內審閱稿/)
    const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
    return { bytes, checkedOn }
  } finally {
    await browser.close()
  }
}

async function generate(id, preview) {
  assert.match(id, /^SKH-LUNGCA-\d{4}\.0[1-4](?:-R\d{2})?-DRAFT$/, 'Enter a draft version ID')
  const source = new URL('./source/' + id + '.html', import.meta.url)
  if (!existsSync(source)) {
    throw Error('尚未登錄此版本經查核的編輯底稿：publication/source/' + id + '.html')
  }
  const sourceDigest = sha256(readFileSync(source))
  const preserved = catalog.find(entry => entry.id === id)
  if (preserved) {
    assert.equal(preserved.sourceSha256, sourceDigest, 'The source changed. Assign a new revision ID.')
    if (!preview) {
      console.log('Original PDF already archived:', id)
      return
    }
  }

  const { bytes, checkedOn } = await render(source, id)
  if (preview) {
    console.log('Draft PDF preview passed:', id, bytes.length, 'bytes')
    return
  }

  const entry = { id, checkedOn, sha256: sha256(bytes), approval: null, sourceSha256: sourceDigest }
  const ordered = [...catalog, entry].sort((left, right) => left.id.localeCompare(right.id))
  validateGuidelines(ordered)
  writeFileSync(archiveDirectory + '/' + id + '.pdf', bytes, { flag: 'wx' })
  rewritePublishedArchive(docs, ordered, worker)
  console.log('New draft archived:', id)
}

switch (process.argv[2]) {
  case 'generate':
    await generate(process.env.LUNG_GUIDELINE_VERSION || currentQuarter(), false)
    break
  case 'preview':
    await generate(process.env.LUNG_GUIDELINE_VERSION || currentQuarter(), true)
    break
  case 'update-site':
    rewritePublishedArchive(docs, catalog, worker)
    break
  default:
    throw Error('Expected generate, preview, or update-site')
}
