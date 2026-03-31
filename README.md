# BA Apartments

A macOS desktop app for browsing furnished apartment rentals in Buenos Aires. Scrapes Zonaprop, Argenprop, MercadoLibre, and Properati into a unified feed with filtering and price conversion.

## Download

**[Download BA Apartments for macOS (Apple Silicon)](https://github.com/crhv63/ba-apartments/releases/latest)**

Unzip and open the `.dmg`, drag **BA Apartments** to your Applications folder, then launch it.

> Requires macOS on Apple Silicon (M1/M2/M3). Not code-signed — on first launch, right-click the app → Open to bypass Gatekeeper.

---

## What it does

- Scrapes 4 major Buenos Aires rental sites simultaneously
- Converts all prices to USD (ARS → USD at the current blue dollar rate)
- Includes expenses (`expensas`) in the USD total
- Filters by max price, minimum size, minimum rooms, and neighborhood
- Click a source badge to show only that source's listings
- Click **View →** on any listing to open it in your browser

## Sources

| Source | Type |
|---|---|
| [Zonaprop](https://www.zonaprop.com.ar) | Browser scrape (6 pages) |
| [Argenprop](https://www.argenprop.com) | Browser scrape |
| [MercadoLibre](https://www.mercadolibre.com.ar) | Public API |
| [Properati](https://www.properati.com.ar) | Browser scrape |

Scraping takes 15–60 seconds on first run. Results are not cached — hit Refresh to fetch fresh listings.

## Filters

- **Max USD** — hides listings above your budget (also encodes into the Zonaprop URL for server-side filtering)
- **Min m²** — minimum covered area
- **Min rooms** — minimum number of ambientes
- **Neighborhood** — text search across neighborhood, address, and title fields
- **Sort** — by newest or price ascending

## How it works

Built with [Electron](https://www.electronjs.org/) + [React](https://react.dev/) + TypeScript via [electron-vite](https://electron-vite.org/). Browser-based scraping uses hidden `BrowserWindow` instances to load and parse JavaScript-rendered pages without being blocked by bot detection. The MercadoLibre integration uses their public search API directly.

## Building from source

```bash
git clone https://github.com/crhv63/ba-apartments.git
cd ba-apartments
npm install
npm run dev       # development mode
npm run dist      # build macOS DMG
```
