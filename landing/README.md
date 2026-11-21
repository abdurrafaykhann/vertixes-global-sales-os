# Landing page

A single-page tour of the Vertixes Sales & Agency OS: a 3D funnel hero, the eleven-stage pipeline, an interactive model of the sending gate, and every screen of the app with a short explanation. Built with Vite, Three.js, GSAP and Lenis; plain JavaScript, no framework.

```bash
cd landing
npm ci
npm run dev      # http://localhost:5190
npm run build    # static output in dist/
```

Notes

- All copy lives in `src/content.js`. Every claim there comes from the product's own screens, docs or tests; numbers marked "sample" describe the generated sample data on the demo site, never real results.
- The screenshots in `public/shots` are captured from the sample-data build of the app (fictional companies, every address on the reserved `.example` domain).
- It respects `prefers-reduced-motion` (no pinning or scroll effects) and falls back to a plain dark page without WebGL. Add `?reduced` to the URL to preview the reduced-motion layout.
