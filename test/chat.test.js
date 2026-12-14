import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import test from 'node:test'
import handler from '../api/chat.js'
import { cleanDemoText, rankDemoChunks } from '../lib/demo-retrieval.js'

const index = JSON.parse(readFileSync(new URL('../data/demo-index.json', import.meta.url), 'utf8'))
const page = number => index.find(chunk => chunk.pageNumber === number)
const attention = 'How does self-attention work?'
const refusal = "I couldn't find that in the document."

test('exact topic breaks the observed cosine near-tie without expanding the five-page context', () => {
  // Rounded scores from the demo query, including an index entry on page 186.
  const scores = [[92, .7592], [93, .7348], [114, .7322], [95, .7311], [91, .731], [97, .7303], [186, .6468]]
  const scored = scores.map(([pageNumber, similarity]) => ({
    chunk: { pageNumber, text: cleanDemoText(page(pageNumber).text) }, similarity,
  }))
  const matches = rankDemoChunks(attention, scored)
  assert.deepEqual(matches.map(chunk => chunk.pageNumber), [92, 114, 97, 93, 95])
  assert.match(matches[1].text, /self-attention block/)
  assert.match(matches[2].text, /self-attention blocks/)
  assert.deepEqual(rankDemoChunks('unrelated topic', scored).map(c => c.pageNumber), [92, 93, 114, 95, 91])
})

// Exercise the actual handler and demo index offline. Only Google responses are stubbed.
async function ask(t, question, queryPage, answer, topChunks) {
  const previous = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = 'test'
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previous
  })
  let excerpts
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    if (url.endsWith(':embedContent')) {
      return Response.json({ embedding: { values: page(queryPage).embedding } })
    }
    const input = JSON.parse(JSON.parse(body).contents[0].parts[0].text)
    excerpts = input.excerpts
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer }] } }] })
  })
  const result = await handler({ method: 'POST', body: { question, topChunks } }, {
    status(code) { assert.equal(code, 200); return this },
    json(value) { return value },
  })
  assert.equal(excerpts.length, topChunks?.length ?? 5)
  return { result, excerpts }
}

const sources = [92, 93, 114].map(pageNumber => ({ pageNumber, text: cleanDemoText(page(pageNumber).text) }))

test('grouped page labels become individual clickable citations, with sorted unique sources', async t => {
  const answer = 'Information is combined globally [Page 114]. Attention weights the values [Page 92, 93].'
  const { result } = await ask(t, attention, null, answer, sources)
  assert.deepEqual(result, {
    answer: answer.replace('[Page 92, 93]', '[Page 92] [Page 93]'),
    citations: [92, 93, 114],
  })
})

test('the demo handler returns separate page links for a grouped self-attention answer', async t => {
  const { result, excerpts } = await ask(t, attention, 114, 'The input sequences are the same [Pages 114 and 97].')
  assert.match(excerpts[0], /self-attention block/)
  assert.deepEqual(result, {
    answer: 'The input sequences are the same [Page 114] [Page 97].',
    citations: [97, 114],
  })
})

for (const tag of ['[Page 92, 999]', '[Pages 92, invalid]', '[Page 92-93]']) {
  test('reject the entire answer for an invalid source ' + tag, async t => {
    const { result } = await ask(t, attention, null, 'First [Page 114]. Second ' + tag, sources)
    assert.deepEqual(result, { answer: refusal, citations: [] })
  })
}

test('single-word queries do not promote contents or index entries over relevant prose', () => {
  const scored = [41, 4, 179].map((pageNumber, i) => ({
    chunk: page(pageNumber), similarity: .73 - i * .001,
  }))
  assert.equal(rankDemoChunks('What is backpropagation?', scored)[0].pageNumber, 41)
})

test('demo backpropagation definition stays readable and cited', async t => {
  const answer = 'It combines the backward pass with gradient descent [Page 42].'
  const { result, excerpts } = await ask(t, 'What is backpropagation?', 42, answer)
  assert.match(excerpts[0], /is called backpropagation/)
  assert.deepEqual(result, { answer, citations: [42] })
})

test('the canteen question retains the exact refusal and no citations', async t => {
  const { result } = await ask(t, 'What is the canteen menu?', 10, refusal)
  assert.deepEqual(result, { answer: refusal, citations: [] })
})
