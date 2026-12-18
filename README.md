# PrintFlow — Local Front-Page Automation & QR Print System (Windows)

Offline-first Windows desktop/local-web application for print shops.

- **Offline Mode:** Upload Master `.docx` templates once, save reusable Presets (pre-filling subject, faculty, code), and print walk-in or Excel batch jobs in seconds without opening MS Word.
- **Online QR Mode (Optional):** Toggle individual Presets `Online`, start your Cloudflare Named Tunnel, print the Wall QR poster, and approve student tokens with one click. Nothing prints without explicit owner approval.

---

## Windows Requirements

1. **Node.js v20+ LTS** — https://nodejs.org
2. **LibreOffice** (for headless `.docx` → `.pdf` conversion) — https://www.libreoffice.org/download/
3. **SumatraPDF (Portable 64-bit)** — rename to `SumatraPDF.exe` and drop into `bin/SumatraPDF.exe`
4. **cloudflared** *(optional, for Online QR Mode)* — place `cloudflared.exe` in `bin/` or in `PATH`

Run the included Windows environment check at any time:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1
```

---

## Quick Start (Windows)

1. Double-click **`start-printflow.bat`**.
2. On first run it installs dependencies, builds both the server and frontend, and starts `http://127.0.0.1:4000`.
3. Your browser opens the **Owner Dashboard** at `http://127.0.0.1:4000/admin`.

For development on any OS:
```bash
npm install
npm --prefix client install
npm run build
npm start
```

---

## How to Use

1. **Tab 4 — Master Layouts:** Upload a `.docx` containing `{tags}` (e.g. `{name}`, `{roll}`, `{subject_code}`, `{faculty}`). PrintFlow auto-detects every tag.
2. **Tab 1 — Saved Presets & Quick Print:** Create a preset from a layout, set fixed values (subject, faculty, code) and leave student fields open with auto-formatting (`Title Case`, `UPPERCASE`).
   - Click **Quick Print** for walk-ins (`Preview`, `Print Now`, or `Add to Batch`).
   - Click **Excel** to bulk-import `.xlsx`/`.csv` rows directly into the batch queue.
   - Toggle **Online** to show the preset on the Student QR page.
3. **Tab 2 — Incoming QR Queue:** Real-time student submissions arrive with a chime and duplicate-roll detection. Use 1-click **Paid**, **Pay Later**, **Print Now**, or **Reject**.
4. **Tab 3 — Print Queue:** Grouped by category. Use **Test Print 1st** to verify alignment, then **Batch Print All**. **Print Now** jobs always interrupt cleanly after the current page.
5. **Tab 5 — History & Ledger:** Filter by status/payment, track daily Cash vs. Udhaar, clear udhaar with **Mark Paid**, **Reprint**, export filtered results to **Excel**, or delete selected rows.

---

## Security

- **Strict Admin Isolation:** `/admin` and `/api/admin/*` only accept connections from loopback (`127.0.0.1` / `::1`) with no Cloudflare / proxy headers (`CF-Connecting-IP`, `CF-Ray`, `X-Forwarded-For`). Tunnel visitors can never access the Owner Dashboard.
- **No Shell Injection:** Both LibreOffice (`soffice`) and `SumatraPDF.exe` are invoked exclusively via `child_process.execFile` with argument arrays.
- **Safe Filenames:** Uploaded `.docx` templates are stored as `data/layouts/layout_<uuid>.docx`.
- **Rate Limiting:** `POST /api/public/submit` is limited to 3 requests/minute/IP with optional Wall PIN verification.
