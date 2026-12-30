# Run from Windows PowerShell with installed Flutter, Android SDK, Node.js and project dependencies.
param([string]$ApiBaseUrl='https://labpro-3713.onrender.com')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
if (([uri]$ApiBaseUrl).Scheme -ne 'https') { throw 'Provide an HTTPS API origin.' }
function Invoke-LabProBuild {
    param([string]$Directory, [string]$Tool, [string[]]$Arguments)
    Push-Location (Join-Path $root $Directory)
    try {
        & $Tool @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Build failed in $Directory" }
    } finally { Pop-Location }
}
Invoke-LabProBuild 'web/frontend' 'npm.cmd' @('run','build')
Invoke-LabProBuild 'mobile-app' 'flutter.bat' @('build','apk','--release',"--dart-define=API_BASE_URL=$ApiBaseUrl")
Invoke-LabProBuild 'offline-pc-app/labpro-agent' 'npm.cmd' @('run','build:exe','--','--publish','never')
Invoke-LabProBuild 'offline-pc-app/whatsapp-agent' 'npm.cmd' @('run','build:exe','--','--publish','never')
& (Join-Path $PSScriptRoot 'sync-r2-bucket.ps1')
