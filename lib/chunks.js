export const maxChunks = 600
export const maxPages = 500
export const maxRetrievedChunks = 5
export const customEmbeddingDimensions = 768
export const maxTextLength = 24_000
const minWords = 300
const maxWords = 500
const overlap = 50

export function validExcerpt(chunk) {
  if (!Number.isInteger(chunk?.pageNumber) || chunk.pageNumber < 1 || chunk.pageNumber > maxPages
    || typeof chunk.text !== 'string' || chunk.text.length > maxTextLength) return false
  const words = chunk.text.match(/\S+/g)?.length ?? 0
  return words > 0 && words <= maxWords
}

export function validChunk(chunk) {
  return validExcerpt(chunk)
    && typeof chunk.id === 'string' && chunk.id.trim().length > 0 && chunk.id.length <= 128
}

export function splitPage(text) {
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
