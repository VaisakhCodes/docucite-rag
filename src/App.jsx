import { useEffect, useRef, useState } from 'react'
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
  const pending = useRef(false)
  const history = useRef(null)
  const viewer = useRef(null)
  const pdfUrl = `/lbdl.pdf#page=${activePage}`

  useEffect(() => {
    history.current.scrollTop = history.current.scrollHeight
  }, [messages, isLoading, error])

  function selectPage(page) {
    setActivePage(page)
    if (window.matchMedia('(max-width: 760px)').matches) {
      viewer.current.scrollIntoView({ block: 'start' })
    }
  }

  async function ask(prompt) {
    const text = prompt.trim()
    if (!text || pending.current) return

    pending.current = true
    setIsLoading(true)
    setError('')
    setQuestion('')
    setMessages((previous) => [...previous, { role: 'user', text }])

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text }),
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
          <div>
            <h1 id="chat-title">DocuCite</h1>
            <p>The Little Book of Deep Learning — Grounded RAG</p>
          </div>
        </header>

        <div className="history" ref={history} role="log" aria-label="Chat history">
          {messages.length === 0 && (
            <div className="welcome">
              <span className="welcome-mark" aria-hidden="true">[ ]</span>
              <h2>Ask the book</h2>
              <p>Explore the document and jump to the source behind each answer.</p>
            </div>
          )}
          {messages.map((message, position) => (
            <Message key={position} message={message} onSelect={selectPage} />
          ))}
          {isLoading && <p className="loading" role="status"><span aria-hidden="true" />Searching the document…</p>}
          {error && <p className="chat-error" role="alert">{error}</p>}
        </div>

        <div className="composer">
          <div className="starter-list" aria-label="Starter questions" role="group">
            {starters.map((starter) => (
              <button key={starter} type="button" disabled={isLoading} onClick={() => void ask(starter)}>
                {starter}
              </button>
            ))}
          </div>
          <form className="question-form" onSubmit={handleSubmit}>
            <input
              aria-label="Question"
              placeholder="Ask a question about the document…"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
            <button className="send" type="submit" disabled={isLoading || !question.trim()}>
              Send <span aria-hidden="true">↑</span>
            </button>
          </form>
        </div>
      </section>

      <section className="viewer" ref={viewer} aria-labelledby="viewer-title">
        <header className="viewer-header">
          <h2 id="viewer-title" aria-live="polite">Viewing Page {activePage}</h2>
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
