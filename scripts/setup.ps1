# Checks a fresh clone and installs dependencies.
# Usage (from the repository root):  powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

function Need($name) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        Write-Host "Missing tool: $name. See docs/SETUP.md, section 1." -ForegroundColor Red
        exit 1
    }
}
Need "flutter"
Need "git"

if (-not (Test-Path "env")) {
    Copy-Item "env.example" "env"
    Write-Host "Created 'env' from env.example. Put your APP_SHARED_SECRET in it." -ForegroundColor Yellow
}

$missing = @()
if (-not (Test-Path "lib/firebase_options.dart")) { $missing += "lib/firebase_options.dart   (flutterfire configure --project clashchat-54dc0)" }
$noAndroid = -not (Test-Path "android/app/google-services.json")
if (Select-String -Path "env" -Pattern "your_app_shared_secret_here" -Quiet) { $missing += "env: APP_SHARED_SECRET is still the placeholder" }

flutter pub get
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($missing.Count -gt 0) {
    Write-Host "`nStill needed (see docs/SETUP.md, section 2):" -ForegroundColor Yellow
    $missing | ForEach-Object { Write-Host "  - $_" }
    exit 2
}
if ($noAndroid) { Write-Host "`nNote: android/app/google-services.json is missing. Web works without it; Android builds need it." -ForegroundColor Yellow }
Write-Host "`nReady. Run:  flutter run -d chrome" -ForegroundColor Green
