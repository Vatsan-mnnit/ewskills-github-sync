$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$distDir = Join-Path $root 'dist'
New-Item -ItemType Directory -Path $distDir -Force | Out-Null

$manifest = Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version
$zipPath = Join-Path $distDir "ewskills-github-sync-v$version.zip"

if (Test-Path $zipPath) {
  Remove-Item $zipPath -Force
}

$includePaths = @(
  'manifest.json',
  'README.md',
  'LICENSE',
  'PRIVACY.md',
  'assets',
  'background',
  'content',
  'options',
  'popup',
  'shared'
) | ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path $_ }

Compress-Archive -Path $includePaths -DestinationPath $zipPath -Force
Write-Host "Created extension package: $zipPath"
