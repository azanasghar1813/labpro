# Clears old installers/APKs in R2_Bucket/ and copies the latest builds + manifest.json.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'R2_Bucket'
New-Item -ItemType Directory -Path $dest -Force | Out-Null
Get-ChildItem $dest -File | Where-Object { $_.Extension -in '.exe', '.apk' } | Remove-Item -Force

Get-ChildItem (Join-Path $root 'offline-pc-app\labpro-agent\dist') -Filter '*.exe' -ErrorAction SilentlyContinue | ForEach-Object { Copy-Item $_.FullName $dest -Force }
Get-ChildItem (Join-Path $root 'offline-pc-app\whatsapp-agent\dist') -Filter '*.exe' -ErrorAction SilentlyContinue | ForEach-Object { Copy-Item $_.FullName $dest -Force }
$apk = Join-Path $root 'mobile-app\build\app\outputs\flutter-apk\app-release.apk'
if (Test-Path $apk) { Copy-Item $apk $dest -Force }
Copy-Item (Join-Path $root 'offline-pc-app\manifest.json') (Join-Path $dest 'manifest.json') -Force

Write-Host "R2_Bucket updated:"
Get-ChildItem $dest | Select-Object Name, Length
