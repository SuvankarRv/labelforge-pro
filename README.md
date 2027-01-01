# LabelForge Pro — 3D Smart Shipping Label Studio

Built by **Suvankar Roychoudhury** · GitHub: https://github.com/SuvankarRv/labelforge-pro  
100% offline HTML/CSS/JS shipping label studio — no uploads, no login, no limits.

## How to Run (4 Options)
1. **Windows (Recommended):** Double-click **`Launch_LabelForge_Pro.bat`**.
   - Automatically starts a fast local Python server (enables PDF.js Web Worker) and opens LabelForge Pro in your browser.
   - If Python isn't installed, it safely opens `index.html` directly!
2. **Direct Open (Any OS):** Double-click `index.html` in Chrome or Edge.
3. **VS Code:** Open this folder in VS Code and click **Go Live** (Live Server extension).
4. **Free Online Hosting:** Upload this folder to GitHub Pages or Netlify to use on phone and PC anywhere.

## Folder Structure
- `Launch_LabelForge_Pro.bat` — One-click Windows launcher
- `index.html` — Main 3D app UI, modals & About/Guide page
- `styles.css` — 3D glassmorphic animated light/dark design
- `vendor/` — Offline copies of `pdf-lib`, `pdf.js`, `pdf.worker.js`, and `qrcode.js`
- `js/detect.js` — Per-page layout detection, courier detection, SKU groups & repeat/COD order alerts
- `js/caption.js` — Big bold SKU/Size/QT/Color/Time caption table & vector Store QR card
- `js/engine.js` — Multi-marketplace PDF processor, Amazon/AJIO matcher, summary generator, thermal & A4 sheet imposition
- `js/grid.js` — Drag-and-drop thumbnail grid & manual crop rectangle drawer
- `js/app.js` — Controller, `localStorage` settings persistence, 3D tilt parallax, modals & export

