# TV Remotes — Multi-TV Web, PWA & Native Android Remote Deck

Zero-dependency multi-TV remote control suite for **LG webOS**, **Fire TV / Android TV (ADB)**, **Roku**, and **Samsung Smart TVs**, pairing a Node.js ES module server and installable PWA with a native Kotlin Android app (`com.cham.tvremotes`).

## Features
- **Multi-Protocol TV Drivers**: Native implementations for LG webOS (`WebSocket` SSAP + `clientKey` pairing), Fire TV / Android TV (`adb` & `dadb` on Android), Roku ECP (`port 8060`), and Samsung Smart TVs (`port 8002`), plus Wake-on-LAN (`wol.js` / `WakeOnLan.kt`).
- **1-Click App Launcher & HDMI Inputs**: Direct launch shortcuts for Xbox, Plex, DIRECTV, YouTube, Netflix, Amazon Luna, Twitch, Crunchyroll, and Prime Video, alongside HDMI 1–4 switching, Mirror, Multi View, and All TVs Off.
- **Touchpad, D-Pad & Quick-Fill**: Apple Control Center-style touchpad and D-Pad remote views, hardware volume key mapping, voice input, and quick-fill text chips.
- **Subnet Auto-Discovery**: Concurrent `/24` LAN scanner (`server/discovery.js` & `LanDiscovery.kt`) probing ports `3001`, `3000`, `5555`, `8060`, and `8002` plus connected ADB devices.
- **Native Android App Extras**: WebView bridge (`MainActivity.kt`), Android Quick Settings tile (`AllTvsOffTileService` in `QuickTiles.kt`), and a home-screen remote widget (`TvRemoteWidgetProvider.kt`).

## Project Structure
- `server/` — Zero-dependency Node.js HTTP server (`index.js`), device/profile JSON store (`store.js`), LAN discovery (`discovery.js`), Wake-on-LAN (`wol.js`), app catalog (`apps.js`), and protocol drivers (`drivers/adb.js`, `webos.js`, `roku.js`, `samsung.js`, `wsClient.js`).
- `public/` — Mobile-first dark anodized hardware instrument PWA (`index.html`, `styles.css`, `app.js`, `manifest.json`, `icon.svg`).
- `android/` — Kotlin Android project (`compileSdk 35`, `minSdk 26`) with OkHttp, Coroutines, `dadb`, Quick Settings tile, and AppWidget.
- `scripts/sync-android-assets.mjs` — Syncs `public/` assets into `android/app/src/main/assets/web/`.
- `Start-TV-Remotes.ps1` — PowerShell launcher starting `server/index.js` on port `3780`.

## Quick Start
```powershell
.\Start-TV-Remotes.ps1
# or: npm start
```
Then open `http://localhost:3780` (or the printed LAN URL on your phone).
