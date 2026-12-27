param(
    [int]$Port = 0,
    [switch]$NoLaunch,
    [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$BloodBin = Join-Path $env:LOCALAPPDATA 'Programs\Blood\bin'
$LlvmBin = 'C:\Program Files\LLVM\bin'

if (Test-Path $BloodBin) {
    $env:PATH = "$BloodBin;$env:PATH"
}
if (Test-Path $LlvmBin) {
    $env:PATH = "$LlvmBin;$env:PATH"
}

$DistDir = Join-Path $RepoRoot 'dist'
$ServerExe = Join-Path $RepoRoot 'remix-soup-blood.exe'

Push-Location $RepoRoot
try {
    if ($Rebuild -or -not (Test-Path (Join-Path $DistDir 'index.html'))) {
        Write-Host '[remix-soup-blood] Building React 19 frontend...'
        if (-not (Test-Path (Join-Path $RepoRoot 'node_modules'))) {
            npm install
            if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
    }

    if ($Rebuild -or -not (Test-Path $ServerExe)) {
        Write-Host '[remix-soup-blood] Compiling Blood server (remix-soup-blood.exe)...'
        blood build remix_server.main -o $ServerExe
        if ($LASTEXITCODE -ne 0) { throw 'blood build failed' }
    }

    $argsList = @('--dist', $DistDir)
    if ($Port -gt 0) {
        $argsList += @('--port', "$Port")
    }
    if ($NoLaunch) {
        $argsList += '--no-launch'
    }

    Write-Host "[remix-soup-blood] Launching $ServerExe $($argsList -join ' ')"
    & $ServerExe @argsList
} finally {
    Pop-Location
}
