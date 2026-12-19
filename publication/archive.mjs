import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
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

function archiveDraft(entry, bytes) {
  const ordered = [...catalog, entry].sort((left, right) => left.id.localeCompare(right.id))
  validateGuidelines(ordered)
  writeFileSync(archiveDirectory + '/' + entry.id + '.pdf', bytes, { flag: 'wx' })
  rewritePublishedArchive(docs, ordered, worker)
  console.log('New draft archived:', entry.id)
}

function acceptPreparedDraft(id, existing, preview) {
  const pdf = new URL('./prepared/' + id + '.pdf', import.meta.url)
  const record = new URL('./prepared/' + id + '.build.json', import.meta.url)
  if (existing && !preview && !existsSync(pdf) && !existsSync(record)) {
    console.log('Original PDF already archived:', id)
    return
  }
  assert.ok(existsSync(pdf) && existsSync(record),
    '請先用 SKH-LUNGCA-LAYOUT-01 母版組版，登錄同版號的 PDF 和 build.json。')
  const entry = JSON.parse(readFileSync(record, 'utf8'))
  assert.equal(entry.templateId, 'SKH-LUNGCA-LAYOUT-01')
  assert.equal(entry.versionId, id)
  assert.ok(calendarDate(entry.checkedOn), 'Invalid source check date')
  assert.match(entry.baseSha256, /^[a-f0-9]{64}$/)
  assert.ok(Number.isInteger(entry.pages) && entry.pages >= 37, '36 core pages and revision record required')
  assert.ok(Array.isArray(entry.changedPages) && entry.changedPages.every(
    page => Number.isInteger(page) && page >= 3 && page <= 36) &&
    new Set(entry.changedPages).size === entry.changedPages.length, 'Invalid revised page numbers')
  const bytes = readFileSync(pdf)
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
  assert.equal(entry.sha256, sha256(bytes), 'The PDF differs from the recorded build')
  if (existing) assert.equal(existing.sha256, entry.sha256, 'Use a new revision ID')
  const info = flags => execFileSync('pdfinfo', [...flags, fileURLToPath(pdf)], {
    encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}
  })
  const meta = info(['-custom'])
  assert.match(meta, /^SKHLayoutID:\s*SKH-LUNGCA-LAYOUT-01\s*$/m)
  assert.doesNotMatch(meta, /^SKHState:\s*format-proof\s*$/m)
  assert.equal(meta.match(/^Title:\s*(.+)$/m)?.[1].split(' | ')[0], id)
  const geometry = info(['-f', '1', '-l', String(entry.pages)])
  assert.equal(Number(geometry.match(/^Pages:\s*(\d+)$/m)?.[1]), entry.pages)
  const dimensions = [...geometry.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/mg)]
  assert.ok(dimensions.length === entry.pages && dimensions.every(([, w, h]) =>
    Math.abs(Number(w) - 792) < .25 && Math.abs(Number(h) - 612) < .25), 'Every page must be landscape Letter')
  if (preview || existing) {
    console.log(preview ? 'Fixed-layout PDF check passed:' : 'Original PDF already archived:', id)
    return
  }
  archiveDraft({ id, checkedOn: entry.checkedOn, sha256: entry.sha256, approval: null,
    templateId: entry.templateId, baseSha256: entry.baseSha256, changedPages: entry.changedPages }, bytes)
}

async function generate(id, preview) {
  assert.match(id, /^SKH-LUNGCA-\d{4}\.0[1-4](?:-R\d{2})?-DRAFT$/, 'Enter a draft version ID')
  const preserved = catalog.find(entry => entry.id === id)
  if (id !== 'SKH-LUNGCA-2026.04-DRAFT') {
    acceptPreparedDraft(id, preserved, preview)
    return
  }
  const source = new URL('./source/' + id + '.html', import.meta.url)
  if (!existsSync(source)) {
    throw Error('尚未登錄此版本經查核的編輯底稿：publication/source/' + id + '.html')
  }
  const sourceDigest = sha256(readFileSync(source))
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

  archiveDraft({id, checkedOn, sha256: sha256(bytes), approval: null, sourceSha256: sourceDigest}, bytes)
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
