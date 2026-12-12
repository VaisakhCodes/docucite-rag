import { useEffect, useRef, useState } from 'react'
import { maxChunks, maxPages, splitPage, validChunk } from '../lib/chunks.js'
import './App.css'

const starters = [
  'What is backpropagation?',
  'How does self-attention work?',
  'What is the canteen menu?',
]

function PageButton({ page, onSelect }) {
  return (
    <button className="page-chip" type="button" onClick={() => onSelect(page)}>
      [Page {page}]
    </button>
  )
}

function Message({ message, onSelect }) {
  const isAssistant = message.role === 'assistant'

  return (
    <article className={`message message--${message.role}`}>
      <h2>{isAssistant ? 'DocuCite' : 'You'}</h2>
      <div className="message-text">
        {isAssistant
          ? message.text.split(/(\[Page [1-9]\d*\])/g).map((part, position) =>
              position % 2
                ? <PageButton key={position} page={Number(part.slice(6, -1))} onSelect={onSelect} />
                : part,
            )
          : message.text}
      </div>
      {isAssistant && message.citations.length > 0 && (
        <div className="sources">
          <span>Sources:</span>
          {message.citations.map((page) => <PageButton key={page} page={page} onSelect={onSelect} />)}
        </div>
      )}
    </article>
  )
}

function App() {
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const [activePage, setActivePage] = useState(1)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [document, setDocument] = useState(null)
  const [indexedChunks, setIndexedChunks] = useState([])
  const [indexingStatus, setIndexingStatus] = useState('')
  const pending = useRef(false)
  const indexing = useRef(null)
  const fileInput = useRef(null)
  const history = useRef(null)
  const viewer = useRef(null)
  const blobUrl = document?.url
  const pdfUrl = `${blobUrl ?? '/lbdl.pdf'}#page=${activePage}`
  const chatDisabled = isLoading || Boolean(document && !indexedChunks.length)

  useEffect(() => {
    if (blobUrl) return () => URL.revokeObjectURL(blobUrl)
  }, [blobUrl])

  useEffect(() => () => indexing.current?.abort(), [])

  useEffect(() => {
    history.current.scrollTop = history.current.scrollHeight
  }, [messages, isLoading, error, indexingStatus])

  function switchDocument(nextDocument) {
    indexing.current?.abort()
    setDocument(nextDocument)
    setIndexedChunks([])
    setIndexingStatus('')
    setActivePage(1)
    setMessages([])
    setQuestion('')
    setError('')
  }

  async function uploadPdf(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || pending.current) return

    if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')
      || !file.size || file.size > 5 * 1024 * 1024) {
      setError('Choose a PDF file up to 5 MB.')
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

        setIndexingStatus(`Indexing ${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}…`)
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
      if (!chunks.length) throw new Error('This PDF has no selectable text to index.')
      if (chunks.length > maxChunks) throw new Error(`This PDF exceeds the ${maxChunks}-chunk limit. Try fewer pages.`)
      if (!chunks.every(validChunk)) throw new Error('This PDF contains text that is too long to index.')

      const response = await fetch('/api/embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chunks }),
        signal,
      })
      const data = await response.json().catch(() => null)
      if (signal.aborted) return
      if (!response.ok || !Array.isArray(data?.indexedChunks) || data.indexedChunks.length !== chunks.length) {
        throw new Error(data?.error || 'Could not index this PDF. Please try again.')
      }
      setIndexedChunks(data.indexedChunks)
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
    if (window.matchMedia('(max-width: 760px)').matches) {
      viewer.current.scrollIntoView({ block: 'start' })
    }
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
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(document ? { question: text, customChunks: indexedChunks } : { question: text }),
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

  return (
    <main className="workspace">
      <section className="chat" aria-labelledby="chat-title">
        <header className="chat-header">
          <span className="brand-mark" aria-hidden="true">[ ]</span>
          <div className="chat-heading">
            <h1 id="chat-title">DocuCite</h1>
            <p>{document?.name ?? 'The Little Book of Deep Learning — Grounded RAG'}</p>
          </div>
          <div className="document-actions">
            <input type="file" accept=".pdf,application/pdf" hidden ref={fileInput} onChange={uploadPdf} />
            <button type="button" disabled={isLoading} onClick={() => fileInput.current.click()}>Upload PDF</button>
            {document && (
              <button type="button" disabled={isLoading} onClick={() => switchDocument(null)}>Reset to Demo PDF</button>
            )}
          </div>
        </header>

        <div className="history" ref={history} role="log" aria-label="Chat history">
          {messages.length === 0 && (
            <div className="welcome">
              <span className="welcome-mark" aria-hidden="true">[ ]</span>
              <h2>{document ? 'Ask your PDF' : 'Ask the book'}</h2>
              <p>Explore the document and jump to the source behind each answer.</p>
            </div>
          )}
          {messages.map((message, position) => (
            <Message key={position} message={message} onSelect={selectPage} />
          ))}
          {isLoading && <p className="loading" role="status"><span aria-hidden="true" />Searching the document…</p>}
          {indexingStatus && <p className="loading" role="status"><span aria-hidden="true" />{indexingStatus}</p>}
          {error && <p className="chat-error" role="alert">{error}</p>}
        </div>

        <div className="composer">
          {!document && <div className="starter-list" aria-label="Starter questions" role="group">
            {starters.map((starter) => (
              <button key={starter} type="button" disabled={isLoading} onClick={() => void ask(starter)}>
                {starter}
              </button>
            ))}
          </div>}
          <form className="question-form" onSubmit={handleSubmit}>
            <input
              aria-label="Question"
              placeholder={document ? `Ask anything about ${document.name}` : 'Ask a question about the document…'}
              disabled={Boolean(document && !indexedChunks.length)}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
            <button className="send" type="submit" disabled={chatDisabled || !question.trim()}>
              Send <span aria-hidden="true">↑</span>
            </button>
          </form>
        </div>
      </section>

      <section className="viewer" ref={viewer} aria-labelledby="viewer-title">
        <header className="viewer-header">
          <h2 id="viewer-title" aria-live="polite">{document?.name ?? 'lbdl.pdf'}</h2>
          <a href={pdfUrl} target="_blank" rel="noopener noreferrer">
            Open PDF in new tab <span aria-hidden="true">↗</span>
          </a>
        </header>
        <iframe key={pdfUrl} src={pdfUrl} title="Document Viewer" />
      </section>
    </main>
  )
}

export default App
