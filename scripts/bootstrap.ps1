<#
.SYNOPSIS
  One-shot setup for a fresh Windows laptop: installs missing tools, clones ClashChat,
  restores private config, installs dependencies and starts the dev server in Chrome.

.DESCRIPTION
  Run it from PowerShell:

      powershell -ExecutionPolicy Bypass -File bootstrap.ps1

  It installs Git (winget), Flutter 3.47.2 (git clone to C:\src\flutter) and Chrome (winget) if they are
  missing. Safe to run again: an existing clone is updated, installed tools are skipped.

.PARAMETER Dir
  Where to put the project. Default: D:\Work\Projects\ClashChat (created if needed), or ClashChat in your user folder when there is no D: drive.
.PARAMETER ConfigZip
  Zip with env, lib/firebase_options.dart and android/app/google-services.json.
  Default: ClashChat_LocalConfig.zip next to this script.
.PARAMETER Device
  Flutter device to run on. Default: chrome.
.PARAMETER NoRun
  Do everything except launching the app.
#>
param(
    [string]$Dir = $(if (Test-Path "D:\") { "D:\Work\Projects\ClashChat" } else { Join-Path $HOME "ClashChat" }),
    [string]$ConfigZip = (Join-Path $PSScriptRoot "ClashChat_LocalConfig.zip"),
    [string]$Device = "chrome",
    [switch]$NoRun
)
$ErrorActionPreference = "Stop"
$Repo = "https://github.com/Nobody243/ClashChat.git"
$FlutterVersion = "3.47.2"
$FlutterDir = "C:\src\flutter"
# A private copy of this script can carry the config zip here as base64. Leave empty in git.
$EmbeddedConfigB64 = ''

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }
function Has($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }
function RefreshPath {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function WingetInstall($id) {
    if (-not (Has "winget")) { return $false }
    winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements
    RefreshPath
    return $true
}

Step "Checking tools"
if (-not (Has "git")) {
    Write-Host "Git is missing. Installing with winget..."
    [void](WingetInstall "Git.Git")
    if (-not (Has "git")) {
        $guess = "C:\Program Files\Git\cmd"
        if (Test-Path $guess) { $env:Path += ";$guess" }
    }
    if (-not (Has "git")) { Fail "Could not install Git. Install it from https://git-scm.com, open a new terminal and run this again." }
}
Write-Host "git: $(git --version)"

if (-not (Has "flutter")) {
    if (Test-Path (Join-Path $FlutterDir "bin\flutter.bat")) {
        $env:Path += ";$FlutterDir\bin"
    } else {
        Write-Host "Flutter is missing. Installing $FlutterVersion to $FlutterDir (a few minutes)..."
        New-Item -ItemType Directory -Force (Split-Path $FlutterDir) | Out-Null
        git clone --depth 1 --branch $FlutterVersion https://github.com/flutter/flutter.git $FlutterDir
        if ($LASTEXITCODE -ne 0) { Fail "Could not download Flutter $FlutterVersion." }
        $env:Path += ";$FlutterDir\bin"
    }
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if ($userPath -notlike "*$FlutterDir\bin*") {
        [Environment]::SetEnvironmentVariable("Path", "$userPath;$FlutterDir\bin", "User")
        Write-Host "Added $FlutterDir\bin to your PATH (new terminals will see it)."
    }
}
if (-not (Has "flutter")) { Fail "Flutter is not available. Open a new terminal and run this again." }
$flutterVer = (flutter --version 2>&1 | Select-String "Flutter (\d+\.\d+\.\d+)").Matches[0].Groups[1].Value
Write-Host "flutter: $flutterVer"
if ($flutterVer -ne $FlutterVersion) {
    Write-Host "Note: the project is tested with Flutter $FlutterVersion; you have $flutterVer." -ForegroundColor Yellow
}

if ($Device -eq "chrome") {
    $chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
                "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
                "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ }
    if (-not $chrome) {
        Write-Host "Chrome is missing. Installing with winget..."
        [void](WingetInstall "Google.Chrome")
        $chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ }
        if (-not $chrome) {
            Write-Host "Chrome not available; using Edge instead." -ForegroundColor Yellow
            $Device = "edge"
        }
    }
}

Step "Getting the code into $Dir"
New-Item -ItemType Directory -Force (Split-Path $Dir) | Out-Null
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
$tempZip = $null
if ($EmbeddedConfigB64) {
    $tempZip = Join-Path $env:TEMP "ClashChat_LocalConfig.zip"
    [IO.File]::WriteAllBytes($tempZip, [Convert]::FromBase64String($EmbeddedConfigB64))
    $ConfigZip = $tempZip
}
if (Test-Path $ConfigZip) {
    Expand-Archive -Path $ConfigZip -DestinationPath $Dir -Force
    Remove-Item (Join-Path $Dir "READ_ME.txt") -ErrorAction SilentlyContinue
    if ($tempZip) { Remove-Item $tempZip -ErrorAction SilentlyContinue }
    Write-Host "Private config restored."
} else {
    Write-Host "No config zip found at $ConfigZip" -ForegroundColor Yellow
}

Step "Installing dependencies and checking setup"
powershell -ExecutionPolicy Bypass -File (Join-Path $Dir "scripts/setup.ps1")
if ($LASTEXITCODE -eq 2) {
    Fail "Setup is incomplete (see the list above). Put ClashChat_LocalConfig.zip next to this script and run it again."
} elseif ($LASTEXITCODE -ne 0) {
    Fail "Setup failed."
}

if ($NoRun) {
    Write-Host "`nDone. Start the app with:  cd `"$Dir`"; flutter run -d $Device" -ForegroundColor Green
    exit 0
}

Step "Starting the dev server on $Device (q quits, r hot-reloads)"
flutter run -d $Device
