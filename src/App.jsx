import { useEffect, useRef, useState } from 'react'
import {
  customEmbeddingDimensions, maxChunks, maxPages, maxRetrievedChunks, maxTextLength, splitPage, validChunk,
} from '../lib/chunks.js'
import './App.css'
import Icon from './Icon.jsx'
import PdfReader from './PdfReader.jsx'
import SurfacePlot from './SurfacePlot.jsx'

const starters = [
  ['Concept', 'What is backpropagation?'],
  ['Architecture', 'How does self-attention work?'],
  ['Refusal Test', 'What is the canteen menu?'],
]
const maxFileMb = 50
const batchSize = 40
const batchPauseMs = 300

function pause(ms, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

async function indexBatches(chunks, pageCount, signal, setStatus) {
  const batchCount = Math.ceil(chunks.length / batchSize)
  const indexed = []
  for (let batch = 0; batch < batchCount; batch++) {
    signal.throwIfAborted()
    const status = `Indexing ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} (batch ${batch + 1} of ${batchCount})`
    setStatus(`${status}...`)
    const group = chunks.slice(batch * batchSize, (batch + 1) * batchSize)
    const sendBatch = () => fetch('/api/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chunks: group }),
      signal,
    })

    let response = await sendBatch()
    if (response.status === 429) {
      const retrySeconds = Number(response.headers.get('Retry-After')) || 60
      await response.body?.cancel()
      setStatus(`${status}. Rate limit reached, retrying in ${retrySeconds}s...`)
      await pause(retrySeconds * 1000, signal)
      setStatus(`${status}...`)
      response = await sendBatch()
    }
    const data = await response.json().catch(() => null)
    signal.throwIfAborted()
    if (!response.ok || !Array.isArray(data?.indexedChunks)
      || data.indexedChunks.length !== group.length
      || !data.indexedChunks.every((chunk, index) => chunk?.id === group[index].id)) {
      throw new Error(data?.error || `Could not index batch ${batch + 1} of ${batchCount}. Please try again.`)
    }
    indexed.push(...data.indexedChunks)
    if (batch + 1 < batchCount) await pause(batchPauseMs, signal)
  }
  return indexed
}

async function retrieveCustomChunks(question, indexedChunks) {
  if (question.length > maxTextLength) throw new Error(`Keep the question under ${maxTextLength + 1} characters.`)

  const response = await fetch('/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chunks: [{ id: 'query', pageNumber: 0, text: question }] }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || 'Could not embed the question. Please try again.')

  const query = data?.indexedChunks?.[0]?.embedding
  const queryNorm = Array.isArray(query) && query.length === customEmbeddingDimensions
    ? Math.sqrt(query.reduce((sum, value) => sum + value * value, 0))
    : 0
  if (!queryNorm || !Number.isFinite(queryNorm)) throw new Error('Received an invalid question embedding.')

  return indexedChunks.map(({ pageNumber, text, embedding }) => {
    let dot = 0
    let magnitudeSquared = 0
    for (const [dimension, value] of embedding.entries()) {
      dot += value * query[dimension]
      magnitudeSquared += value * value
    }
    return { pageNumber, text, score: dot / (queryNorm * Math.sqrt(magnitudeSquared)) }
  }).sort((a, b) => b.score - a.score)
    .slice(0, maxRetrievedChunks)
    .map(({ pageNumber, text }) => ({ pageNumber, text }))
}

const repositoryUrl = 'https://github.com/VaisakhCodes/docucite-rag'
const pipeline = [
  'Split and embed each page',
  'Find the five closest passages',
  'Answer with page citations',
]
const stack = ['React', 'Vite', 'Vanilla CSS', 'Vercel Functions', 'Gemini API']

function HowItWorks({ dialogRef }) {
  return (
    <dialog
      ref={dialogRef}
      className="pipeline-dialog"
      id="how-it-works"
      aria-labelledby="pipeline-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
    >
      <div className="pipeline-card">
        <header className="pipeline-header">
          <h2 id="pipeline-title">How it works</h2>
          <form method="dialog">
            <button className="quiet-button dialog-close" aria-label="Close how it works">×</button>
          </form>
        </header>
        <ol className="pipeline-steps">
          {pipeline.map((step, index) => (
            <li key={step}>
              <span className="step-number" aria-hidden="true">{index + 1}.</span>
              {step}
              {index < pipeline.length - 1 && <span className="step-arrow" aria-hidden="true" />}
            </li>
          ))}
        </ol>
        <ul className="pipeline-notes">
          <li><strong>Checking the source.</strong> DocuCite uses cosine similarity to find passages that match your question. If they lack an answer, it replies “I couldn't find that in the document.”</li>
          <li><strong>Using your own PDF.</strong> Open a PDF with selectable text, up to {maxFileMb} MB and {maxPages} pages. Your browser extracts the text with <code>unpdf</code> and sends up to {maxChunks} chunks for embedding. The index stays in this tab.</li>
        </ul>
        <footer className="pipeline-footer">
          <ul className="stack-tags" aria-label="Technology stack">
            {stack.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <a href={repositoryUrl} target="_blank" rel="noopener noreferrer">View repo <span aria-hidden="true">↗</span></a>
        </footer>
      </div>
    </dialog>
  )
}

function PageButton({ page, activePage, onSelect }) {
  return (
    <button className="page-chip" type="button" aria-label={`Open page ${page}`} aria-current={page === activePage ? 'page' : undefined} onClick={() => onSelect(page)}>
      p. {page}
    </button>
  )
}

function Message({ message, activePage, onSelect }) {
  const [copyStatus, setCopyStatus] = useState('Copy')

  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(message.text)
      setCopyStatus('Copied')
    } catch {
      setCopyStatus('Copy failed')
    }
  }

  if (message.role === 'user') {
    return <article className="query" aria-label="Your question"><h2>Question</h2>{message.text}</article>
  }

  return (
    <article className="answer">
      <header className="answer-header">
        <h2><Icon name="book" />{message.citations.length ? 'Grounded answer' : 'No matching passage'}</h2>
        <button type="button" className="quiet-button" onClick={() => void copyAnswer()} aria-live="polite"><Icon name="copy" size={15} />{copyStatus}</button>
      </header>
      <div className="message-text">
        {message.text.split(/(\[Page [1-9]\d*\])/g).map((part, position) =>
          position % 2
            ? <PageButton key={position} page={Number(part.slice(6, -1))} activePage={activePage} onSelect={onSelect} />
            : part,
        )}
      </div>
      <footer className="sources">
        <span>Sources</span>
        {message.citations.length
          ? message.citations.map((page) => <PageButton key={page} page={page} activePage={activePage} onSelect={onSelect} />)
          : <span className="no-sources">No cited pages</span>}
      </footer>
    </article>
  )
}

function App() {
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const [activePage, setActivePage] = useState(1)
  const [selection, setSelection] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [document, setDocument] = useState(null)
  const [indexedChunks, setIndexedChunks] = useState([])
  const [indexingStatus, setIndexingStatus] = useState('')
  const [mobileView, setMobileView] = useState('chat')
  const [isDragging, setIsDragging] = useState(false)
  const dragDepth = useRef(0)
  const pending = useRef(false)
  const indexing = useRef(null)
  const fileInput = useRef(null)
  const infoDialog = useRef(null)
  const history = useRef(null)
  const blobUrl = document?.url
  const pdfUrl = `${blobUrl ?? '/lbdl.pdf'}#page=${activePage}`
  const chatDisabled = isLoading || Boolean(document && !indexedChunks.length)

  useEffect(() => {
    if (blobUrl) return () => URL.revokeObjectURL(blobUrl)
  }, [blobUrl])

  useEffect(() => () => indexing.current?.abort(), [])

  useEffect(() => {
    history.current.scrollTop = messages.length || error || indexingStatus ? history.current.scrollHeight : 0
  }, [messages, isLoading, error, indexingStatus, mobileView])

  function switchDocument(nextDocument) {
    indexing.current?.abort()
    setDocument(nextDocument)
    setIndexedChunks([])
    setIndexingStatus('')
    setActivePage(1)
    setMessages([])
    setQuestion('')
    setError('')
    setMobileView('chat')
  }

  async function uploadPdf(file) {
    if (!file || pending.current) return

    if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')
      || !file.size || file.size > maxFileMb * 1024 * 1024) {
      setError(`Choose a PDF file up to ${maxFileMb} MB.`)
      return
    }

    const pdfFile = file.type ? file : file.slice(0, file.size, 'application/pdf')
    switchDocument({ name: file.name, url: URL.createObjectURL(pdfFile) })
    const controller = new AbortController()
    indexing.current = controller
    const { signal } = controller
    setIndexingStatus('Reading PDF…')

    try {
      const { extractText, getDocumentProxy } = await import('unpdf')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (signal.aborted) return

      const pdf = await getDocumentProxy(bytes)
      let pages
      try {
        if (signal.aborted) return
        if (pdf.numPages > maxPages) {
          switchDocument(null)
          setError(`Choose a PDF with at most ${maxPages} pages.`)
          return
        }

        setIndexingStatus(`Extracting text from ${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}…`)
        const extracted = await extractText(pdf, { mergePages: false })
        pages = extracted.text
      } finally {
        await pdf.loadingTask.destroy()
      }
      if (signal.aborted) return

      const chunks = pages.flatMap((pageText, pageIndex) => splitPage(pageText).map((text, chunkIndex) => ({
        id: `page-${pageIndex + 1}-chunk-${chunkIndex + 1}`,
        pageNumber: pageIndex + 1,
        text,
      })))
      if (!chunks.length) throw new Error('No selectable text found in this PDF (scanned image-only PDFs are not supported).')
      if (chunks.length > maxChunks) throw new Error(`This PDF exceeds the ${maxChunks}-chunk limit. Try fewer pages.`)
      if (!chunks.every(validChunk)) throw new Error('This PDF contains text that is too long to index.')

      const indexed = await indexBatches(chunks, pages.length, signal, setIndexingStatus)
      if (!signal.aborted) setIndexedChunks(indexed)
    } catch (uploadError) {
      if (!signal.aborted) setError(uploadError.message || 'Could not read this PDF.')
    } finally {
      if (indexing.current === controller) {
        indexing.current = null
        if (!signal.aborted) setIndexingStatus('')
      }
    }
  }

  function selectPage(page) {
    setActivePage(page)
    setSelection((previous) => previous + 1)
    if (window.matchMedia('(max-width: 900px)').matches) setMobileView('pdf')
  }

  function handleDragEnter(event) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current += 1
    if (!pending.current) setIsDragging(true)
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (!dragDepth.current) setIsDragging(false)
  }

  function handleDragOver(event) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = pending.current ? 'none' : 'copy'
  }

  function handleDrop(event) {
    event.preventDefault()
    dragDepth.current = 0
    setIsDragging(false)
    void uploadPdf(event.dataTransfer.files[0])
  }

  async function ask(prompt) {
    const text = prompt.trim()
    if (!text || pending.current || chatDisabled) return

    pending.current = true
    setIsLoading(true)
    setError('')
    setQuestion('')
    setMessages((previous) => [...previous, { role: 'user', text }])

    try {
      const payload = { question: text }
      if (document) payload.topChunks = await retrieveCustomChunks(text, indexedChunks)
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || typeof data?.answer !== 'string' || !Array.isArray(data.citations)) {
        throw new Error(data?.error || 'Could not get an answer. Please try again.')
      }

      setMessages((previous) => [...previous, {
        role: 'assistant',
        text: data.answer,
        citations: data.citations,
      }])
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      pending.current = false
      setIsLoading(false)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    void ask(question)
  }

  const filename = document?.name ?? 'lbdl.pdf'

  return (
    <div className="workspace wrap" data-view={mobileView}>
      <a href="#question" className="skip-link" onClick={() => setMobileView('chat')}>Skip to question</a>
      <nav className="view-switch" aria-label="Workspace view">
        <button type="button" aria-pressed={mobileView === 'chat'} aria-controls="chat-panel" onClick={() => setMobileView('chat')}>Chat</button>
        <button type="button" aria-pressed={mobileView === 'pdf'} aria-controls="pdf-panel" onClick={() => setMobileView('pdf')}>PDF Viewer</button>
      </nav>
      <section
        id="chat-panel"
        className="chat panel"
        aria-labelledby="chat-title"
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <header className="chat-header">
          <div id="chat-title" className="wordmark">
            <svg width="32" height="30" viewBox="0 0 32 30" aria-hidden="true" fill="currentColor">
              <path d="M1 5.5 5 7v16l10 4v2L1 24zM31 5.5 27 7v16l-10 4v2l14-5z" />
              <path d="M7 1.5q5 1 8 5v18q-3-3-8-4zm18 0q-5 1-8 5v18q3-3 8-4z" />
            </svg>
            DocuCite
          </div>
          <div className="document-actions">
            <button className="quiet-button help" type="button" aria-label="How it works" title="How it works" aria-haspopup="dialog" aria-controls="how-it-works" onClick={() => infoDialog.current.showModal()}><Icon name="help" /><span>How it works</span></button>
            <a
              className="github-link"
              href={repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View source on GitHub"
              title="View source on GitHub"
            >
              <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
            </a>
            <input type="file" accept=".pdf,application/pdf" hidden ref={fileInput} onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              void uploadPdf(file)
            }} />
            <button className="upload-button" type="button" disabled={isLoading} onClick={() => fileInput.current.click()}>
              <Icon name="upload" size={16} /> Upload PDF
            </button>
          </div>
        </header>

        {(document || messages.length > 0) && (
          <div className="session-actions">
            {messages.length ? <h1 title={filename}>{filename}</h1> : <span title={filename}>{filename}</span>}
            {!!messages.length && <button className="quiet-button" type="button" disabled={isLoading} onClick={() => {
              setMessages([])
              setError('')
            }}>Clear Chat</button>}
            {document && <button className="quiet-button" type="button" disabled={isLoading} onClick={() => switchDocument(null)}>Reset Demo</button>}
          </div>
        )}

        <div className="history" ref={history} role="log" aria-label="Chat history">
          {messages.length === 0 && (
            <div className="empty-state" data-enter="">
              <div className="welcome">
                <p className="eyebrow"><Icon name="book" size={16} /> {document ? 'Uploaded document' : 'Current document'}</p>
                <h1>{document?.name ?? 'The Little Book of Deep Learning'}</h1>
                <div className="byline">
                  {!document && <span>François Fleuret</span>}
                  {(!document || indexedChunks.length > 0) && <span className="indexed">Indexed</span>}
                </div>
                {!document && <SurfacePlot />}
                {document && !chatDisabled && <p className="guide">Ask a question below, then follow a page citation to check the passage.</p>}
              </div>
              {!document && (
                <div className="starter-list" aria-labelledby="starter-label" role="group">
                  <p id="starter-label">Suggested questions</p>
                  {starters.map(([tag, prompt]) => (
                    <button key={tag} type="button" disabled={chatDisabled} onClick={() => void ask(prompt)}>
                      <span className="starter-tag">{tag}</span>
                      <span>{prompt}</span>
                      <Icon name="arrow" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {messages.map((message, position) => (
            <Message key={position} message={message} activePage={activePage} onSelect={selectPage} />
          ))}
          {isLoading && <p className="loading" role="status"><span aria-hidden="true" /><span className="retrieval-status">Finding passages and checking citations…</span></p>}
          {indexingStatus && <p className="loading" role="status"><span aria-hidden="true" />{indexingStatus}</p>}
          {error && <p className="chat-error" role="alert">{error}</p>}
        </div>

        <div className="composer">
          <form className="question-form" onSubmit={handleSubmit}>
            <textarea
              id="question"
              rows={1}
              aria-label="Question"
              aria-describedby="composer-hint"
              placeholder={document ? `Ask about ${document.name}…` : 'Ask a question about the book…'}
              disabled={Boolean(document && !indexedChunks.length)}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void ask(question)
                }
              }}
            />
            <div className="composer-actions">
              <label htmlFor="question"><Icon name="source" size={15} /> Grounded in this PDF</label>
              <button className="send" type="submit" disabled={chatDisabled || !question.trim()}>
                Send <Icon name="send" size={16} />
              </button>
            </div>
          </form>
          <p id="composer-hint" className="composer-hint"><kbd>Enter</kbd> to send <span>·</span> <kbd>Shift + Enter</kbd> for a new line</p>
        </div>
        {isDragging && <div className="drop-overlay"><div><strong>Drop PDF to open</strong><span>Up to {maxFileMb} MB · {maxPages} pages</span></div></div>}
      </section>

      <PdfReader key={blobUrl ?? 'demo'} source={blobUrl ?? '/lbdl.pdf'} filename={filename}
        pdfUrl={pdfUrl} activePage={activePage} setActivePage={setActivePage} selection={selection} />
      <HowItWorks dialogRef={infoDialog} />
    </div>
  )
}

export default App
