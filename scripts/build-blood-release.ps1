param(
    [string]$Version = "1.0.0",
    [string]$Tag = "",
    [string]$InstallerName = "",
    [string]$PortableName = "",
    [switch]$SkipNpmInstall,
    [switch]$SkipStamp
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($Tag)) {
    $Tag = "v$Version"
}
if ([string]::IsNullOrWhiteSpace($InstallerName)) {
    $InstallerName = "Blood-Soup-Setup-$Tag.exe"
}
if ([string]::IsNullOrWhiteSpace($PortableName)) {
    $PortableName = "Blood-Soup-Portable-$Tag-win-x64.zip"
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function Resolve-ToolDir {
    param(
        [string]$ExeName,
        [string]$EnvOverride,
        [string[]]$CandidateDirs,
        [string[]]$WildcardExes
    )
    if (-not [string]::IsNullOrWhiteSpace($EnvOverride)) {
        $candidate = if (Test-Path $EnvOverride -PathType Leaf) { $EnvOverride } else { Join-Path $EnvOverride $ExeName }
        if (Test-Path $candidate -PathType Leaf) {
            return Split-Path -Parent (Resolve-Path $candidate).Path
        }
    }
    $cmd = Get-Command $ExeName -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source -PathType Leaf)) {
        return Split-Path -Parent $cmd.Source
    }
    foreach ($dir in $CandidateDirs) {
        if (-not [string]::IsNullOrWhiteSpace($dir)) {
            $p = Join-Path $dir $ExeName
            if (Test-Path $p -PathType Leaf) {
                return (Resolve-Path $dir).Path
            }
        }
    }
    foreach ($pattern in $WildcardExes) {
        $match = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($match) {
            return $match.DirectoryName
        }
    }
    return $null
}

$BloodCandidates = @()
if ($env:LOCALAPPDATA) { $BloodCandidates += Join-Path $env:LOCALAPPDATA 'Programs\Blood\bin' }
$BloodCandidates += 'C:\Program Files\Blood\bin'
$BloodDir = Resolve-ToolDir -ExeName 'blood.exe' -EnvOverride $env:BLOOD_BIN -CandidateDirs $BloodCandidates -WildcardExes @(
    'C:\Users\*\AppData\Local\Programs\Blood\bin\blood.exe'
)
if (-not $BloodDir) {
    throw 'blood.exe not found. Install Blood v0.0.27 or set BLOOD_BIN.'
}
$env:PATH = "$BloodDir;$env:PATH"

$LlvmDir = Resolve-ToolDir -ExeName 'clang.exe' -EnvOverride $env:LLVM_BIN -CandidateDirs @(
    'C:\Program Files\LLVM\bin',
    'C:\Program Files (x86)\LLVM\bin'
) -WildcardExes @()
if (-not $LlvmDir) {
    throw 'clang.exe not found. Install LLVM/Clang or set LLVM_BIN.'
}
$env:PATH = "$LlvmDir;$env:PATH"

function Resolve-MakensisExe {
    param([string]$EnvOverride)
    if (-not [string]::IsNullOrWhiteSpace($EnvOverride) -and (Test-Path $EnvOverride -PathType Leaf)) {
        return (Resolve-Path $EnvOverride).Path
    }
    $cmd = Get-Command 'makensis.exe' -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source -PathType Leaf)) {
        return $cmd.Source
    }
    $roots = @()
    if ($env:LOCALAPPDATA) { $roots += Join-Path $env:LOCALAPPDATA 'tauri' }
    $roots += 'C:\Program Files (x86)\NSIS'
    $roots += 'C:\Program Files\NSIS'
    foreach ($root in $roots) {
        if ($root -and (Test-Path $root)) {
            $hit = Get-ChildItem -Path $root -Filter 'makensis.exe' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($hit) { return $hit.FullName }
        }
    }
    foreach ($pattern in @('C:\Users\*\AppData\Local\tauri', 'C:\Users\*\AppData\Local\Programs\NSIS')) {
        $dirs = Get-Item -Path $pattern -ErrorAction SilentlyContinue
        foreach ($d in $dirs) {
            $hit = Get-ChildItem -Path $d.FullName -Filter 'makensis.exe' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($hit) { return $hit.FullName }
        }
    }
    $nsisCache = Join-Path $env:TEMP 'remix-soup-nsis'
    $existing = if (Test-Path $nsisCache) {
        Get-ChildItem -Path $nsisCache -Filter 'makensis.exe' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1
    } else { $null }
    if ($existing) { return $existing.FullName }

    Write-Host '[blood-release] makensis.exe not found locally; downloading portable NSIS 3.x...'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $zipPath = Join-Path $env:TEMP 'remix-soup-nsis.zip'
    if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
    if (Test-Path $nsisCache) { Remove-Item -Recurse -Force $nsisCache }
    New-Item -ItemType Directory -Force -Path $nsisCache | Out-Null
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/tauri-apps/binary-releases/releases/download/nsis-3/nsis-3.zip' -OutFile $zipPath
    Expand-Archive -Path $zipPath -DestinationPath $nsisCache -Force
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue
    $downloaded = Get-ChildItem -Path $nsisCache -Filter 'makensis.exe' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($downloaded) { return $downloaded.FullName }
    return $null
}

$MakensisExe = Resolve-MakensisExe -EnvOverride $env:NSIS_MAKENSIS
if (-not $MakensisExe) {
    throw 'makensis.exe not found and portable NSIS download failed. Install NSIS 3.x or set NSIS_MAKENSIS.'
}
$NsisDir = Split-Path -Parent $MakensisExe

Write-Host "[blood-release] Blood: $BloodDir"
Write-Host "[blood-release] LLVM:  $LlvmDir"
Write-Host "[blood-release] NSIS:  $MakensisExe"

Push-Location $RepoRoot
try {
    if (-not $SkipNpmInstall) {
        Write-Host '[blood-release] Installing npm dependencies...'
        npm.cmd install --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
    }

    if (-not $SkipStamp) {
        Write-Host "[blood-release] Stamping version $Version..."
        $env:VER = $Version
        node .github/scripts/stamp-version.mjs
        if ($LASTEXITCODE -ne 0) { throw "stamp-version.mjs failed with exit code $LASTEXITCODE" }
    }

    Write-Host '[blood-release] Building React 19 frontend (dist/)...'
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
    $distIndex = Join-Path $RepoRoot 'dist\index.html'
    if (-not (Test-Path $distIndex)) {
        throw "Frontend build missing $distIndex"
    }

    $serverExe = Join-Path $RepoRoot 'blood-soup.exe'
    $stageDir = Join-Path $RepoRoot 'release-stage'
    $outDir = Join-Path $RepoRoot 'release-dist'
    $iconPath = Join-Path $RepoRoot 'src-tauri\icons\icon.ico'
    $headerBmp = Join-Path $RepoRoot 'installer\nsis-header.bmp'
    $welcomeBmp = Join-Path $RepoRoot 'installer\nsis-welcome.bmp'
    $nsiPath = Join-Path $RepoRoot 'installer\blood-soup.nsi'

    if (Test-Path $serverExe) { Remove-Item -Force $serverExe }
    if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
    if (Test-Path $outDir) { Remove-Item -Recurse -Force $outDir }

    Write-Host '[blood-release] Compiling Blood server (blood-soup.exe)...'
    & (Join-Path $BloodDir 'blood.exe') build remix_server.main -o $serverExe
    if ($LASTEXITCODE -ne 0) { throw "blood build failed with exit code $LASTEXITCODE" }
    if (-not (Test-Path $serverExe)) {
        throw "Expected compiled executable missing at $serverExe"
    }

    Write-Host '[blood-release] Smoke-testing blood-soup.exe --help...'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $helpOut = (& $serverExe --help 2>&1 | Out-String)
        $helpCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if ($helpCode -ne 0) { throw "blood-soup.exe --help failed with exit code $helpCode" }
    if (-not $SkipStamp) {
        if ($helpOut -notmatch [regex]::Escape("v$Version-blood")) {
            throw "Unexpected --help version output:`n$helpOut"
        }
    } elseif ($helpOut -notmatch 'Blood Soup') {
        throw "Unexpected --help output:`n$helpOut"
    }

    Write-Host '[blood-release] Staging release files...'
    New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
    Copy-Item $serverExe (Join-Path $stageDir 'blood-soup.exe') -Force
    Copy-Item (Join-Path $RepoRoot 'dist') (Join-Path $stageDir 'dist') -Recurse -Force
    if (-not (Test-Path $iconPath)) {
        throw "Installer icon not found at $iconPath"
    }
    Copy-Item $iconPath (Join-Path $stageDir 'icon.ico') -Force

    $readmeLines = @(
        "Blood Soup - $Tag",
        "===================",
        "",
        "Usage:",
        "  Double-click blood-soup.exe to launch Blood Soup in a dedicated",
        "  Microsoft Edge app window backed by the local Blood HTTP/SSE server.",
        "",
        "Command-line options:",
        "  --port <n>      TCP port to bind on 127.0.0.1 (default: 0 = ephemeral)",
        "  --dist <dir>    Override path to built frontend dist/ directory",
        "  --no-launch     Start the server without opening Microsoft Edge",
        "  -h, --help      Show usage and version",
        "",
        "Requirements:",
        "  - Windows 10/11 (x64)",
        "  - Microsoft Edge (for the desktop app window)",
        "  - Optional: FFmpeg / FFprobe for fast-seek proxy cache and .vdjstems",
        "",
        "User data & caches are stored in %APPDATA%\vdj-video-nle\ / %LOCALAPPDATA%\Blood Soup\."
    )
    Set-Content -Path (Join-Path $stageDir 'README.txt') -Value ($readmeLines -join "`r`n") -Encoding UTF8

    $portablePath = Join-Path $outDir $PortableName
    Write-Host "[blood-release] Creating portable archive $portablePath..."
    Compress-Archive -Path (Join-Path $stageDir '*') -DestinationPath $portablePath -CompressionLevel Optimal -Force

    if (-not (Test-Path $headerBmp)) { throw "NSIS header bitmap not found at $headerBmp" }
    if (-not (Test-Path $welcomeBmp)) { throw "NSIS welcome bitmap not found at $welcomeBmp" }
    $installerPath = Join-Path $outDir $InstallerName
    Write-Host "[blood-release] Building NSIS installer $installerPath..."
    $nsiArgs = @(
        '/V2',
        "/DPRODUCT_VERSION=$Version",
        "/DPRODUCT_VERSION_4=$Version.0",
        "/DSTAGING_DIR=$stageDir",
        "/DOUT_FILE=$installerPath",
        "/DICON_FILE=$iconPath",
        "/DHEADER_BMP=$headerBmp",
        "/DWELCOME_BMP=$welcomeBmp",
        $nsiPath
    )
    & $MakensisExe @nsiArgs
    if ($LASTEXITCODE -ne 0) { throw "makensis failed with exit code $LASTEXITCODE" }

    # Non-destructive verification of both release artifacts
    $portableInfo = Get-Item $portablePath
    if ($portableInfo.Length -le 100KB) {
        throw "Portable archive looks too small: $($portableInfo.Length) bytes"
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($portablePath)
    try {
        $entryNames = @($zip.Entries | ForEach-Object { $_.FullName -replace '\\', '/' })
        if ($entryNames -notcontains 'blood-soup.exe') {
            throw "Portable archive missing blood-soup.exe"
        }
        if ($entryNames -notcontains 'dist/index.html') {
            throw "Portable archive missing dist/index.html"
        }
    } finally {
        $zip.Dispose()
    }

    $installerInfo = Get-Item $installerPath
    if ($installerInfo.Length -le 100KB) {
        throw "Installer looks too small: $($installerInfo.Length) bytes"
    }
    $actualVersion = (Get-Item $installerPath).VersionInfo.ProductVersion
    if (-not $actualVersion -or -not $actualVersion.StartsWith($Version)) {
        throw "Installer ProductVersion '$actualVersion' does not start with '$Version'"
    }

    Write-Host "[blood-release] Verified portable:  $portablePath ($($portableInfo.Length) bytes)"
    Write-Host "[blood-release] Verified installer: $installerPath ($($installerInfo.Length) bytes, ProductVersion=$actualVersion)"
} finally {
    Pop-Location
}
