$ErrorActionPreference = "Stop"

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "    Ghost Writer - Windows Installer      " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

if (-not [Environment]::Is64BitOperatingSystem) {
    Write-Host "  Error: Ghost Writer requires 64-bit Windows (x64)." -ForegroundColor Red
    exit 1
}

$RepoOwner = "lazylabsai"
$RepoName = "Ghost_Writer"
$InstallerName = "Ghost.Writer.Setup.exe"
$ReleasesPageUrl = "https://github.com/$RepoOwner/$RepoName/releases"
$InstallerUrl = "https://github.com/$RepoOwner/$RepoName/releases/latest/download/$InstallerName"
$ChecksumsUrl = "https://github.com/$RepoOwner/$RepoName/releases/latest/download/checksums.txt"

$TempDir = Join-Path $env:TEMP "GhostWriterSetup"
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
$InstallerPath = Join-Path $TempDir $InstallerName
$ChecksumsPath = Join-Path $TempDir "checksums.txt"

Write-Host "[1/3] Downloading latest Ghost Writer installer..." -ForegroundColor White
Write-Host "      Source: $InstallerUrl" -ForegroundColor DarkGray

try {
    Invoke-WebRequest -Uri $InstallerUrl -OutFile $InstallerPath -UseBasicParsing
} catch {
    Write-Host ""
    Write-Host "  Could not download Ghost.Writer.Setup.exe automatically." -ForegroundColor Red
    Write-Host "  Error: $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host "  Download manually from: $ReleasesPageUrl" -ForegroundColor Cyan
    Write-Host ""
    exit 1
}

if (-not (Test-Path $InstallerPath) -or ((Get-Item $InstallerPath).Length -lt 1048576)) {
    Write-Host "  Error: Downloaded installer is missing or incomplete." -ForegroundColor Red
    Write-Host "  Download manually from: $ReleasesPageUrl" -ForegroundColor Cyan
    exit 1
}

$SizeMB = [Math]::Round(((Get-Item $InstallerPath).Length / 1MB), 1)
Write-Host "  Downloaded $InstallerName ($SizeMB MB)" -ForegroundColor Green

Write-Host ""
Write-Host "[2/3] Verifying SHA-256 checksum..." -ForegroundColor White

try {
    Invoke-WebRequest -Uri $ChecksumsUrl -OutFile $ChecksumsPath -UseBasicParsing
    $ExpectedHash = $null
    foreach ($Line in (Get-Content -Path $ChecksumsPath)) {
        if ($Line -match '^([a-fA-F0-9]{64})\s+\*?Ghost\.Writer\.Setup\.exe$') {
            $ExpectedHash = $Matches[1].ToLowerInvariant()
            break
        }
    }

    if ($ExpectedHash) {
        $ActualHash = (Get-FileHash -Path $InstallerPath -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($ActualHash -ne $ExpectedHash) {
            Remove-Item -Path $InstallerPath -Force -ErrorAction SilentlyContinue
            Write-Host "  Checksum mismatch! Aborting installation for your safety." -ForegroundColor Red
            Write-Host "  Expected: $ExpectedHash" -ForegroundColor Yellow
            Write-Host "  Actual:   $ActualHash" -ForegroundColor Yellow
            exit 1
        }
        Write-Host "  SHA-256 checksum verified" -ForegroundColor Green
    } else {
        Write-Host "  Checksum entry not found in checksums.txt; continuing." -ForegroundColor Yellow
    }
} catch {
    Write-Host "  Could not fetch checksums.txt; skipping optional checksum check." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "[3/3] Launching Ghost Writer Setup..." -ForegroundColor White
Write-Host "      If Windows SmartScreen appears, click 'More info' -> 'Run anyway'." -ForegroundColor DarkGray
Write-Host ""

Start-Process -FilePath $InstallerPath
Write-Host "  Installer launched cleanly. Follow the setup prompts to finish installing Ghost Writer." -ForegroundColor Green
Write-Host ""
