# Geolarium

A bilingual geography game that remembers what you don't know: daily challenges by location and flag, and a personal atlas that fills in as you master each country.

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm run data       # regenerate src/data from world-countries + world-atlas
npm run flags      # copy flag SVGs to public/flags (runs before dev and build)
npm test           # engine tests (Vitest)
npm run typecheck
npm run build
```

## Data sources
- Countries: [world-countries](https://github.com/mledoze/countries) (ODbL)
- Map: [world-atlas](https://github.com/topojson/world-atlas), from Natural Earth (public domain)
- Flags: [flag-icons](https://github.com/lipis/flag-icons) (MIT)

Borders are reference borders from Natural Earth, not a political position.
