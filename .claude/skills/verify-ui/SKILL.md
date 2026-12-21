---
name: verify-ui
description: Check a StockBrief UI change in headless Edge at desktop and mobile widths, light and dark, without reading screenshots blindly. Use after changing any page or component.
---

# Verify a UI change

1. `npm run typecheck && npm test` first; fix failures before looking at pixels.
2. Serve the app: the user's dev server is usually on `http://localhost:5173`; otherwise `npx vite preview --port 4173` (build first) and poll until it answers. Start it in the background and stop only the PID you started.
3. Drive Edge headless with `puppeteer-core` (install it in the scratchpad directory, not the repo): executable `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`. Use `waitUntil: 'load'` plus short sleeps, never `networkidle0` (the app keeps polling).
4. Seed state with `evaluateOnNewDocument` writing `stockbrief:state:v1` (guard with `if (!localStorage.getItem(...))` so toggles persist).
5. Check, in order, before viewing any image: no console errors (the RBI CORS probe error is known and fine), no horizontal overflow (`scrollWidth <= innerWidth`) at 1280 and 390 px, the expected `data-testid` elements exist. Only then take a screenshot and look at it once per width/theme.
6. Report what you saw, and anything you did not check (for example dark mode).
