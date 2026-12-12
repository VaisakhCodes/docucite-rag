import process from 'node:process'
import { customEmbeddingDimensions, validChunk } from '../lib/chunks.js'
import { embeddingModel, googleRequest } from '../lib/google-api.js'
import { createRateLimiter } from '../lib/rate-limit.js'

const maxBatchChunks = 50
const rateLimit = createRateLimiter(30)

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }

  const retryAfter = rateLimit(req)
  if (retryAfter) {
    res.setHeader('Retry-After', String(retryAfter))
    return res.status(429).json({ error: 'Too many indexing requests. Please try again in a minute.' })
  }

  let chunks
  try {
    chunks = req.body?.chunks
  } catch {
    return res.status(400).json({ error: 'Invalid request body.' })
  }
  if (!Array.isArray(chunks) || !chunks.length || chunks.length > maxBatchChunks || !chunks.every(validChunk)) {
    return res.status(400).json({ error: `Provide 1–${maxBatchChunks} valid PDF text chunks.` })
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) return res.status(500).json({ error: 'PDF indexing is unavailable.' })

  try {
    const requests = chunks.map(({ text }) => ({
      model: `models/${embeddingModel}`,
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: customEmbeddingDimensions,
      content: { parts: [{ text }] },
    }))
    const result = await googleRequest(embeddingModel, 'batchEmbedContents', { requests }, apiKey)
    const embeddings = result?.embeddings
    if (!Array.isArray(embeddings) || embeddings.length !== chunks.length
      || !embeddings.every((embedding) => Array.isArray(embedding?.values)
        && embedding.values.length === customEmbeddingDimensions
        && embedding.values.every(Number.isFinite) && embedding.values.some((value) => value !== 0))) {
      throw new Error('Gemini returned invalid batch embeddings.')
    }

    const indexedChunks = chunks.map(({ id, pageNumber, text }, index) => ({
      id, pageNumber, text, embedding: embeddings[index].values,
    }))
    return res.status(200).json({ indexedChunks })
  } catch (error) {
    console.error('PDF indexing failed:', error.message)
    if (error.status === 429) {
      res.setHeader('Retry-After', '60')
      return res.status(429).json({ error: 'The embedding service rate limit was reached. Please try again shortly.' })
    }
    if (error.status === 503) {
      return res.status(503).json({ error: 'The embedding service is busy. Please try again shortly.' })
    }
    return res.status(502).json({ error: 'Could not index the PDF. Please try again.' })
  }
}
