# PrintFlow Windows Setup & Environment Check
$ErrorActionPreference = "Continue"

Write-Host "=== PrintFlow Windows Environment Check ===" -ForegroundColor Cyan

# 1. Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeVer = & node -v
    Write-Host "[OK] Node.js found: $nodeVer" -ForegroundColor Green
} else {
    Write-Host "[MISSING] Node.js v20+ LTS not found. Install from https://nodejs.org" -ForegroundColor Red
}

# 2. LibreOffice
$loPaths = @(
    "C:\Program Files\LibreOffice\program\soffice.exe",
    "C:\Program Files (x86)\LibreOffice\program\soffice.exe"
)
$loFound = $loPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $loFound) {
    $loCmd = Get-Command soffice -ErrorAction SilentlyContinue
    if ($loCmd) { $loFound = $loCmd.Source }
}
if ($loFound) {
    Write-Host "[OK] LibreOffice found: $loFound" -ForegroundColor Green
} else {
    Write-Host "[MISSING] LibreOffice not found. Install from https://www.libreoffice.org/download/" -ForegroundColor Yellow
}

# 3. SumatraPDF.exe
$sumatraPath = Join-Path $PSScriptRoot "..\bin\SumatraPDF.exe"
if (Test-Path $sumatraPath) {
    Write-Host "[OK] SumatraPDF.exe found in /bin" -ForegroundColor Green
} else {
    Write-Host "[MISSING] Place portable SumatraPDF.exe inside: bin\SumatraPDF.exe" -ForegroundColor Yellow
}

# 4. cloudflared (Optional)
$cfLocal = Join-Path $PSScriptRoot "..\bin\cloudflared.exe"
$cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
if ((Test-Path $cfLocal) -or $cfCmd) {
    Write-Host "[OK] cloudflared found" -ForegroundColor Green
} else {
    Write-Host "[OPTIONAL] cloudflared.exe not found (only needed for Online QR Mode)" -ForegroundColor Gray
}

# 5. Installed Printers
Write-Host "`n--- Detected Windows Printers ---" -ForegroundColor Cyan
try {
    $printers = Get-Printer | Select-Object Name, PrinterStatus, Default
    if ($printers) {
        $printers | Format-Table -AutoSize
    } else {
        Write-Host "No printers detected." -ForegroundColor Yellow
    }
} catch {
    Write-Host "Could not query printers: $($_.Exception.Message)" -ForegroundColor Yellow
}

Write-Host "`nSetup check complete. Double-click start-printflow.bat to launch PrintFlow." -ForegroundColor Cyan
