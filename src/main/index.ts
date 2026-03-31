import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import axios from 'axios'

// ── Types ─────────────────────────────────────────────────────────────────────

export type Listing = {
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

let mainWindow: BrowserWindow | null = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0f0f14',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
    },
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

// ── Hidden browser scraper ────────────────────────────────────────────────────

async function scrapeWithBrowser(url: string, extractScript: string, waitMs = 3500): Promise<any[]> {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: { nodeIntegration: false, contextIsolation: false },
  })

  // Look like a real browser
  await win.webContents.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  )

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('load timeout')), 20000)
      win.webContents.once('did-finish-load', () => { clearTimeout(timeout); resolve() })
      win.webContents.once('did-fail-load', (_, code, desc) => { clearTimeout(timeout); reject(new Error(desc)) })
      win.loadURL(url)
    })
    await new Promise(r => setTimeout(r, waitMs))
    const result = await win.webContents.executeJavaScript(extractScript)
    return Array.isArray(result) ? result : []
  } catch (e) {
    console.error(`scrapeWithBrowser error for ${url}:`, e)
    return []
  } finally {
    win.destroy()
  }
}

// ── Zonaprop scraper ──────────────────────────────────────────────────────────

async function scrapeZonaprop(maxUSD?: number): Promise<Listing[]> {
  const priceSlug = maxUSD ? `-menos-${maxUSD}-dolar` : ''
  const base = `https://www.zonaprop.com.ar/inmuebles-alquiler-temporal-capital-federal${priceSlug}`

  const urls = [
    `${base}.html`,
    `${base}-pagina-2.html`,
    `${base}-pagina-3.html`,
    `${base}-pagina-4.html`,
    `${base}-pagina-5.html`,
    `${base}-pagina-6.html`,
  ]

  const script = `
    (() => {
      const results = []
      const cards = Array.from(document.querySelectorAll(
        '[data-posting-id], [data-qa="posting"], [class*="postingCard"], [class*="posting-card"], .postings-container article'
      ))
      const fallback = cards.length === 0
        ? Array.from(document.querySelectorAll('article, li')).filter(el =>
            el.querySelector('[class*="price"], [class*="Price"]') && el.querySelector('a[href]')
          )
        : []
      const all = cards.length > 0 ? cards : fallback

      all.forEach(card => {
        try {
          const id = card.dataset?.postingId || card.dataset?.id || Math.random().toString(36).slice(2)
          const titleEl = card.querySelector('h2, h3, [class*="title"], [class*="Title"]')
          const priceEl = card.querySelector('[class*="price-value"], [class*="Price"], [class*="price"]')
          const addrEl = card.querySelector('[class*="address"], [class*="location"], [class*="Address"], [class*="direction"]')
          const imgEl = card.querySelector('img[src]:not([src=""]), img[data-src]')
          const linkEl = card.querySelector('a[href*="propiedades"], a[href*="posting"]') || card.querySelector('a[href]')
          const descEl = card.querySelector('[class*="description"], [class*="desc"], [class*="detail"]')

          const title = titleEl?.textContent?.trim() || ''
          const price = priceEl?.textContent?.trim() || ''
          const address = addrEl?.textContent?.trim() || ''
          const image = imgEl?.src || imgEl?.dataset?.src || ''
          const href = linkEl?.href || ''
          const description = descEl?.textContent?.trim() || ''

          const cardText = card.textContent || ''
          const ambMatch = cardText.match(/(\d+)\s*[Aa]mb(?:ientes?)?\.?/)
          const rooms = ambMatch ? ambMatch[1] + ' amb.' : ''
          const m2Match = cardText.match(/(\d+(?:[.,]\d+)?)\s*m[²2]/i)
          const size = m2Match ? m2Match[1].replace(',', '.') + ' m\xB2' : ''

          if ((title || price || address) && href) {
            results.push({ id, title, price, address, image, href, rooms, size, description })
          }
        } catch(e) {}
      })
      return results
    })()
  `

  // Scrape pages sequentially to avoid bot detection
  const allRaw: any[] = []
  for (const u of urls) {
    const results = await scrapeWithBrowser(u, script, 6000)
    allRaw.push(...results)
    if (results.length === 0) break  // stop early if a page returns nothing
    await new Promise(r => setTimeout(r, 1500))  // polite delay between pages
  }

  // Deduplicate by posting id
  const seen = new Set<string>()
  const deduped = allRaw.filter(r => {
    if (seen.has(r.id)) return false
    seen.add(r.id)
    return true
  })

  return deduped.map(r => ({
    id: `zp-${r.id}`,
    source: 'Zonaprop' as const,
    title: r.title || 'Departamento en alquiler',
    address: r.address || '',
    neighborhood: extractNeighborhood(r.address),
    price: r.price || '',
    priceUSD: parseUSD(r.price),
    rooms: r.rooms || '',
    size: r.size || '',
    description: r.description || '',
    amenities: extractAmenities(r.title + ' ' + r.description),
    available: 'Jun – Dec',
    image: r.image || '',
    url: r.href?.startsWith('http') ? r.href : `https://www.zonaprop.com.ar${r.href}`,
    scrapedAt: Date.now(),
  })).filter(l => l.url.includes('zonaprop') || l.title.length > 3)
}

// ── Argenprop scraper ─────────────────────────────────────────────────────────

async function scrapeArgenprop(): Promise<Listing[]> {
  const url = 'https://www.argenprop.com/departamento-en-alquiler-temporario-en-capital-federal--ciudad-de-buenos-aires?orden=publicacion-desc'

  const script = `
    (() => {
      const results = []
      const cards = Array.from(document.querySelectorAll(
        '.listing__item, [class*="card-property"], [class*="listing-card"], article[class*="prop"]'
      ))
      const fallback = cards.length === 0
        ? Array.from(document.querySelectorAll('article, li, div')).filter(el => {
            const depth = el.querySelectorAll('*').length
            return depth > 5 && depth < 80 &&
              el.querySelector('[class*="price"], .price') &&
              el.querySelector('a[href]')
          })
        : []
      const all = cards.length > 0 ? cards : fallback

      all.forEach(card => {
        try {
          const id = card.dataset?.id || Math.random().toString(36).slice(2)
          const titleEl = card.querySelector('h2, h3, [class*="title"]')
          const priceEl = card.querySelector('[class*="price"], .price')
          const addrEl = card.querySelector('[class*="address"], [class*="location"], [class*="direction"]')
          const imgEl = card.querySelector('img')
          const linkEl = card.querySelector('a[href]')
          const roomsEl = card.querySelector('[class*="room"], [class*="dorm"], [class*="bedroom"], [class*="ambiente"]')

          // Size: try named selectors, then find any short span/li that starts with digits followed by 'm'
          const sizeEl = card.querySelector('[class*="surface"], [class*="size"], [class*="m2"], [class*="area"], [class*="feature-value"], [class*="main-feature"]')
          let size = sizeEl?.textContent?.trim() || ''
          if (!size) {
            const allEls = Array.from(card.querySelectorAll('span, li'))
            const found = allEls.find(function(el) {
              const t = (el.textContent || '').trim()
              return t.length < 20 && /^\d+\s*m/i.test(t)
            })
            size = found ? (found.textContent || '').trim() : ''
          }

          const title = titleEl?.textContent?.trim() || ''
          const price = priceEl?.textContent?.trim() || ''
          const address = addrEl?.textContent?.trim() || ''
          const image = imgEl?.src || imgEl?.dataset?.src || ''
          const href = linkEl?.href || ''
          const rooms = roomsEl?.textContent?.trim() || ''

          // Description: named selector first, then any <p> with real text
          const descEl = card.querySelector('[class*="card__description"], [class*="description"], [class*="desc"]')
          let description = descEl ? (descEl.textContent || '').trim() : ''
          if (!description) {
            const pTags = Array.from(card.querySelectorAll('p'))
            const found = pTags.find(function(p) {
              const t = (p.textContent || '').trim()
              return t.length > 30 && t[0] !== '$' && isNaN(Number(t[0]))
            })
            description = found ? (found.textContent || '').trim() : ''
          }

          if ((title || price) && href) {
            results.push({ id, title, price, address, image, href, rooms, size, description })
          }
        } catch(e) {}
      })
      return results
    })()
  `

  const raw = await scrapeWithBrowser(url, script, 5000)
  return raw.map(r => ({
    id: `ap-${r.id}`,
    source: 'Argenprop' as const,
    title: r.title || 'Departamento',
    address: r.address || '',
    neighborhood: extractNeighborhood(r.address),
    price: r.price || '',
    priceUSD: parseUSD(r.price),
    rooms: r.rooms || '',
    size: r.size || '',
    description: r.description || '',
    amenities: extractAmenities(r.title + ' ' + r.description),
    available: 'Jun – Dec',
    image: r.image || '',
    url: r.href?.startsWith('http') ? r.href : `https://www.argenprop.com${r.href}`,
    scrapedAt: Date.now(),
  })).filter(l => l.url.length > 10)
}

// ── MercadoLibre API ──────────────────────────────────────────────────────────

async function scrapeMercadoLibre(): Promise<Listing[]> {
  try {
    // MLA1459 = Departamentos | TUxBUENBUGw3M2E1 = Capital Federal
    const { data } = await axios.get('https://api.mercadolibre.com/sites/MLA/search', {
      params: {
        category: 'MLA1459',
        q: 'departamento amoblado temporario',
        state_id: 'TUxBUENBUGw3M2E1',
        limit: 50,
      },
      headers: { 'User-Agent': 'Mozilla/5.0' },
      timeout: 10000,
    })

    const items = data.results || []
    const listings: Listing[] = []

    for (const item of items) {
      // Get attributes
      const attrs: Record<string, string> = {}
      for (const a of item.attributes || []) {
        attrs[a.id] = a.value_name || a.values?.[0]?.name || ''
      }

      const rooms = attrs['ROOMS'] || attrs['BEDROOMS'] || ''
      const size = attrs['TOTAL_AREA'] ? `${attrs['TOTAL_AREA']}m²` : attrs['COVERED_AREA'] ? `${attrs['COVERED_AREA']}m²` : ''
      const neighborhood = item.location?.neighborhood?.name || item.location?.city?.name || ''
      const address = [item.location?.address_line, neighborhood].filter(Boolean).join(', ')

      const priceNum = item.price || 0
      const currency = item.currency_id || 'ARS'
      const priceStr = priceNum ? `${currency} ${priceNum.toLocaleString()}` : ''

      listings.push({
        id: `ml-${item.id}`,
        source: 'MercadoLibre',
        title: item.title || '',
        address,
        neighborhood,
        price: priceStr,
        priceUSD: parseUSD(priceStr),
        rooms: rooms ? `${rooms} amb.` : '',
        size,
        description: item.title || '',
        amenities: extractAmenities(item.title + ' ' + Object.values(attrs).join(' ')),
        available: 'Jun – Dec',
        image: item.thumbnail?.replace('I.jpg', 'O.jpg') || item.thumbnail || '',
        url: item.permalink || '',
        scrapedAt: Date.now(),
      })
    }
    return listings
  } catch (e) {
    console.error('MercadoLibre scrape error:', e)
    return []
  }
}

// ── Properati scraper ─────────────────────────────────────────────────────────

async function scrapeProperati(): Promise<Listing[]> {
  const url = 'https://www.properati.com.ar/s/capital-federal/departamento/alquiler/?furnishing=furnished&order=newest'

  const script = `
    (() => {
      const results = []
      const cards = Array.from(document.querySelectorAll(
        '[class*="listing-card"], [class*="property-card"], [class*="card-listing"], article'
      ))
      const fallback = cards.length === 0
        ? Array.from(document.querySelectorAll('article, li, div')).filter(el => {
            const depth = el.querySelectorAll('*').length
            return depth > 5 && depth < 100 &&
              el.querySelector('[class*="price"]') &&
              el.querySelector('a[href]')
          })
        : []
      const all = cards.length > 0 ? cards : fallback

      all.forEach(card => {
        try {
          const id = Math.random().toString(36).slice(2)
          const titleEl = card.querySelector('h2, h3, [class*="title"]')
          const priceEl = card.querySelector('[class*="price"]')
          const addrEl = card.querySelector('[class*="address"], [class*="location"]')
          const imgEl = card.querySelector('img')
          const linkEl = card.querySelector('a[href]')
          const roomsEl = card.querySelector('[class*="room"], [class*="bedroom"], [class*="ambiente"]')

          // Size with regex fallback
          const sizeEl = card.querySelector('[class*="surface"], [class*="m2"], [class*="area"]')
          let size = sizeEl?.textContent?.trim() || ''
          if (!size) {
            const lis = Array.from(card.querySelectorAll('li, span'))
            const liM2 = lis.find(el => /\d+\s*m[²2]/i.test(el.textContent || ''))
            size = liM2?.textContent?.trim() || ''
          }
          if (!size) {
            const m2 = (card.innerText || card.textContent || '').match(/\b(\d+(?:[.,]\d+)?)\s*m[²2]/i)
            if (m2) size = m2[0].trim()
          }

          const title = titleEl?.textContent?.trim() || ''
          const price = priceEl?.textContent?.trim() || ''
          const address = addrEl?.textContent?.trim() || ''
          const href = linkEl?.href || ''
          const rooms = roomsEl?.textContent?.trim() || ''

          // Description: try multiple selectors
          const descEl = card.querySelector('[class*="description"], [class*="desc"]')
          const description = descEl?.textContent?.trim() || ''

          if ((title || price) && href && href.includes('properati')) {
            results.push({
              id, title, price, address,
              image: imgEl?.src || imgEl?.dataset?.src || '',
              href, rooms, size, description,
            })
          }
        } catch(e) {}
      })
      return results
    })()
  `

  const raw = await scrapeWithBrowser(url, script, 5000)
  return raw.map(r => ({
    id: `pr-${r.id}`,
    source: 'Properati' as const,
    title: r.title || 'Departamento',
    address: r.address || '',
    neighborhood: extractNeighborhood(r.address),
    price: r.price || '',
    priceUSD: parseUSD(r.price),
    rooms: r.rooms || '',
    size: r.size || '',
    description: r.description || '',
    amenities: extractAmenities(r.title + ' ' + r.description),
    available: 'Jun – Dec',
    image: r.image || '',
    url: r.href?.startsWith('http') ? r.href : `https://www.properati.com.ar${r.href}`,
    scrapedAt: Date.now(),
  })).filter(l => l.url.length > 10)
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const ARS_TO_USD = 0.00072

function parseUSD(price: string): number | null {
  if (!price) return null

  let totalUSD = 0
  let hasAny = false

  // Split on '+', 'y', 'más' separators so "USD 900 + 240 expensas" → two parts
  const parts = price.split(/\s*\+\s*|\s+y\s+|\s+más\s+/i)

  for (const part of parts) {
    // 1. Explicit USD/U$S marker → dollars
    const usdMatch = part.match(/(?:USD?|U\$S)\s*\$?\s*([\d.,]+)/i)
    if (usdMatch) {
      const val = parseFloat(usdMatch[1].replace(/[.,](?=\d{3})/g, '').replace(',', '.'))
      if (!isNaN(val) && val > 0) { totalUSD += val; hasAny = true; continue }
    }

    // 2. Peso: number with .000 or ,000 thousand separator (e.g. 700.000 or 700,000)
    const pesoMatches = part.match(/\d{1,3}(?:[.,]\d{3})+/g)
    if (pesoMatches) {
      for (const m of pesoMatches) {
        const val = parseFloat(m.replace(/[.,]/g, ''))
        if (!isNaN(val) && val > 0) { totalUSD += val * ARS_TO_USD; hasAny = true }
      }
      continue
    }

    // 3. Bare number (e.g. "$ 240 expensas" or "240 expensas")
    //    If we already have a USD base price and the number is small → treat as USD expense
    //    If the number is large (>= 10000) → treat as pesos
    const bareMatch = part.match(/\$?\s*(\d+(?:[.,]\d{1,2})?)(?!\d)/)
    if (bareMatch) {
      const val = parseFloat(bareMatch[1].replace(',', '.'))
      if (!isNaN(val) && val > 0) {
        if (val >= 10000) {
          totalUSD += val * ARS_TO_USD; hasAny = true
        } else if (hasAny && val > 0) {
          // Small number in USD context (like "240 expensas") → USD
          totalUSD += val; hasAny = true
        }
      }
    }
  }

  return hasAny ? Math.round(totalUSD) : null
}

function extractNeighborhood(address: string): string {
  if (!address) return ''
  const hoods = ['Palermo', 'Recoleta', 'San Telmo', 'Belgrano', 'Caballito', 'Flores',
    'Almagro', 'Villa Crespo', 'Colegiales', 'Núñez', 'Balvanera', 'Constitución',
    'Barracas', 'Monserrat', 'San Nicolás', 'Retiro', 'Puerto Madero', 'La Boca',
    'Boedo', 'Villa del Parque', 'Chacarita', 'Villa Urquiza', 'Liniers', 'Floresta']
  for (const h of hoods) {
    if (address.toLowerCase().includes(h.toLowerCase())) return h
  }
  return address.split(',')[0]?.trim() || ''
}

function extractAmenities(text: string): string[] {
  const t = text.toLowerCase()
  const found: string[] = []
  if (/wifi|internet/.test(t)) found.push('WiFi')
  if (/pileta|piscina|pool/.test(t)) found.push('Pool')
  if (/gimnasio|gym/.test(t)) found.push('Gym')
  if (/parking|cochera|garage/.test(t)) found.push('Parking')
  if (/terraza|balc[oó]n/.test(t)) found.push('Balcony')
  if (/laundry|lavadero|lavadora/.test(t)) found.push('Laundry')
  if (/amoblado|furnished|mobiliado/.test(t)) found.push('Furnished')
  if (/aire acondicionado|a\/c|air cond/.test(t)) found.push('A/C')
  if (/loft/.test(t)) found.push('Loft')
  if (/seguridad|security|portero/.test(t)) found.push('Security')
  return found
}

// ── IPC handlers ──────────────────────────────────────────────────────────────

ipcMain.handle('scrape', async (_event, filters?: { maxUSD?: number }) => {
  console.log('Starting scrape of all sources...', filters)
  const [zp, ap, ml, pr] = await Promise.allSettled([
    scrapeZonaprop(filters?.maxUSD),
    scrapeArgenprop(),
    scrapeMercadoLibre(),
    scrapeProperati(),
  ])

  const all: Listing[] = [
    ...(zp.status === 'fulfilled' ? zp.value : []),
    ...(ap.status === 'fulfilled' ? ap.value : []),
    ...(ml.status === 'fulfilled' ? ml.value : []),
    ...(pr.status === 'fulfilled' ? pr.value : []),
  ]

  const sources = {
    Zonaprop: zp.status === 'fulfilled' ? zp.value.length : 0,
    Argenprop: ap.status === 'fulfilled' ? ap.value.length : 0,
    MercadoLibre: ml.status === 'fulfilled' ? ml.value.length : 0,
    Properati: pr.status === 'fulfilled' ? pr.value.length : 0,
  }

  console.log('Scrape complete:', sources)
  return { listings: all, sources, scrapedAt: Date.now() }
})

ipcMain.handle('open-url', (_event, url: string) => {
  shell.openExternal(url)
})
