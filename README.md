# Remix Soup

![Build & Release](https://github.com/djsoup/remix-soup/actions/workflows/release.yml/badge.svg)

**Remix Soup** is a cross-platform **Tauri v2** + React + TypeScript non-linear video and audio edit studio built specifically for creating and editing **VirtualDJ (`.vdjedit`)** files—with multi-layer remix video editing, Ripple editing, dual-waveform alignment, per-track VirtualDJ `.vdjstems` playback, beat-locked timestretching, Song Phases (`Type="remix"`), Automix POIs (`AM` lane), interactive Synced Lyrics editing with safe `extra.db` sync, multi-slider Video FX Action POIs with custom plugin auto-discovery, full VDJ POI inspection & filtering, fast-seek proxy caching, and Track Cleaner edits.

See [USER_MANUAL.md](USER_MANUAL.md) for the complete studio guide.

## Desktop Downloads

Every push to `main` builds and publishes incremental versioned installers on [GitHub Releases](https://github.com/djsoup/remix-soup/releases):

| Platform | Package | Notes |
| :--- | :--- | :--- |
| **Windows (x64)** | `Remix-Soup-Setup-v1.0.<N>.exe` | Per-user NSIS installer with WebView2 bootstrapper & silent install/uninstall smoke test |
| **macOS (Universal)** | `Remix-Soup-macOS-Universal-v1.0.<N>.dmg` | Native Universal binary (`arm64` + `x86_64`) |
| **Linux (x64 AppImage)** | `Remix-Soup-Linux-x64-v1.0.<N>.AppImage` | Portable AppImage built on Ubuntu 22.04 |
| **Linux (Debian/Ubuntu)** | `Remix-Soup-Linux-x64-v1.0.<N>.deb` | Native `.deb` package |
| **Verification** | `SHA256SUMS-v1.0.<N>.txt` | SHA-256 checksums for all release assets |

## Local Development & Builds

Requirements: **Node.js 22+**, **Rust stable** (`rustc`/`cargo`), and OS WebView prerequisites (WebView2 on Windows, Xcode CLT on macOS, `libwebkit2gtk-4.1-dev` + `libayatana-appindicator3-dev` on Linux). Optional **FFmpeg / FFprobe** enables proxy video caching and `.vdjstems` demuxing.

```bash
npm install
npm run typecheck    # TypeScript check
npm test             # Vitest unit tests
npm run build        # Production Vite renderer build
npm run dev          # Launch Tauri v2 desktop app in dev mode
npm run tauri:build  # Build native installer(s) for current OS
cargo test --manifest-path src-tauri/Cargo.toml   # Rust backend unit tests
```

## Signed Auto-Updates (Single Keypair for All 3 Desktops)

One minisign keypair signs Windows, macOS, and Linux updater artifacts:

1. Generate a keypair locally (`signing/` is gitignored):
   ```bash
   npx tauri signer generate -w signing/tauri-updater.key
   ```
2. Paste the contents of `signing/tauri-updater.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` and push.
3. Add `signing/tauri-updater.key` as GitHub Actions secret `TAURI_SIGNING_PRIVATE_KEY` (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if passphrase-protected). CI automatically emits signed updater bundles and `latest.json`.
4. Because `djsoup/remix-soup` is private, open **Updates** in the top header bar (or via the system tray menu) and paste a fine-grained GitHub PAT with **Contents: Read-only** access to check and install updates in-app.

## Data Directory Compatibility

Remix Soup preserves the `vdj-video-nle` data directory so existing caches and backups remain intact across upgrades:
- **Windows:** `%APPDATA%\vdj-video-nle\`
- **macOS:** `~/Library/Application Support/vdj-video-nle/`
- **Linux:** `$XDG_CONFIG_HOME/vdj-video-nle/` (or `~/.config/vdj-video-nle/`)
