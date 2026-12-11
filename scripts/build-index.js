import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { extractText } from 'unpdf'

const pdfPath = new URL('../public/lbdl.pdf', import.meta.url)
const dataDirectory = new URL('../data/', import.meta.url)
const indexPath = new URL('demo-index.json', dataDirectory)
const model = 'models/gemini-embedding-001'
const embeddingUrl = `https://generativelanguage.googleapis.com/v1beta/${model}:embedContent`
const minWords = 300
const maxWords = 500
const overlap = 50
const requestDelay = 200

function splitPage(text) {
  const words = text.match(/\S+/g) ?? []
  if (!words.length) return []

  const chunks = []
  let remainingChunks = Math.max(1, Math.ceil((words.length - overlap) / (maxWords - overlap)))

  for (let start = 0; remainingChunks > 0; remainingChunks--) {
    // Share words across chunks so the final chunk reaches the minimum when possible.
    const remainingWords = words.length - start + (remainingChunks - 1) * overlap
    const size = Math.max(minWords, Math.ceil(remainingWords / remainingChunks))
    const end = start + size
    chunks.push(words.slice(start, end).join(' '))
    start = end - overlap
  }

  return chunks
}

async function embed(text, apiKey, id) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(embeddingUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ model, taskType: 'RETRIEVAL_DOCUMENT', content: { parts: [{ text }] } }),
      signal: AbortSignal.timeout(30_000),
    })
    const result = await response.json().catch(() => null)

    if (response.status === 429 && attempt < 3) {
      const retryInfo = result?.error?.details?.find((detail) => detail['@type'] === 'type.googleapis.com/google.rpc.RetryInfo')
      const retrySeconds = Number.parseFloat(retryInfo?.retryDelay) || 60
      const wait = Math.max(requestDelay, Math.ceil(retrySeconds * 1000))
      console.warn(`${id} hit the Gemini rate limit. Retrying in ${wait / 1000}s.`)
      await delay(wait)
      continue
    }

    if (!response.ok) {
      throw new Error(`Gemini embedding failed for ${id} (HTTP ${response.status}, ${result?.error?.status ?? response.statusText}).`)
    }

    const embedding = result?.embedding?.values
    if (!Array.isArray(embedding) || !embedding.length || !embedding.every(Number.isFinite)) {
      throw new Error(`Gemini returned an invalid embedding for ${id}.`)
    }

    return embedding
  }
}

async function buildIndex() {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) throw new Error('Set GEMINI_API_KEY to a free-tier Google AI Studio key.')

  const pdf = new Uint8Array(await readFile(pdfPath))
  const { text: pages, totalPages } = await extractText(pdf, { mergePages: false })
  const index = []

  for (const [pageIndex, pageText] of pages.entries()) {
    const pageNumber = pageIndex + 1
    const chunks = splitPage(pageText)
    if (!chunks.length) {
      console.log(`Page ${pageNumber}/${totalPages} is empty. Skipping.`)
      continue
    }

    console.log(`Page ${pageNumber}/${totalPages}: embedding ${chunks.length} chunk(s).`)
    for (const [chunkIndex, text] of chunks.entries()) {
      const id = `page-${pageNumber}-chunk-${chunkIndex + 1}`
      if (index.length) await delay(requestDelay)
      const embedding = await embed(text, apiKey, id)
      index.push({ id, pageNumber, text, embedding })
    }
  }

  await mkdir(dataDirectory, { recursive: true })
  const tempPath = new URL(`demo-index.${randomUUID()}.tmp`, dataDirectory)
  try {
    await writeFile(tempPath, `${JSON.stringify(index)}\n`, { flag: 'wx' })
    await rename(tempPath, indexPath)
  } finally {
    await rm(tempPath, { force: true })
  }
  console.log(`Saved ${index.length} chunks to data/demo-index.json.`)
}

try {
  await buildIndex()
} catch (error) {
  console.error('Index build failed.', error)
  process.exitCode = 1
}
