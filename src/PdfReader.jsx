import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'

function Tool({ label, icon, children, ...props }) {
  return (
    <button type="button" className="reader-tool" aria-label={label} title={label} {...props}>
      {icon ? <Icon name={icon} /> : children}
    </button>
  )
}

// Only keep canvases for the current page and its immediate neighbors.
function Page({ pdf, number, onError }) {
  const canvas = useRef(null)
  useEffect(() => {
    let disposed = false
    let task
    let page
    async function draw() {
      page = await pdf.getPage(number)
      if (disposed) return
      const size = page.getViewport({ scale: 1 })
      const scale = 2200 / Math.max(size.width, size.height)
      const viewport = page.getViewport({ scale })
      const target = canvas.current
      target.width = viewport.width
      target.height = viewport.height
      task = page.render({ canvas: target, viewport })
      await task.promise
    }
    draw().catch(() => {
      if (!disposed) onError(true)
    })
    return () => {
      disposed = true
      task?.cancel()
      page?.cleanup()
    }
  }, [pdf, number, onError])

  return <canvas ref={canvas} role="img" aria-label={`PDF page ${number}`} />
}

export default function PdfReader({ source, filename, pdfUrl, activePage, setActivePage, selection }) {
  const [pdf, setPdf] = useState(null)
  const [failed, setFailed] = useState(false)
  const [native, setNative] = useState(false)
  const [zoom, setZoom] = useState(100)
  const panel = useRef(null)
  const viewport = useRef(null)
  const current = useRef(activePage)
  const showNative = native || failed
  const count = pdf?.numPages
  const perPage = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    let proxy
    async function open() {
      const { getDocumentProxy, registerImageDecoders } = await import('unpdf')
      registerImageDecoders()
      const response = await fetch(source, { signal: controller.signal })
      if (!response.ok) throw new Error('Unable to open PDF')
      proxy = await getDocumentProxy(new Uint8Array(await response.arrayBuffer()))
      if (controller.signal.aborted) {
        await proxy.loadingTask.destroy()
        return
      }
      setPdf(proxy)
    }
    // On phones the reader starts in a hidden tab. Load it once, on first use.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.width) return
      observer.disconnect()
      open().catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    })
    observer.observe(panel.current)
    return () => {
      observer.disconnect()
      controller.abort()
      proxy?.loadingTask.destroy()
    }
  }, [source])

  useLayoutEffect(() => {
    current.current = activePage
  }, [activePage])

  useLayoutEffect(() => {
    const frame = viewport.current
    if (!frame || !pdf) return

    function position() {
      if (!frame.clientHeight) return
      perPage.current = frame.clientHeight * zoom / 100
      frame.scrollTop = (current.current - 1) * perPage.current
      frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [pdf, selection, zoom, showNative])

  function jump(page) {
    if (!count || !Number.isInteger(page) || page < 1 || page > count) return
    setActivePage(page)
    viewport.current.scrollTop = (page - 1) * perPage.current
  }

  function trackPage(event) {
    if (!perPage.current || !count || !event.currentTarget.clientHeight) return
    const center = event.currentTarget.scrollTop + event.currentTarget.clientHeight / 2
    const number = Math.min(count, Math.max(1, Math.floor(center / perPage.current) + 1))
    if (number !== current.current) setActivePage(number)
  }

  return (
    <section ref={panel} id="pdf-panel" className="viewer panel" aria-labelledby="viewer-title" data-demo={source === '/lbdl.pdf'}>
      <header className="viewer-header">
        <div className="file-meta" id="viewer-title" title={filename}><Icon name="file" /><span>{filename}</span></div>
        {pdf && !showNative && (
          <div className="reader-controls">
            <Tool label="Previous page" icon="left" disabled={activePage === 1} onClick={() => jump(activePage - 1)} />
            <input
              key={activePage}
              id="page-number"
              className="page-input"
              aria-label="Page number"
              inputMode="numeric"
              defaultValue={activePage}
              onFocus={(event) => event.target.select()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') {
                  event.currentTarget.value = activePage
                  event.currentTarget.blur()
                }
              }}
              onBlur={(event) => {
                const page = Number(event.target.value)
                event.target.value = activePage
                jump(page)
              }}
            />
            <label className="page-count" htmlFor="page-number">/ {count}</label>
            <Tool label="Next page" icon="right" disabled={activePage === count} onClick={() => jump(activePage + 1)} />
            <span className="divider" />
            <Tool label="Zoom out" icon="minus" disabled={zoom <= 75} onClick={() => setZoom(zoom - 25)} />
            <Tool label="Fit page" onClick={() => setZoom(100)}>{zoom}%</Tool>
            <Tool label="Zoom in" icon="plus" disabled={zoom >= 275} onClick={() => setZoom(zoom + 25)} />
          </div>
        )}
        <div className="reader-links">
          {!failed && (
            <Tool label={native ? 'Return to desk reader' : 'Use browser PDF viewer'} icon={native ? 'book' : 'expand'}
              aria-pressed={native} onClick={() => setNative(!native)} />
          )}
          <a className="reader-tool" href={pdfUrl} target="_blank" rel="noopener noreferrer"
            aria-label="Open PDF in new tab" title="Open PDF in new tab">
            <Icon name="external" />
          </a>
        </div>
      </header>
      {showNative ? (
        <iframe key={`${pdfUrl}:${selection}`} src={pdfUrl} title="Document Viewer" />
      ) : (
        <div className="page-scroller" tabIndex={0} role="region" aria-label="Document Viewer"
          ref={viewport} onScroll={trackPage}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') jump(activePage + 1)
            if (event.key === 'ArrowLeft') jump(activePage - 1)
          }}>
          {pdf ? (
            <div className="page-stack" style={{ height: `${count * zoom}%`, width: `${zoom}%` }}>
              {[activePage - 1, activePage, activePage + 1].filter((n) => n > 0 && n <= count).map((n) => (
                <div key={n} className="sheet" style={{ height: `${100 / count}%`, top: `${(n - 1) * 100 / count}%` }}>
                  <Page pdf={pdf} number={n} onError={setFailed} />
                </div>
              ))}
            </div>
          ) : <p className="opening" role="status">Opening PDF…</p>}
        </div>
      )}
    </section>
  )
}
