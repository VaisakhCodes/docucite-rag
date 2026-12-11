const apiBase = 'https://generativelanguage.googleapis.com/v1beta/models'
export const embeddingModel = 'gemini-embedding-001'

export class GoogleApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

export async function googleRequest(model, action, body, apiKey) {
  let response
  try {
    response = await fetch(`${apiBase}/${model}:${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new GoogleApiError(`${model}:${action} timed out.`, 503)
    }
    throw new GoogleApiError(`${model}:${action} could not be reached.`)
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new GoogleApiError(`${model}:${action} returned HTTP ${response.status}.`, response.status)
  }

  return response.json().catch(() => {
    throw new GoogleApiError(`${model}:${action} returned invalid JSON.`)
  })
}
