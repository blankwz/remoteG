[CmdletBinding()]
param(
    [ValidateSet('compatibility')][string]$Profile='compatibility',
    [string]$ArchivePath=''
)
$ErrorActionPreference='Stop'
$repoRoot=[IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent))
$entry=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'ffmpeg-sdk-profiles.json') -Raw | ConvertFrom-Json).$Profile
$cache=Join-Path $repoRoot 'target/ffmpeg-sdk'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$download=$false
if (-not $ArchivePath) {
    $ArchivePath=Join-Path $cache "$Profile-$($entry.sha256.Substring(0,12)).zip"
    if (-not (Test-Path -LiteralPath $ArchivePath)) { $download=$true }
    elseif ((Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash -ne $entry.sha256) {
        # Preserve a corrupt local copy rather than overwrite another artifact.
        $ArchivePath=Join-Path $cache "$Profile-$([guid]::NewGuid().ToString('N')).zip"
        $download=$true
    }
}
if ($download) { Invoke-WebRequest -Uri $entry.url -OutFile $ArchivePath }
if ((Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash -ne $entry.sha256) {
    throw 'SDK archive SHA256 mismatch; archive was not extracted'
}
$extract=Join-Path $cache "$Profile-$($entry.sha256.Substring(0,12))"
$marker=Join-Path $extract 'rd-sdk-source.json'
$reuse=$false
if (Test-Path -LiteralPath $marker) {
    $record=Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    $reuse=$record.sha256 -eq $entry.sha256
}
if (-not $reuse) {
    if (Test-Path -LiteralPath $extract) { $extract += '-'+[guid]::NewGuid().ToString('N') }
    Expand-Archive -LiteralPath $ArchivePath -DestinationPath $extract
    $marker=Join-Path $extract 'rd-sdk-source.json'
    $entry | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $marker -Encoding utf8
}
$sdk=Join-Path $extract $entry.directory
$header=Join-Path $sdk 'include/libavcodec/version_major.h'
if (-not (Test-Path -LiteralPath $header) -or
    (Get-Content -LiteralPath $header -Raw) -notmatch "#define\s+LIBAVCODEC_VERSION_MAJOR\s+$($entry.avcodecMajor)\b" -or
    -not (Test-Path -LiteralPath (Join-Path $sdk "bin/avcodec-$($entry.avcodecMajor).dll"))) {
    throw 'Extracted SDK layout or ABI major is invalid'
}
[pscustomobject]@{ sdk=$sdk; source=$marker; profile=$Profile; sha256=$entry.sha256 }
