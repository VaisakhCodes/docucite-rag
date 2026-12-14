import { maxRetrievedChunks } from './chunks.js'

// The book's bold text is drawn eleven times. unpdf extracts each fragment
// separately, e.g. "self" x 11, "-", "at" x 11, "ten" x 11, "tion" x 11.
export function cleanDemoText(text) {
  return text.replace(/([a-zA-Z]{1,32}?)\1{10}/g, '$1')
}

const questionWords = new Set('a an the what how why when where is are do does can you explain work works'.split(' '))

function words(text) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

export function rankDemoChunks(question, scored) {
  const terms = words(question).filter(word => !questionWords.has(word))
  // Single words also match bare index entries. Keep their cosine ranking.
  const phrase = terms.length > 1 ? ` ${terms.join(' ')} ` : null
  // Only let a whole topic match tip close cosine scores. Page 97, for
  // example, trails the fifth attention result by less than 0.001.
  return scored.map(({ chunk, similarity }) => {
    // Dotted contents listings still compete on cosine, without a phrase bonus.
    const listing = /(?:\.\s*){4,}\d/.test(chunk.text)
    const exact = phrase && !listing && ` ${words(chunk.text).join(' ')} `.includes(phrase)
    return { chunk, score: similarity + (exact ? 0.01 : 0) }
  }).sort((a, b) => b.score - a.score)
    .slice(0, maxRetrievedChunks)
    .map(({ chunk }) => chunk)
}
