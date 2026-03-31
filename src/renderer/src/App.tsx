import { useState, useMemo } from 'react'

type Listing = {
  id: string
  source: 'Zonaprop' | 'Argenprop' | 'MercadoLibre' | 'Properati'
  title: string
  address: string
  neighborhood: string
  price: string
  priceUSD: number | null
  rooms: string
  size: string
  description: string
  amenities: string[]
  available: string
  image: string
  url: string
  scrapedAt: number
}

type ScrapeResult = {
  listings: Listing[]
  sources: Record<string, number>
  scrapedAt: number
}

const SOURCE_COLORS: Record<string, string> = {
  Zonaprop: '#7c3aed',
  Argenprop: '#0ea5e9',
  MercadoLibre: '#f59e0b',
  Properati: '#10b981',
}

const ALL_SOURCES = ['Zonaprop', 'Argenprop', 'MercadoLibre', 'Properati'] as const

export default function App() {
  const [listings, setListings] = useState<Listing[]>([])
  const [sources, setSources] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [scrapedAt, setScrapedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [maxUSD, setMaxUSD] = useState('')
  const [minSqm, setMinSqm] = useState('')
  const [minRooms, setMinRooms] = useState('')
  const [neighborhood, setNeighborhood] = useState('')
  const [sortBy, setSortBy] = useState<'price' | 'scrapedAt'>('scrapedAt')
  const [activeSource, setActiveSource] = useState<string | null>(null)

  async function refresh() {
    setLoading(true)
    setError(null)
    try {
      const filters = maxUSD ? { maxUSD: parseInt(maxUSD) } : undefined
      const result: ScrapeResult = await window.api.scrape(filters)
      setListings(result.listings)
      setSources(result.sources)
      setScrapedAt(result.scrapedAt)
    } catch (e: any) {
      setError(e?.message || 'Scrape failed')
    } finally {
      setLoading(false)
    }
  }

  const filtered = useMemo(() => {
    let out = [...listings]

    if (activeSource) {
      out = out.filter(l => l.source === activeSource)
    }
    if (maxUSD) {
      const max = parseInt(maxUSD)
      out = out.filter(l => l.priceUSD !== null && l.priceUSD <= max)
    }
    if (minSqm) {
      const min = parseFloat(minSqm)
      out = out.filter(l => {
        const sqm = parseFloat(l.size.replace(/[^\d.]/g, ''))
        return isNaN(sqm) || sqm >= min
      })
    }
    if (minRooms) {
      const min = parseInt(minRooms)
      out = out.filter(l => {
        const n = parseInt(l.rooms)
        return isNaN(n) || n >= min
      })
    }
    if (neighborhood) {
      const q = neighborhood.toLowerCase()
      out = out.filter(l =>
        l.neighborhood.toLowerCase().includes(q) ||
        l.address.toLowerCase().includes(q) ||
        l.title.toLowerCase().includes(q)
      )
    }

    out.sort((a, b) => {
      if (sortBy === 'price') {
        const ap = a.priceUSD ?? Infinity
        const bp = b.priceUSD ?? Infinity
        return ap - bp
      }
      return b.scrapedAt - a.scrapedAt
    })

    return out
  }, [listings, activeSource, maxUSD, minSqm, minRooms, neighborhood, sortBy])

  const filteredBySource = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const l of filtered) counts[l.source] = (counts[l.source] || 0) + 1
    return counts
  }, [filtered])

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100vh',
      background: '#0f0f14', color: '#e2e2e8', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
      fontSize: 13,
    }}>
      {/* Title bar drag region */}
      <div style={{ height: 28, WebkitAppRegion: 'drag' } as any} />

      {/* Top bar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, padding: '0 20px 12px',
        borderBottom: '1px solid #1e1e2a', flexShrink: 0,
      }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: '#a78bfa', marginRight: 4 }}>BA Apartments</span>

        {/* Per-source filtered counts — click to filter by source */}
        {ALL_SOURCES.map(src => filteredBySource[src] !== undefined && (
          <button key={src} onClick={() => setActiveSource(activeSource === src ? null : src)} style={{
            padding: '2px 10px', borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: 'pointer',
            background: activeSource === src ? SOURCE_COLORS[src] : SOURCE_COLORS[src] + '22',
            color: activeSource === src ? '#fff' : SOURCE_COLORS[src],
            border: `1px solid ${SOURCE_COLORS[src]}${activeSource === src ? 'ff' : '44'}`,
            transition: 'all 0.15s',
          }}>
            {src} {filteredBySource[src]}
          </button>
        ))}

        <div style={{ flex: 1 }} />

        {scrapedAt && (
          <span style={{ color: '#555', fontSize: 11 }}>
            {filtered.length} results · {new Date(scrapedAt).toLocaleTimeString()}
          </span>
        )}

        <button onClick={refresh} disabled={loading} style={{
          padding: '6px 16px', borderRadius: 8, border: 'none', cursor: loading ? 'default' : 'pointer',
          background: loading ? '#2a2a36' : '#7c3aed', color: '#fff', fontWeight: 600, fontSize: 13,
          opacity: loading ? 0.7 : 1,
        }}>
          {loading ? 'Scraping…' : 'Refresh'}
        </button>
      </div>

      {/* Filter bar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 20px',
        borderBottom: '1px solid #1e1e2a', flexShrink: 0, background: '#0d0d12',
      }}>
        <FilterInput label="Max USD" value={maxUSD} onChange={setMaxUSD} placeholder="∞" width={80} />
        <FilterInput label="Min m²" value={minSqm} onChange={setMinSqm} placeholder="any" width={60} />
        <FilterInput label="Min rooms" value={minRooms} onChange={setMinRooms} placeholder="any" width={70} />
        <FilterInput label="Neighborhood" value={neighborhood} onChange={setNeighborhood} placeholder="e.g. Palermo" width={140} />

        <div style={{ flex: 1 }} />

        <label style={{ color: '#888', fontSize: 12 }}>Sort:</label>
        <select value={sortBy} onChange={e => setSortBy(e.target.value as any)} style={{
          background: '#1e1e2a', color: '#ccc', border: '1px solid #333', borderRadius: 6,
          padding: '4px 8px', fontSize: 12, cursor: 'pointer',
        }}>
          <option value="scrapedAt">Newest</option>
          <option value="price">Price ↑</option>
        </select>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
        {error && (
          <div style={{ color: '#f87171', background: '#2a1515', padding: '10px 14px', borderRadius: 8, marginBottom: 12 }}>
            {error}
          </div>
        )}

        {!loading && listings.length === 0 && !error && (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            height: '100%', gap: 12, color: '#555',
          }}>
            <div style={{ fontSize: 40 }}>🏠</div>
            <div style={{ fontSize: 16 }}>No listings yet</div>
            <div style={{ fontSize: 13 }}>Click Refresh to scrape listings from Buenos Aires</div>
          </div>
        )}

        {loading && (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            height: '60%', gap: 12, color: '#888',
          }}>
            <div style={{ fontSize: 13 }}>Scraping Zonaprop, Argenprop, MercadoLibre, Properati…</div>
            <div style={{ fontSize: 12, color: '#555' }}>This may take 15–30 seconds</div>
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <>
            {/* Sticky column header */}
            <div style={{
              position: 'sticky', top: 0, zIndex: 10,
              background: '#0d0d12',
              borderBottom: '1px solid #2a2a36',
              marginBottom: 6,
            }}>
              <div style={{
                display: 'grid',
                gridTemplateColumns: '56px 1fr 130px 90px 60px 80px 90px',
                gap: 12,
                padding: '6px 14px',
                fontSize: 11, fontWeight: 600, color: '#555', textTransform: 'uppercase', letterSpacing: '0.05em',
              }}>
                <div />
                <div>Name</div>
                <div>Raw Price</div>
                <div>Price (USD)</div>
                <div>Rooms</div>
                <div>Sq Meters</div>
                <div style={{ textAlign: 'right' }}>URL</div>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filtered.map(l => (
                <ListingRow key={l.id} listing={l} />
              ))}
            </div>
          </>
        )}

        {!loading && listings.length > 0 && filtered.length === 0 && (
          <div style={{ textAlign: 'center', color: '#555', marginTop: 40 }}>
            No listings match your filters
          </div>
        )}
      </div>
    </div>
  )
}

function FilterInput({ label, value, onChange, placeholder, width }: {
  label: string, value: string, onChange: (v: string) => void, placeholder: string, width: number
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <label style={{ color: '#888', fontSize: 12, whiteSpace: 'nowrap' }}>{label}</label>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width, background: '#1e1e2a', color: '#ccc', border: '1px solid #2e2e3e',
          borderRadius: 6, padding: '4px 8px', fontSize: 12, outline: 'none',
        }}
      />
    </div>
  )
}

function ListingRow({ listing: l }: { listing: Listing }) {
  const [imgErr, setImgErr] = useState(false)

  const descWords = l.description.split(/\s+/).filter(Boolean)
  const descTruncated = descWords.slice(0, 200).join(' ') + (descWords.length > 200 ? '…' : '')

  return (
    <div style={{
      background: '#16161f',
      borderRadius: 10,
      padding: '12px 14px',
      border: '1px solid #1e1e2a',
      display: 'flex',
      flexDirection: 'column',
      gap: 8,
    }}>
      {/* Top row — matches sticky header: 56px 1fr 130px 90px 60px 80px 90px */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '56px 1fr 130px 90px 60px 80px 90px',
        gap: 12,
        alignItems: 'center',
      }}>
        {/* Thumbnail */}
        <div style={{ width: 56, height: 42, borderRadius: 6, overflow: 'hidden', background: '#1e1e2a', flexShrink: 0 }}>
          {l.image && !imgErr ? (
            <img src={l.image} alt="" onError={() => setImgErr(true)}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>🏢</div>
          )}
        </div>

        {/* Name */}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13, color: '#e2e2e8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {l.neighborhood || l.address.split(',')[0] || l.title}
          </div>
          <div style={{ fontSize: 11, color: '#666', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {l.address || l.title}
          </div>
        </div>

        {/* Raw price */}
        <div style={{ fontSize: 11, color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {l.price || '—'}
        </div>

        {/* USD */}
        <div>
          {l.priceUSD !== null ? (
            <span style={{ fontWeight: 700, color: '#a78bfa', fontSize: 14 }}>
              ${l.priceUSD.toLocaleString()}
            </span>
          ) : (
            <span style={{ color: '#555', fontSize: 12 }}>—</span>
          )}
        </div>

        {/* Rooms */}
        <div style={{ color: '#ccc', fontSize: 12 }}>{l.rooms || '—'}</div>

        {/* Sq Meters */}
        <div style={{ color: '#ccc', fontSize: 12 }}>{l.size || '—'}</div>

        {/* Source badge + View button */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <span style={{
            background: SOURCE_COLORS[l.source] + '33', color: SOURCE_COLORS[l.source],
            fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 10,
          }}>{l.source}</span>
          <button onClick={() => window.api.openUrl(l.url)} style={{
            padding: '3px 10px', borderRadius: 6, border: '1px solid #333',
            background: 'transparent', color: '#a78bfa', fontSize: 11,
            cursor: 'pointer', fontWeight: 600,
          }}>
            View →
          </button>
        </div>
      </div>

      {/* Amenities row */}
      {l.amenities.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, paddingLeft: 68 }}>
          {l.amenities.map(a => (
            <span key={a} style={{
              background: '#1e1e2a', color: '#888', fontSize: 10,
              padding: '1px 6px', borderRadius: 4, border: '1px solid #2a2a36',
            }}>{a}</span>
          ))}
        </div>
      )}

      {/* Description */}
      {descTruncated && (
        <div style={{
          fontSize: 11, color: '#666', lineHeight: 1.5,
          paddingLeft: 68, paddingRight: 100,
          borderTop: '1px solid #1e1e2a', paddingTop: 8,
        }}>
          {descTruncated}
        </div>
      )}
    </div>
  )
}

// Type augmentation for window.api
declare global {
  interface Window {
    api: {
      scrape: (filters?: { maxUSD?: number }) => Promise<ScrapeResult>
      openUrl: (url: string) => void
    }
  }
}
