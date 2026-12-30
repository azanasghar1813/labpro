# Local release staging only. Cloudflare publishing requires a signed-in account.
$ErrorActionPreference = 'Stop'
node (Join-Path $PSScriptRoot 'stage-release.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Release verification or staging failed.' }
