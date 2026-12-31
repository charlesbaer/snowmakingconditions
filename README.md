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

## Security
- **Strict CSP & Trusted Types**: Production builds inject a `<meta http-equiv="Content-Security-Policy">` policy via [vite.config.ts](vite.config.ts) restricting scripts, styles, fonts, and images to `'self'` (plus `data:` for the favicon), `connect-src` to `https://api.open-meteo.com` only, and enforcing `require-trusted-types-for 'script'`.
- **Zero `innerHTML` & strict parsing**: All UI rendering uses safe DOM APIs (`createElement`, `textContent`, `replaceChildren`). Open-Meteo responses are validated for finite physical ranges, anchored ISO timestamps, and safe timezone strings, with a 12s timeout and bounded cache. Resort packs enforce strict ID slugs, length limits, and reject prototype-pollution keys.
- **Privacy & Referrer Hygiene**: Fonts are self-hosted (no requests to Google Fonts). Sends `no-referrer` on the document and Open-Meteo fetches (`credentials: 'omit'`). Geolocation coordinates stay strictly in the browser and are never transmitted directly (only the selected resort's coordinates are queried).
- **CI/CD Hardening**: GitHub Actions pins all actions to commit SHAs, pins `firebase-tools`, isolates build jobs from deployment jobs, disables `persist-credentials`, and scopes deployment credentials to dedicated environments (`github-pages`, `firebase-live`, and `firebase-preview`).
- **HTTP-only headers** (configured in [firebase.json](firebase.json); not enforceable via `<meta>` on GitHub Pages — configure similarly on Cloudflare Pages or Netlify):
  - `Content-Security-Policy: frame-ancestors 'none'`
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `Cross-Origin-Opener-Policy: same-origin`
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=(), usb=()`

## Attribution
Weather data provided by [Open-Meteo](https://open-meteo.com/) under CC BY 4.0. Self-hosted fonts [Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) are licensed under the SIL Open Font License 1.1.
