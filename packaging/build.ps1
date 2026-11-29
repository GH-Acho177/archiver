$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv312\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
    throw "Python 3.12 environment not found: $python"
}

$staging = Join-Path $root 'dist\_Archiver-staging'
$output = Join-Path $root 'dist\Archiver-playlist\Archiver'

if (Test-Path -LiteralPath $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force
}

& $python -m PyInstaller (Join-Path $PSScriptRoot 'Archiver.spec') `
    --noconfirm `
    --distpath $staging `
    --workpath (Join-Path $root 'build\Archiver-playlist')
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller failed with exit code $LASTEXITCODE"
}

New-Item -ItemType Directory -Path $output -Force | Out-Null
Get-ChildItem -LiteralPath (Join-Path $staging 'Archiver') -Force |
    Copy-Item -Destination $output -Recurse -Force
Remove-Item -LiteralPath $staging -Recurse -Force

Write-Host "Built: $(Join-Path $root 'dist\Archiver-playlist\Archiver\Archiver.exe')"
