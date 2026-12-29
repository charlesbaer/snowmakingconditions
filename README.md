# snowmakingconditions
A simple app showing when snowmaking is possible including your local resort. Not all resorts need to make snow, but in El Niño years, some on the East Coast do!

## Features
- **Interactive Wet-Bulb Chart**: Plots air temperature vs. relative humidity with exact, elevation-adjusted iso-wet-bulb bands (**Optimal** ≤ 20°F, **Good** 20–25°F, **Marginal** 25–28°F, **Too Warm** > 28°F). Hover to inspect any condition or click to pin a hypothetical test point.
- **Live Weather, 7-Day Slider & 5-Day Forecast**: Fetches current conditions and 7 days of hourly forecasts from [Open-Meteo](https://open-meteo.com/) (free, CORS-enabled, no API key required) adjusted for the resort's **Base**, **Mid**, or **Summit** elevation. Scrub the **7-Day Forecast** slider (with clickable date ticks and **+72h forecast path** overlay) to see how snowmaking opportunities evolve, or jump straight to a day's coldest window from the **5-Day Forecast** list.
- **Locate Nearest Resort or Browse**: One-click geolocation finds the closest US ski resorts (with quick-switch nearby chips), or filter by region and select from 90+ US resorts grouped by subregion.
- **Units, Theme & Accessibility**: Instant **°F / °C** conversion, **Auto / Light / Dark** theme toggle, keyboard-friendly semantic controls, screen-reader announcements, and a collapsible wet-bulb reference table alternative.

## Local Development
```bash
npm install
npm run dev      # start local dev server
npm test         # run Vitest unit tests
npm run build    # type-check and build static bundle into dist/
npm run preview  # preview production dist/ locally
```

## Adding International Resort Packs
The resort catalog is modular. Drop any valid JSON file into `src/data/resorts/packs/` (for example `canada.json` or `europe.json`), and Vite automatically discovers, validates, and surfaces a Country/Pack dropdown filter:

```json
{
  "packId": "ca",
  "country": "CA",
  "label": "Canada",
  "resorts": [
    {
      "id": "ca-bc-whistler",
      "name": "Whistler Blackcomb",
      "stateOrRegion": "BC",
      "subregion": "British Columbia",
      "lat": 50.1163,
      "lon": -122.9574,
      "elevationFt": { "base": 2214, "summit": 7494 }
    }
  ]
}
```

Each resort requires a globally unique `id`, `name`, `stateOrRegion`, `subregion`, WGS84 `lat`/`lon`, and `elevationFt: { base, summit }` where `summit >= base`.

## Hosting Options
This app is 100% static (zero backend, zero API keys) and uses `base: './'` in `vite.config.ts` so `dist/` deploys unchanged to any static host:
- **GitHub Pages** (workflow included at `.github/workflows/deploy-pages.yml`): Free for **public** repositories (private repositories require GitHub Pro to enable Pages). In repository settings, go to **Settings → Pages → Source: GitHub Actions**.
- **Cloudflare Pages / Netlify / Vercel / Firebase Hosting**: All offer generous free tiers that deploy directly from a **private** GitHub repo using `npm run build` and output directory `dist`.

## Attribution
Weather data provided by [Open-Meteo](https://open-meteo.com/) under CC BY 4.0.
