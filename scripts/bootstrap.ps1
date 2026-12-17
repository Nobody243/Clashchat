<#
.SYNOPSIS
  Clones ClashChat, restores your private config, installs dependencies and runs the app in Chrome.

.DESCRIPTION
  Copy this one file (and ClashChat_LocalConfig.zip, if you have it) to any Windows machine
  that has Git and Flutter, then run:

      powershell -ExecutionPolicy Bypass -File bootstrap.ps1

  Safe to run again: an existing clone is updated instead of cloned.

.PARAMETER Dir
  Where to put the project. Default: ClashChat in your user folder.
.PARAMETER ConfigZip
  Zip with env, lib/firebase_options.dart and android/app/google-services.json.
  Default: ClashChat_LocalConfig.zip next to this script.
.PARAMETER Device
  Flutter device to run on. Default: chrome.
.PARAMETER NoRun
  Do everything except launching the app.
#>
param(
    [string]$Dir = (Join-Path $HOME "ClashChat"),
    [string]$ConfigZip = (Join-Path $PSScriptRoot "ClashChat_LocalConfig.zip"),
    [string]$Device = "chrome",
    [switch]$NoRun
)
$ErrorActionPreference = "Stop"
$Repo = "https://github.com/Nobody243/ClashChat.git"

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }

Step "Checking tools"
foreach ($tool in "git", "flutter") {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Fail "'$tool' was not found. Install it first (see docs/SETUP.md, section 1)."
    }
}

Step "Getting the code into $Dir"
if (Test-Path (Join-Path $Dir ".git")) {
    git -C $Dir pull --ff-only
    if ($LASTEXITCODE -ne 0) { Fail "Could not update the existing clone. Commit or stash your changes and retry." }
} elseif ((Test-Path $Dir) -and (Get-ChildItem $Dir -Force | Select-Object -First 1)) {
    Fail "$Dir exists and is not empty. Pick another folder with -Dir."
} else {
    git clone $Repo $Dir
    if ($LASTEXITCODE -ne 0) { Fail "git clone failed." }
}
Set-Location $Dir

Step "Restoring private config (env, firebase_options.dart, google-services.json)"
if (Test-Path $ConfigZip) {
    Expand-Archive -Path $ConfigZip -DestinationPath $Dir -Force
    Remove-Item (Join-Path $Dir "READ_ME.txt") -ErrorAction SilentlyContinue
    Write-Host "Restored from $ConfigZip"
} else {
    Write-Host "No config zip at $ConfigZip" -ForegroundColor Yellow
    if (-not (Test-Path "lib/firebase_options.dart") -and (Get-Command flutterfire -ErrorAction SilentlyContinue)) {
        Write-Host "Running flutterfire configure (sign in to Firebase if asked)..."
        flutterfire configure --project clashchat-54dc0 --platforms android,web --yes
    }
}

Step "Installing dependencies and checking setup"
powershell -ExecutionPolicy Bypass -File (Join-Path $Dir "scripts/setup.ps1")
if ($LASTEXITCODE -eq 2) {
    Fail "Setup is incomplete (see the list above). Put the missing files in place and run this script again."
} elseif ($LASTEXITCODE -ne 0) {
    Fail "Setup failed."
}

if ($NoRun) {
    Write-Host "`nDone. Start the app with:  cd `"$Dir`"; flutter run -d $Device" -ForegroundColor Green
    exit 0
}

Step "Running ClashChat on $Device (press q to quit, r to hot reload)"
flutter run -d $Device
