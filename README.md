# Geolarium

A bilingual geography game that remembers what you don't know: a daily climb beside Everest where rare answers fly higher, two more daily challenges by location and flag, and a personal atlas that fills in as you master each country.

**Play:** https://geolarium.vercel.app

## Stack
Next.js, React, TypeScript and Tailwind CSS; the globe is drawn with d3-geo on canvas, and the climb in WebGL2 with shaders of its own. The game rules live in `src/engine/`, plain TypeScript tested with Vitest. Static site: progress stays in the browser (localStorage).

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm run data       # regenerate src/data from world-countries + world-atlas
npm run flags      # copy flag SVGs to public/flags (runs before dev and build)
npm test           # engine tests (Vitest)
npm run test:e2e   # the daily against the Go service, in Chrome (see e2e/README.md)
npm run typecheck
npm run build
```

## Data sources
- Countries: [world-countries](https://github.com/mledoze/countries) (ODbL)
- Map: [world-atlas](https://github.com/topojson/world-atlas), from Natural Earth (public domain)
- Flags: [flag-icons](https://github.com/lipis/flag-icons) (MIT)

Borders are reference borders from Natural Earth, not a political position.

## License
Code under the [MIT License](LICENSE). The generated country data (`src/data/countries.json`, `src/data/distances.json`) derives from world-countries and is under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
