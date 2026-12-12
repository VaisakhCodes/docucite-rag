import { useEffect, useRef, useState } from 'react'
import { maxChunks, maxPages, splitPage, validChunk } from '../lib/chunks.js'
import './App.css'

const starters = [
  ['Concept', 'What is backpropagation?'],
  ['Architecture', 'How does self-attention work?'],
  ['Refusal test', 'What is the canteen menu?'],
]

function PageButton({ page, activePage, onSelect }) {
  return (
    <button className="page-chip" type="button" aria-current={page === activePage ? 'page' : undefined} onClick={() => onSelect(page)}>
      [Page {page}]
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
    return <article className="query" aria-label="Your question">{message.text}</article>
  }

  return (
    <article className="answer">
      <header className="answer-header">
        <h2>Grounded answer</h2>
        <button type="button" className="quiet-button" onClick={() => void copyAnswer()} aria-live="polite">{copyStatus}</button>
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
  const history = useRef(null)
  const blobUrl = document?.url
  const pdfUrl = `${blobUrl ?? '/lbdl.pdf'}#page=${activePage}`
  const chatDisabled = isLoading || Boolean(document && !indexedChunks.length)

  useEffect(() => {
    if (blobUrl) return () => URL.revokeObjectURL(blobUrl)
  }, [blobUrl])

  useEffect(() => () => indexing.current?.abort(), [])

  useEffect(() => {
    history.current.scrollTop = history.current.scrollHeight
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

        setDocument((current) => ({ ...current, pageCount: pdf.numPages }))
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

  const filename = document?.name ?? 'lbdl.pdf'
  const pageCount = document ? document.pageCount : 189
  const documentStatus = pageCount
    ? `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`
    : indexingStatus ? 'Reading PDF' : 'Unavailable'

  return (
    <main className="workspace" data-view={mobileView}>
      <nav className="view-switch" aria-label="Workspace view">
        <button type="button" aria-pressed={mobileView === 'chat'} aria-controls="chat-panel" onClick={() => setMobileView('chat')}>Chat</button>
        <button type="button" aria-pressed={mobileView === 'pdf'} aria-controls="pdf-panel" onClick={() => setMobileView('pdf')}>PDF Viewer</button>
      </nav>
      <section
        id="chat-panel"
        className="chat"
        aria-labelledby="chat-title"
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <header className="chat-header">
          <h1 id="chat-title">Docu<span>Cite</span></h1>
          <p className="mode-pill" role="status">{document ? 'Custom' : 'Demo'} <span aria-hidden="true">•</span> {documentStatus}</p>
          <div className="document-actions">
            <input type="file" accept=".pdf,application/pdf" hidden ref={fileInput} onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              void uploadPdf(file)
            }} />
            {!!messages.length && <button className="quiet-button" type="button" disabled={isLoading} onClick={() => {
              setMessages([])
              setError('')
            }}>Clear Chat</button>}
            {document && <button className="quiet-button" type="button" disabled={isLoading} onClick={() => switchDocument(null)}>Reset Demo</button>}
            <button className="upload-button" type="button" disabled={isLoading} onClick={() => fileInput.current.click()}>
              <span aria-hidden="true">↑</span> Upload PDF
            </button>
          </div>
        </header>

        <div className="history" ref={history} role="log" aria-label="Chat history">
          {messages.length === 0 && (
            <div className="empty-state">
              <div className="welcome">
                <p className="document-name">{document?.name ?? 'The Little Book of Deep Learning'}</p>
                <h2>{document ? 'Ask your PDF.' : 'Ask the book.'}</h2>
                <p className="welcome-copy">Answers come only from the loaded PDF. Follow any page citation to read the passage in context.</p>
              </div>
              {!document && (
                <div className="starter-list" aria-label="Starter questions" role="group">
                  {starters.map(([tag, prompt]) => (
                    <button key={tag} type="button" disabled={chatDisabled} onClick={() => void ask(prompt)}>
                      <span className="starter-tag">{tag}</span>
                      <span>{prompt}</span>
                      <span className="starter-arrow" aria-hidden="true">↗</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {messages.map((message, position) => (
            <Message key={position} message={message} activePage={activePage} onSelect={selectPage} />
          ))}
          {isLoading && <p className="loading" role="status"><span aria-hidden="true" />Retrieving top chunks &amp; verifying citations...</p>}
          {indexingStatus && <p className="loading" role="status"><span aria-hidden="true" />{indexingStatus}</p>}
          {error && <p className="chat-error" role="alert">{error}</p>}
        </div>

        <div className="composer">
          <form className="question-form" onSubmit={handleSubmit}>
            <textarea
              rows={1}
              aria-label="Question"
              aria-describedby="composer-hint"
              placeholder={document ? `Ask anything about ${document.name}` : 'Ask a question about the document…'}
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
            <button className="send" type="submit" disabled={chatDisabled || !question.trim()}>
              Send <span aria-hidden="true">↑</span>
            </button>
          </form>
          <p id="composer-hint" className="composer-hint">Enter to send · Shift + Enter for a new line</p>
        </div>
        {isDragging && <div className="drop-overlay"><div><strong>Drop PDF to open</strong><span>Up to 5 MB · {maxPages} pages</span></div></div>}
      </section>

      <section id="pdf-panel" className="viewer" aria-labelledby="viewer-title">
        <header className="viewer-header">
          <h2 id="viewer-title" aria-live="polite">{filename}</h2>
          <a href={pdfUrl} target="_blank" rel="noopener noreferrer">
            Open PDF in new tab <span aria-hidden="true">↗</span>
          </a>
        </header>
        <div className="viewer-frame">
          <iframe key={pdfUrl} src={pdfUrl} title="Document Viewer" />
        </div>
      </section>
    </main>
  )
}

export default App
