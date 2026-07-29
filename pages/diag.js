// pages/diag.js — diagnostic page to see exactly what's happening
// Visit: yourapp.vercel.app/diag
import { useState } from 'react'
import Head from 'next/head'

export default function Diag() {
  const [tokenId, setTokenId] = useState('')
  const [result,  setResult]  = useState(null)
  const [loading, setLoading] = useState(false)
  const [markets, setMarkets] = useState(null)
  const [loadingMkts, setLoadingMkts] = useState(false)

  const testBook = async () => {
    if (!tokenId.trim()) return
    setLoading(true); setResult(null)
    try {
      const r = await fetch(`/api/test-book?tokenId=${encodeURIComponent(tokenId.trim())}`)
      setResult(await r.json())
    } catch(e) { setResult({ error: e.message }) }
    setLoading(false)
  }

  const loadMarkets = async () => {
    setLoadingMkts(true); setMarkets(null)
    try {
      const r = await fetch('/api/markets')
      const d = await r.json()
      setMarkets(d)
    } catch(e) { setMarkets({ error: e.message }) }
    setLoadingMkts(false)
  }

  return (
    <>
      <Head><title>Diagnóstico</title></Head>
      <div style={{ background:'#05080f', color:'#e2e8f0', minHeight:'100vh', fontFamily:'monospace', padding:24 }}>
        <h2 style={{ color:'#4ade80', marginBottom:24 }}>🔧 Diagnóstico Polymarket Scout</h2>

        {/* Test individual token */}
        <div style={{ background:'#0c1322', border:'1px solid #1e293b', borderRadius:10, padding:16, marginBottom:24 }}>
          <div style={{ marginBottom:10, fontWeight:'bold', color:'#94a3b8' }}>TEST TOKEN ID (CLOB directo)</div>
          <div style={{ display:'flex', gap:10 }}>
            <input
              style={{ flex:1, background:'#070d1a', border:'1px solid #1e293b', borderRadius:6, padding:'8px 12px', color:'#e2e8f0', fontFamily:'monospace' }}
              placeholder="Pega un tokenId aquí..."
              value={tokenId}
              onChange={e => setTokenId(e.target.value)}
            />
            <button
              onClick={testBook}
              disabled={loading}
              style={{ background:'rgba(74,222,128,.15)', border:'1px solid rgba(74,222,128,.4)', borderRadius:6, padding:'8px 16px', color:'#4ade80', cursor:'pointer', fontFamily:'monospace' }}
            >
              {loading ? '…' : 'Probar'}
            </button>
          </div>
          {result && (
            <div style={{ marginTop:16 }}>
              <div style={{
                padding:'10px 14px', borderRadius:8, marginBottom:12, fontWeight:'bold',
                background: result.ourVerdict==='HAS LIQUIDITY' ? 'rgba(74,222,128,.1)' : 'rgba(248,113,113,.1)',
                color:      result.ourVerdict==='HAS LIQUIDITY' ? '#4ade80' : '#f87171',
                border: `1px solid ${result.ourVerdict==='HAS LIQUIDITY' ? 'rgba(74,222,128,.3)' : 'rgba(248,113,113,.3)'}`,
              }}>
                {result.ourVerdict || result.error}
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:12 }}>
                {[
                  ['Raw asks del CLOB', result.rawAsksCount],
                  ['Raw bids del CLOB', result.rawBidsCount],
                  ['Asks filtrados (price>0,size>0)', result.filteredAsks?.length],
                  ['Total USDC asks', result.totalAskSize],
                  ['Mejor ask (precio)', result.bestAsk],
                  ['Mejor bid (precio)', result.bestBid],
                ].map(([k,v]) => (
                  <div key={k} style={{ background:'rgba(255,255,255,.03)', borderRadius:6, padding:'8px 12px' }}>
                    <div style={{ fontSize:10, color:'#475569', marginBottom:4 }}>{k}</div>
                    <div style={{ fontSize:16, fontWeight:'bold', color: v === 0 || v === null ? '#f87171' : '#e2e8f0' }}>{v ?? '—'}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginBottom:8, color:'#64748b', fontSize:11 }}>ASKS (los que puedes comprar):</div>
              <pre style={{ background:'#070d1a', padding:12, borderRadius:6, fontSize:11, overflow:'auto', maxHeight:200, color:'#94a3b8' }}>
                {JSON.stringify(result.filteredAsks, null, 2)}
              </pre>
              <div style={{ marginBottom:8, color:'#64748b', fontSize:11, marginTop:12 }}>RESPUESTA COMPLETA DEL CLOB:</div>
              <pre style={{ background:'#070d1a', padding:12, borderRadius:6, fontSize:10, overflow:'auto', maxHeight:300, color:'#475569' }}>
                {JSON.stringify(result.rawFull, null, 2)}
              </pre>
            </div>
          )}
        </div>

        {/* Load all markets and show tokenIds */}
        <div style={{ background:'#0c1322', border:'1px solid #1e293b', borderRadius:10, padding:16 }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
            <div style={{ fontWeight:'bold', color:'#94a3b8' }}>MERCADOS CARGADOS (tokenIds para probar)</div>
            <button
              onClick={loadMarkets}
              disabled={loadingMkts}
              style={{ background:'rgba(74,222,128,.1)', border:'1px solid rgba(74,222,128,.3)', borderRadius:6, padding:'6px 14px', color:'#4ade80', cursor:'pointer', fontFamily:'monospace', fontSize:12 }}
            >
              {loadingMkts ? '…' : 'Cargar mercados'}
            </button>
          </div>
          {markets && (
            <div>
              {(markets.markets || []).slice(0,5).map(match => (
                <div key={match.id} style={{ marginBottom:16 }}>
                  <div style={{ color:'#e2e8f0', fontWeight:'bold', marginBottom:8, fontSize:13 }}>{match.title}</div>

                  {match.totalMarkets?.length > 0 && (
                    <div>
                      <div style={{ color:'#fbbf24', fontSize:11, marginBottom:6 }}>TOTALES ({match.totalMarkets.length}):</div>
                      {match.totalMarkets.map(m => (
                        <div key={m.marketId} style={{ display:'flex', gap:8, alignItems:'center', marginBottom:4, fontSize:11, flexWrap:'wrap' }}>
                          <span style={{ color:'#94a3b8', minWidth:200 }}>{m.question?.slice(0,40)}</span>
                          <button
                            onClick={() => setTokenId(m.yesTokenId || '')}
                            style={{ background:'rgba(251,191,36,.1)', border:'1px solid rgba(251,191,36,.3)', borderRadius:4, padding:'2px 8px', color:'#fbbf24', cursor:'pointer', fontSize:10 }}
                          >
                            YES: {m.yesTokenId?.slice(0,12)}…
                          </button>
                          <button
                            onClick={() => setTokenId(m.noTokenId || '')}
                            style={{ background:'rgba(248,113,113,.1)', border:'1px solid rgba(248,113,113,.3)', borderRadius:4, padding:'2px 8px', color:'#f87171', cursor:'pointer', fontSize:10 }}
                          >
                            NO: {m.noTokenId?.slice(0,12)}…
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <pre style={{ background:'#070d1a', padding:12, borderRadius:6, fontSize:10, overflow:'auto', maxHeight:200, color:'#475569' }}>
                {JSON.stringify({ count: markets.count, mock: markets.mock }, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
