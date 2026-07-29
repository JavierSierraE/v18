// pages/api/markets.js
// Fetches today's football markets from Polymarket Gamma API.
// Groups by match. For each match fetches BOTH:
//   {slug}               → exact scores + moneyline
//   {slug}-more-markets  → totals (match + team)
//
// sportsMarketType values (confirmed from Polymarket docs):
//   "soccer_exact_score"      → exact score markets
//   "totals"                  → match total goals (Over/Under X.5)
//   "soccer_team_totals"      → team total goals (Team A/B Over/Under X.5)
// EXCLUDED:
//   "first_half_totals", "second_half_totals"
//   "soccer_first_half_team_totals", "soccer_second_half_team_totals"

const GAMMA = 'https://gamma-api.polymarket.com'

const HALF_TYPES = new Set([
  'first_half_totals', 'second_half_totals',
  'soccer_first_half_team_totals', 'soccer_second_half_team_totals',
])

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  try {
    const matches = await fetchGroupedMatches()
    return res.status(200).json({ markets: matches, ok: true, count: matches.length })
  } catch (err) {
    console.error('markets error:', err.message)
    return res.status(200).json({ markets: MOCK_MATCHES, ok: false, mock: true })
  }
}

async function fetchGroupedMatches() {
  const now   = new Date()
  const start = new Date(now.getTime() - 24 * 3600 * 1000).toISOString()
  const end   = new Date(now.getTime() + 72 * 3600 * 1000).toISOString()

  // Step 1: fetch all soccer events in window
  const url = `${GAMMA}/events?` + new URLSearchParams({
    active: 'true', closed: 'false', limit: '500', tag_slug: 'soccer',
    end_date_min: start, end_date_max: end,
    order: 'endDate', ascending: 'true',
  })

  const r = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw new Error(`Gamma /events: ${r.status}`)
  const events = await r.json()
  if (!Array.isArray(events)) throw new Error('Bad response')

  // Step 2: group events by team pair
  // Key insight: Polymarket creates multiple events per match:
  //   "Team A vs Team B"               → moneyline
  //   "Team A vs Team B - Exact Score" → exact scores
  //   "Team A vs Team B - More Markets" OR slug ending in -more-markets → totals
  // We group all events for the same team pair together.

  const matchMap     = new Map()  // canonicalKey → match entry
  const seenIds      = new Set()  // dedup market IDs
  const slugToKey    = new Map()  // event slug → canonicalKey (for -more-markets lookup)

  // First pass: create match entries and process markets from all events
  for (const event of events) {
    const { homeTeam, awayTeam } = extractTeams(event.title || '')
    if (!homeTeam || !awayTeam) continue

    const matchKey = [homeTeam, awayTeam].sort().join('|||')
    const slug     = event.slug || ''
    slugToKey.set(slug, matchKey)

    if (!matchMap.has(matchKey)) {
      matchMap.set(matchKey, {
        id:           event.id,
        slug:         slug.replace(/-more-markets$/, '').replace(/-(exact-score|halftime.*|second-half.*|first-team.*)$/, ''),
        title:        `${homeTeam} vs. ${awayTeam}`,
        homeTeam, awayTeam,
        endDate:      event.endDate || '',
        live:         event.live  || false,
        ended:        event.ended || false,
        url:          `https://polymarket.com/event/${slug}`,
        volume:       0, liquidity: 0,
        scoreMarkets: [],
        totalMarkets: [],
      })
    }

    const match = matchMap.get(matchKey)
    if (event.live)  match.live  = true
    if (event.ended) match.ended = true
    if (!match.endDate || (event.endDate && event.endDate < match.endDate))
      match.endDate = event.endDate
    // Use the main event URL (without suffixes)
    if (!slug.includes('-more-markets') && !slug.includes('-exact-score') &&
        !slug.includes('-halftime') && !slug.includes('-second-half'))
      match.url = `https://polymarket.com/event/${slug}`

    processMarkets(event.markets || [], match, homeTeam, awayTeam, seenIds)
  }

  // Step 3: for matches that have exact scores but no totals,
  // try fetching {slug}-more-markets explicitly
  const matchesNeedingMoreMarkets = Array.from(matchMap.values())
    .filter(m => m.scoreMarkets.length > 0 && m.totalMarkets.length === 0 && m.slug)

  await Promise.all(matchesNeedingMoreMarkets.map(async match => {
    const moreSlug = `${match.slug}-more-markets`
    try {
      const mr = await fetch(
        `${GAMMA}/events?slug=${encodeURIComponent(moreSlug)}&limit=10`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) }
      )
      if (!mr.ok) return
      const moreEvents = await mr.json()
      const arr = Array.isArray(moreEvents) ? moreEvents : []
      for (const ev of arr) {
        processMarkets(ev.markets || [], match, match.homeTeam, match.awayTeam, seenIds)
      }
    } catch (_) {}
  }))

  return Array.from(matchMap.values())
    .filter(m => m.scoreMarkets.length > 0)
    .sort((a, b) => new Date(a.endDate) - new Date(b.endDate))
}

function processMarkets(markets, match, homeTeam, awayTeam, seenIds) {
  for (const m of markets) {
    if (!m.id || seenIds.has(m.id)) continue
    if (m.active === false || m.closed === true) continue
    seenIds.add(m.id)

    const smt = (m.sportsMarketType || '').toLowerCase()
    const vol = parseFloat(m.volume)    || 0
    const liq = parseFloat(m.liquidity) || 0
    match.volume    += vol
    match.liquidity += liq

    // ── Exact scores ─────────────────────────────────────────────────────
    if (smt === 'soccer_exact_score') {
      const tokens = parseTokens(m)
      const sm     = (m.question || '').match(/(\d+)\s*[-–]\s*(\d+)/)
      match.scoreMarkets.push({
        marketId:   m.id,
        question:   m.question || '',
        scoreName:  sm ? `${sm[1]}-${sm[2]}` : null,
        yesTokenId: tokens.yesTokenId,
        noTokenId:  tokens.noTokenId,
        yesPrice:   tokens.yesPrice,
        volume: vol, liquidity: liq,
      })
      continue
    }

    // ── Totals ────────────────────────────────────────────────────────────
    // Only "totals" (match) and "soccer_team_totals" (team)
    // Exclude all half-time variants
    if (HALF_TYPES.has(smt)) continue
    if (smt !== 'totals' && smt !== 'soccer_team_totals') continue

    // Get the Over token (outcomes are ["Over", "Under"])
    const overToken = getOverToken(m)
    if (!overToken) continue

    // line field is a number directly on the market
    const line = parseFloat(m.line)
    if (isNaN(line)) continue

    // Team scope for soccer_team_totals
    let teamScope = 'match'
    let teamName  = null

    if (smt === 'soccer_team_totals') {
      // Use groupItemTitle, question, or slug to identify team
      const hint = (m.groupItemTitle || m.question || m.slug || '').toLowerCase()
      const hWords = homeTeam.toLowerCase().split(/\s+/).filter(w => w.length > 2)
      const aWords = awayTeam.toLowerCase().split(/\s+/).filter(w => w.length > 2)
      const hScore = hWords.filter(w => hint.includes(w)).length
      const aScore = aWords.filter(w => hint.includes(w)).length
      if (hScore > 0 && hScore >= aScore) { teamScope = 'home'; teamName = homeTeam }
      else if (aScore > 0)                 { teamScope = 'away'; teamName = awayTeam }
      else                                 { teamScope = 'team'; teamName = null }
    }

    match.totalMarkets.push({
      marketId:   m.id,
      question:   m.question || '',
      line,
      teamScope,  // 'match' | 'home' | 'away' | 'team'
      teamName,
      yesTokenId: overToken,  // Over token = what we want to buy
      volume: vol, liquidity: liq,
    })
  }
}

// Extract the Over token ID from a totals market
function getOverToken(m) {
  try {
    const outcomes  = JSON.parse(m.outcomes     || '[]')
    const tokenIds  = JSON.parse(m.clobTokenIds || '[]')
    const overIdx   = outcomes.findIndex(o => o.toLowerCase() === 'over')
    if (overIdx < 0 || !tokenIds[overIdx]) return null
    return tokenIds[overIdx]
  } catch { return null }
}

function parseTokens(m) {
  try {
    const tokenIds = JSON.parse(m.clobTokenIds  || '[]')
    const prices   = JSON.parse(m.outcomePrices || '[]')
    const outcomes = JSON.parse(m.outcomes      || '[]')
    const yesIdx   = outcomes.findIndex(o => o.toLowerCase() === 'yes')
    const noIdx    = outcomes.findIndex(o => o.toLowerCase() === 'no')
    return {
      yesTokenId: tokenIds[yesIdx >= 0 ? yesIdx : 0] || null,
      noTokenId:  tokenIds[noIdx  >= 0 ? noIdx  : 1] || null,
      yesPrice:   parseFloat(prices[yesIdx >= 0 ? yesIdx : 0]) || 0,
    }
  } catch { return { yesTokenId: null, noTokenId: null, yesPrice: 0 } }
}

function extractTeams(title) {
  const clean = title
    .replace(/\s*[-–—]\s*(Exact Score|Total Goals?|Totals?|More Markets|Over vs Under|Spreads?|Halftime|Second Half|Both Teams|First Team|BTTS|Result|Moneyline|Spread|Props|Corners|Cards|Handicap|Asian).*$/i, '')
    .trim()
  const vsM = clean.match(/^(.+?)\s+vs\.?\s+(.+)$/i)
  if (!vsM) return { homeTeam: '', awayTeam: '' }
  return { homeTeam: vsM[1].trim(), awayTeam: vsM[2].trim() }
}

// ── Mock ──────────────────────────────────────────────────────────────────────
const MOCK_MATCHES = [
  {
    id:'mock-1', slug:'viciebsk-sutjeska',
    title:'FK ML Viciebsk vs. FK Sutjeska Nikšić',
    homeTeam:'FK ML Viciebsk', awayTeam:'FK Sutjeska Nikšić',
    endDate:new Date().toISOString(), live:true, ended:false,
    volume:8500, liquidity:1200, url:'https://polymarket.com',
    scoreMarkets:[
      {marketId:'s1',question:'Exact Score: FK ML Viciebsk 1 - 0 FK Sutjeska?',scoreName:'1-0',yesTokenId:'st10',noTokenId:'sn10',yesPrice:0.18,volume:200,liquidity:40},
      {marketId:'s2',question:'Exact Score: FK ML Viciebsk 0 - 1 FK Sutjeska?',scoreName:'0-1',yesTokenId:'st01',noTokenId:'sn01',yesPrice:0.12,volume:150,liquidity:30},
      {marketId:'s3',question:'Exact Score: FK ML Viciebsk 0 - 0 FK Sutjeska?',scoreName:'0-0',yesTokenId:'st00',noTokenId:'sn00',yesPrice:0.08,volume:100,liquidity:20},
    ],
    totalMarkets:[
      {marketId:'t1',question:'Over 0.5 Goals',line:0.5,teamScope:'match',teamName:null,yesTokenId:'tt05',volume:500,liquidity:80},
      {marketId:'t2',question:'Over 1.5 Goals',line:1.5,teamScope:'match',teamName:null,yesTokenId:'tt15',volume:450,liquidity:70},
      {marketId:'t3',question:'Over 2.5 Goals',line:2.5,teamScope:'match',teamName:null,yesTokenId:'tt25',volume:380,liquidity:60},
      {marketId:'t4',question:'FK ML Viciebsk Over 0.5',line:0.5,teamScope:'home',teamName:'FK ML Viciebsk',yesTokenId:'th05',volume:200,liquidity:32},
      {marketId:'t5',question:'FK Sutjeska Over 0.5',line:0.5,teamScope:'away',teamName:'FK Sutjeska Nikšić',yesTokenId:'ta05',volume:180,liquidity:29},
    ],
  },
]
