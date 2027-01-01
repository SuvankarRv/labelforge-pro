# CropMate — Open-Source Shipping Label Studio

Built by **Suvankar** · License: **MIT** · Repository: https://github.com/SuvankarRv/labelforge-pro  
Live Web App: https://suvankarrv.github.io/labelforge-pro/

CropMate is a free, open-source, 100% client-side shipping label cropper and formatter for Indian e-commerce sellers. All PDF processing happens strictly inside your browser — zero uploads, zero sign-ups, and zero page limits.

## Features
- **5 Marketplaces:** Meesho, Flipkart (E-Kart), Amazon, Snapdeal, and AJIO Match — plus Merge PDF, Rearrange Pages, and Manual Crop Box tools.
- **Cross-Marketplace Auto Detection:** Automatically detects label layouts even if dropped on the wrong tab.
- **Big Bold SKU Caption Table:** Adjustable `100%` to `350%` caption size with toggleable `SKU`, `Size`, `QT`, `Color`, and `Time` fields. Multi-quantity orders (`QT > 1`) are automatically highlighted.
- **Direct Print & Selective Export:** Print or download a single label, a custom checkbox selection, or the full batch via direct native print dialog (no popup blockers).
- **Thermal & A4 Sheet Sizes:** Natural crop size, `4x6`, `4x4`, `3x5` thermal rolls, and A4 sheets (`4`, `6`, or `8` per sheet).
- **Extras:** Keep/remove Tax Invoice, optional message above label, sequential page numbers, vector Store & Brand QR footer card (with optional per-account QR link mapping), Courier/Routing Code & Ship Date sorting, optional Amazon inside-label 4x6 overlay caption, browser-native barcode AWB fallback for AJIO, SKU alias groups, repeat/COD order alerts, Dispatch Summary cover page, and installable offline PWA support (`manifest.json` + `sw.js`).

## How to Run
1. **Live Website:** Open https://suvankarrv.github.io/labelforge-pro/ on desktop or mobile.
2. **Windows Launcher:** Double-click `Launch_CropMate.bat` (auto-starts a local HTTP server via Python, or falls back to opening `index.html`).
3. **Offline Direct Open:** Open `index.html` directly in Chrome, Edge, or Brave.
4. **VS Code:** Open this folder and click **Go Live** (Live Server extension).

## Android App (APK) & Auto-Updates
- **Download APK:** https://suvankarrv.github.io/labelforge-pro/downloads/CropMate.apk
- **Same Features, Mobile Friendly:** Hosts the live CropMate web app inside a lightweight Android WebView with native PDF multi-file picker, saving directly to `Downloads/CropMate/`, and native Android `PrintManager` printing.
- **Automatic Feature Sync & Notifications:** Every website update on GitHub Pages appears automatically inside the app. Bump `webVersion` (or `apkVersionCode` for a new APK release) in `version.json` to trigger an **"Update your app"** notification on users' phones (checked on launch, resume, and every 6 hours via Android `JobScheduler`).
- **Source & Build:** Pure Android SDK project in `android/` — run `CROPMATE_KEYSTORE_PASS=... bash android/build_apk.sh` to build and sign a new APK.

## Open-Source Libraries
- **pdf-lib** (MIT License; bundles `tslib` under Apache 2.0)
- **PDF.js** (Apache License 2.0, Mozilla Foundation)
- **qrcode-generator** (MIT License, Kazuhiko Arase)

See [vendor/THIRD_PARTY_NOTICES.txt](vendor/THIRD_PARTY_NOTICES.txt) for full third-party license notices.

## Feedback & Bug Report
Found a bug, label-cropping issue, or have a feature suggestion?
- **Email:** coktultulp2@gmail.com
- **GitHub Issues:** https://github.com/SuvankarRv/labelforge-pro/issues

## Trademark Disclaimer
CropMate is an independent open-source tool and is not affiliated with, endorsed by, or sponsored by Meesho, Flipkart, Amazon, Snapdeal, or AJIO. Their names and stylized marks belong to their respective owners and are used solely to identify supported shipping label PDF formats.

## License
Released under the [MIT License](LICENSE). Copyright (c) 2027 Suvankar.
