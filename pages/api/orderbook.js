// pages/api/orderbook.js
//
// CONFIRMED from CLOB data:
//
// For a YES token of an Over market that already triggered:
//   asks: []          → nobody selling YES (market knows it's resolved)
//   bids: [{0.999,...}] → people willing to buy YES at 99.9¢ (but you can't sell to them to BUY)
//
// To BUY YES on a triggered Over market you have TWO options:
//   Option A: Look at YES token asks → empty, no luck
//   Option B: Look at NO token asks  → people selling NO = you buy NO... wait, wrong direction
//   Option C: Look at YES token bids → these are the BUYERS, if the best bid is high (>0.90)
//             it means the market considers this essentially resolved.
//             But you can't "fill a bid" as a buyer — bids are what you'd get if you SOLD.
//
// REAL ANSWER: On Polymarket, when a market is resolved or near-resolved,
// you BUY YES by placing a LIMIT ORDER against the existing BIDS.
// The "asks" in the CLOB for YES are what YOU would set as a sell order.
// If asks are empty, you need to place a buy order at market price.
//
// For our purposes (alerting the user):
//   - YES bids exist at high price (>0.80) → market effectively has YES liquidity
//     The user can buy YES by submitting a limit order or market order
//   - The "price" to show = best YES bid price (what the market will pay for YES)
//   - "Liquidity" = total size of bids above 0.80 (real buyers)
//
// For NO token (exact scores):
//   - NO asks exist → user can buy NO directly from those asks
//   - hasLiquidity = asks.length > 0 && totalSize >= 5

const CLOB = 'https://clob.polymarket.com'

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'GET') {
    const { tokenId, mode = 'no' } = req.query
    if (!tokenId) return res.status(400).json({ error: 'Missing tokenId' })
    try   { return res.status(200).json(await fetchBook(tokenId, mode)) }
    catch  { return res.status(200).json(emptyBook(tokenId, mode)) }
  }

  if (req.method === 'POST') {
    let body = req.body
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch(_){} }
    const { tokenIds, mode = 'no' } = body || {}
    if (!Array.isArray(tokenIds) || !tokenIds.length)
      return res.status(400).json({ error: 'Missing tokenIds' })
    const results = {}
    for (let i = 0; i < tokenIds.length; i += 10) {
      await Promise.all(tokenIds.slice(i, i+10).map(async tid => {
        try   { results[tid] = await fetchBook(tid, mode) }
        catch  { results[tid] = emptyBook(tid, mode) }
      }))
    }
    return res.status(200).json(results)
  }

  return res.status(405).end()
}

async function fetchBook(tokenId, mode) {
  const r = await fetch(
    `${CLOB}/book?token_id=${encodeURIComponent(tokenId)}`,
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) }
  )
  if (!r.ok) throw new Error(`CLOB ${r.status}`)
  const raw = await r.json()

  const asks = (raw.asks || [])
    .map(o => ({ price: +o.price, size: +o.size }))
    .filter(o => o.price > 0 && o.size > 0)
    .sort((a, b) => a.price - b.price)

  const bids = (raw.bids || [])
    .map(o => ({ price: +o.price, size: +o.size }))
    .filter(o => o.price > 0 && o.size > 0)
    .sort((a, b) => b.price - a.price) // highest first

  if (mode === 'no') {
    // NO token: buy NO from NO asks (red rows in Polymarket UI)
    const total = asks.reduce((s, o) => s + o.size, 0)
    const best  = asks.length > 0 ? asks[0].price : null
    return {
      tokenId, mode, asks, bids,
      liquidity:    +total.toFixed(2),
      bestPrice:    best !== null ? +best.toFixed(4) : null,
      hasLiquidity: asks.length > 0 && total >= 5,
      askCount:     asks.length,
    }
  }

  if (mode === 'yes') {
    // YES token: ONLY asks count as real liquidity you can buy at market price.
    // Bids (even high ones) are people wanting to BUY YES — not useful for us.
    // If asks are empty → no liquidity, period. Do NOT show bids as opportunity.
    const total = asks.reduce((s, o) => s + o.size, 0)
    const best  = asks.length > 0 ? asks[0].price : null
    return {
      tokenId, mode, asks, bids,
      liquidity:    +total.toFixed(2),
      bestPrice:    best !== null ? +best.toFixed(4) : null,
      hasLiquidity: asks.length > 0 && total >= 5,
      askCount:     asks.length,
      bidCount:     bids.length,
      bestBidPrice: bids.length > 0 ? +bids[0].price.toFixed(4) : null,
    }
  }
}

function emptyBook(tokenId, mode) {
  return {
    tokenId, mode, asks: [], bids: [],
    liquidity: 0, bestPrice: null,
    hasLiquidity: false, askCount: 0, bidCount: 0,
  }
}
