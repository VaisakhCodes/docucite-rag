# DocuCite — Grounded PDF RAG with Page-Level Citations

**DocuCite** is a zero-cost, full-stack Retrieval-Augmented Generation (RAG) web application that lets users chat with PDF documents while backing every claim with clickable, page-level citations (`[Page X]`). Built to eliminate LLM hallucinations, the system answers strictly from retrieved document passages and explicitly refuses out-of-scope questions.

- **Source Code:** [github.com/VaisakhCodes/docucite-rag](https://github.com/VaisakhCodes/docucite-rag)
- **Live Demo:** *(Paste your Vercel deployment URL here)*

---

## Why DocuCite?

Standard "Chat with PDF" wrappers often hallucinate facts when a question falls outside the document or fail to show where an answer came from. DocuCite solves both issues with a split-screen verification workflow:

1. **Verifiable Inline Citations:** Every factual statement includes `[Page X]` index tags. Clicking any badge immediately jumps the embedded PDF viewer to that exact page so the user can verify the passage in context.
2. **Strict Anti-Hallucination Guardrail:** If the top-5 retrieved chunks do not contain the answer, the model is constrained to respond solely with `"I couldn't find that in the document."` rather than guessing from parametric memory.
3. **One-Click Demo + Custom PDF Uploads:** Comes pre-indexed with François Fleuret's 189-page *The Little Book of Deep Learning* for instant zero-setup testing, while also allowing visitors to drag-and-drop their own PDFs (up to **30 MB / 200 pages**) processed directly in the browser.

---

## Key Features

- **Split-Screen Research Workspace:** 45% grounded chat panel paired with a 55% native PDF viewer on desktop, switching cleanly to a segmented `Chat | PDF Viewer` tab bar on mobile viewports.
- **Zero-Database Vector Retrieval:** Stores pre-computed 3,072-dimensional embeddings in a lightweight local JSON index (`data/demo-index.json`) with in-memory caching and plain JavaScript cosine similarity—eliminating external vector DB cold starts and hosting costs.
- **Browser-Side Custom PDF Indexing:** Extracts text page-by-page client-side using `unpdf`, renders the file locally via `URL.createObjectURL` without server file uploads, and embeds chunks sequentially via Google AI Studio's `batchEmbedContents` endpoint.
- **Automatic Model Fallback & Rate Limiting:** Routes generation through `gemma-4-31b-it` with automatic failover to `gemini-3.5-flash-lite` and `gemini-3.8-flash` on HTTP `429`/`503` or timeout responses, protected by per-IP sliding-window rate limits.
- **Tactile Dark-Studio UI:** Crafted in plain React and Vanilla CSS with hardware-accelerated micro-interactions, auto-expanding prompt composer, copyable answer cards, and an interactive architecture modal.

---

## System Architecture

```text
┌─────────────────────────────┐      ┌──────────────────────────────────────────┐
│   Offline / Browser Prep    │      │        Query & Verification Flow         │
│                             │      │                                          │
│  PDF File                   │      │  User Question                           │
│     │                       │      │     │                                    │
│     ▼ (unpdf)               │      │     ▼ (gemini-embedding-001)             │
│  Page-Aware Chunks          │      │  Query Vector (3,072-d)                  │
│     │                       │      │     │                                    │
│     ▼ (batchEmbedContents)  │      │     ▼ (Cosine Similarity)                │
│  Vector Index (JSON / Mem) ─┼─────►│  Top-5 Grounded Chunks ([Page N])        │
└─────────────────────────────┘      │     │                                    │
                                     │     ▼ (gemma-4-31b-it + Fallbacks)       │
                                     │  Cited Answer OR Exact Refusal           │
                                     │     │                                    │
                                     │     ▼ Click [Page X]                     │
                                     │  PDF Viewer Jumps to #page=X             │
                                     └──────────────────────────────────────────┘
```

### Tech Stack

| Layer | Technology | Engineering Rationale |
| :--- | :--- | :--- |
| **Frontend** | React (Vite), Plain JS (`.jsx`), Vanilla CSS | Fast bundle size, zero CSS framework overhead, full control over responsive split-screen and keyframe transitions |
| **PDF Parsing** | `unpdf` | Clean page-by-page text extraction in both Node.js (index build script) and browser environments (custom uploads) |
| **Embeddings** | Google AI Studio (`gemini-embedding-001`) | High-accuracy 3,072-d semantic embeddings via free-tier REST API (`embedContent` & `batchEmbedContents`) |
| **Generation** | `gemma-4-31b-it` → `gemini-3.5-flash-lite` → `gemini-3.8-flash` | Resilient multi-model fallback chain ensuring high uptime under free-tier rate limits |
| **Backend & Hosting** | Vercel Serverless Functions (`api/chat.js`, `api/embed.js`) | Zero-maintenance deployment with bundled static index (`vercel.json`) and in-memory IP rate limiting |

---

## Project Structure

```text
docucite-rag/
├── api/
│   ├── chat.js              # Serverless RAG handler (cosine search, fallback chain, citation check)
│   └── embed.js             # Batch embedding endpoint for user-uploaded PDFs
├── data/
│   └── demo-index.json      # Pre-indexed 189-page vector store for The Little Book of Deep Learning
├── public/
│   └── lbdl.pdf             # Pre-loaded demo PDF document
├── scripts/
│   └── build-index.js       # Offline CLI script to parse PDF pages and generate embeddings
├── src/
│   ├── App.jsx              # Split-screen workspace, custom PDF batch uploader, citation parser, modal
│   ├── App.css              # Dark-studio editorial styling and tactile CSS micro-animations
│   ├── index.css            # Base reset and design tokens
│   └── main.jsx             # React entry point
├── vercel.json              # Bundles data/demo-index.json with the serverless chat function
└── package.json
```

---

## Local Development

### Prerequisites
- Node.js 18+
- A free [Google AI Studio API Key](https://aistudio.google.com/)

### Setup Steps

1. **Clone the repository and install dependencies:**
   ```bash
   git clone [https://github.com/VaisakhCodes/docucite-rag.git](https://github.com/VaisakhCodes/docucite-rag.git)
   cd docucite-rag
   npm install
   ```

2. **Configure environment variables:**
   Create a `.env` file in the project root:
   ```env
   GEMINI_API_KEY=your_google_ai_studio_api_key
   ```

3. **(Optional) Regenerate the demo vector index:**
   ```bash
   node scripts/build-index.js
   ```

4. **Run locally with Vercel CLI (to serve both Vite frontend and `/api/*` functions):**
   ```bash
   npx vercel dev
   ```

---

## Verification & Grounding Tests

The deployed application is verified against three core evaluation checks:

- **Concept Retrieval:** *"What is backpropagation?"* → Returns a concise explanation grounded in the book with clickable `[Page X]` citations that navigate the viewer directly to the relevant section.
- **Architecture Retrieval:** *"How does self-attention work?"* → Synthesizes retrieved passages across multiple pages with deduplicated source badges.
- **Hallucination Refusal Check:** *"What is the canteen menu?"* → Strictly returns `"I couldn't find that in the document."` with zero fabricated details.

---

## Author

**Vaisakh Mohan**  
- GitHub: [@VaisakhCodes](https://github.com/VaisakhCodes)  
- LinkedIn: [linkedin.com/in/vaisakh-mohan](https://www.linkedin.com/in/vaisakh-mohan)  
- Portfolio: [vaisakhmohan.netlify.app](https://vaisakhmohan.netlify.app)