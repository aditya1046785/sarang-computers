# Bundled Windows Binaries (`extraResources/bin`)

When building the all-in-one Windows installer (`PrintFlow-Setup-1.0.0.exe`), `electron-builder` copies everything inside this folder into the installer automatically so the shop owner never has to install anything separately:

1. **`SumatraPDF.exe`** — Portable 64-bit SumatraPDF (silent PDF printing)
2. **`cloudflared.exe`** — Cloudflare Named Tunnel client (optional, for Online QR Mode)
3. **`LibreOffice/program/soffice.exe`** — Self-contained LibreOffice headless converter (`.docx` → `.pdf`)

The included GitHub Actions workflow (`.github/workflows/build-windows.yml`) downloads and bundles all three automatically on a Windows runner and outputs a single `PrintFlow-Setup-1.0.0.exe`.
