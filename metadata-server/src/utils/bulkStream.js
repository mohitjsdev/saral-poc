function parseBulkSetStreamBody(rawBuf, contentType = '') {
  const boundaryMatch = /boundary=([^;\s"]+|"[^"]+")/i.exec(contentType)
  if (!boundaryMatch) {
    const parsed = JSON.parse(rawBuf.toString('utf8'))
    return Array.isArray(parsed && parsed.shares)
      ? parsed.shares
      : Array.isArray(parsed)
        ? parsed
        : Object.values(parsed || {})
  }
  const boundary = boundaryMatch[1].replace(/^"|"$/g, '')
  const rawStr = rawBuf.toString('utf8')
  const parts = rawStr.split(`--${boundary}`)
  const items = []
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd === -1) continue
    let body = part.slice(headerEnd + 4)
    if (body.endsWith('\r\n')) body = body.slice(0, -2)
    const trimmed = body.trim()
    if (!trimmed || trimmed === '--') continue
    items.push(JSON.parse(trimmed))
  }
  return items
}

module.exports = { parseBulkSetStreamBody }

