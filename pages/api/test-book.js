// pages/api/test-book.js
// Test what the CLOB actually returns for a token
// Usage: /api/test-book?tokenId=YOUR_TOKEN_ID

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const { tokenId } = req.query
  if (!tokenId) return res.status(400).json({ error: 'Add ?tokenId=XXX' })

  try {
    const r = await fetch(
      `https://clob.polymarket.com/book?token_id=${encodeURIComponent(tokenId)}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }
    )
    const raw = await r.json()

    // Show exactly what came back, plus our interpretation
    const asks = (raw.asks || []).map(o => ({ price: +o.price, size: +o.size })).filter(o => o.price > 0 && o.size > 0)
    const bids = (raw.bids || []).map(o => ({ price: +o.price, size: +o.size })).filter(o => o.price > 0 && o.size > 0)

    return res.status(200).json({
      tokenId,
      rawAsksCount:  (raw.asks || []).length,
      rawBidsCount:  (raw.bids || []).length,
      filteredAsks:  asks.slice(0, 5),
      filteredBids:  bids.slice(0, 5),
      totalAskSize:  asks.reduce((s, o) => s + o.size, 0).toFixed(2),
      totalBidSize:  bids.reduce((s, o) => s + o.size, 0).toFixed(2),
      bestAsk:       asks[0]?.price ?? null,
      bestBid:       bids[0]?.price ?? null,
      ourVerdict:    asks.length > 0 && asks.reduce((s,o)=>s+o.size,0) >= 5 ? 'HAS LIQUIDITY' : 'NO LIQUIDITY',
      rawFull:       raw,  // full raw response
    })
  } catch(e) {
    return res.status(200).json({ error: e.message })
  }
}
