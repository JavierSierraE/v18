// pages/api/debug.js — search ALL events (including closed) to find any market type
// Visit: /api/debug?search=Recife

const GAMMA = 'https://gamma-api.polymarket.com'

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  res.setHeader('Cache-Control','no-store')
  const { search } = req.query

  try {
    const now   = new Date()
    const start = new Date(now.getTime() - 72 * 3600 * 1000).toISOString()
    const end   = new Date(now.getTime() + 72 * 3600 * 1000).toISOString()

    // Search WITHOUT closed filter and WITHOUT tag_slug to find everything
    const url = `${GAMMA}/events?` + new URLSearchParams({
      limit: '500',
      end_date_min: start,
      end_date_max: end,
    })

    const r = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000)
    })
    if (!r.ok) throw new Error(`${r.status}`)
    const events = await r.json()

    let all = Array.isArray(events) ? events : []

    // Filter by search term if provided
    let filtered = search
      ? all.filter(e => (e.title||'').toLowerCase().includes(search.toLowerCase()))
      : all

    const result = filtered.slice(0, 50).map(ev => ({
      eventId:  ev.id,
      title:    ev.title,
      live:     ev.live,
      closed:   ev.closed,
      active:   ev.active,
      endDate:  ev.endDate,
      tags:     (ev.tags||[]).map(t => t.slug || t.label || t),
      markets:  (ev.markets||[]).map(m => ({
        id:       m.id,
        question: m.question,
        smt:      m.sportsMarketType || '(none)',
        active:   m.active,
        closed:   m.closed,
        volume:   parseFloat(m.volume)||0,
      }))
    }))

    return res.status(200).json({
      totalInWindow: all.length,
      matchingSearch: filtered.length,
      showing: result.length,
      search: search || '(all)',
      events: result,
      ts: new Date().toISOString()
    })
  } catch(e) {
    return res.status(200).json({ error: e.message })
  }
}
