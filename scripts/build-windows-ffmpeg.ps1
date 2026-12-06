# Explicit SDK/ABI-isolated Windows builds. Does not change the global Cargo config.
[CmdletBinding()]
param(
    [string]$SdkRoot='',
    [ValidateSet('encode','agent','controller')][string]$Package = 'encode',
    [switch]$Release,
    [string]$TargetDir = ''
)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent))
if (-not $SdkRoot) { $SdkRoot = (& (Join-Path $PSScriptRoot 'fetch-ffmpeg-sdk.ps1')).sdk }
$sdk = (Resolve-Path -LiteralPath $SdkRoot).Path
$bin = Join-Path $sdk 'bin'
$header = Join-Path $sdk 'include/libavcodec/version_major.h'
$license = Join-Path $sdk 'LICENSE.txt'
foreach ($required in @($header,$license,(Join-Path $bin 'ffmpeg.exe'),(Join-Path $sdk 'lib/avcodec.lib'))) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing SDK file: $required" }
}
$headerText = Get-Content -LiteralPath $header -Raw
$majorMatch = [regex]::Match($headerText,'#define\s+LIBAVCODEC_VERSION_MAJOR\s+(\d+)')
if (-not $majorMatch.Success) { throw 'Cannot read libavcodec ABI major' }
$major = [int]$majorMatch.Groups[1].Value
$codecDll = Join-Path $bin "avcodec-$major.dll"
if (-not (Test-Path -LiteralPath $codecDll -PathType Leaf)) { throw 'Headers and DLL ABI do not match' }
$versionLines = & (Join-Path $bin 'ffmpeg.exe') -version 2>&1
if ($LASTEXITCODE -ne 0) { throw 'SDK ffmpeg.exe failed to start' }
$version = ($versionLines | ForEach-Object { $_.ToString() }) -join "`n"
if ($version -match '--enable-gpl|--enable-nonfree' -or $version -notmatch '--enable-shared') {
    throw 'Use an LGPL shared FFmpeg SDK; GPL/nonfree builds are not accepted'
}
$runtime = @(Get-ChildItem -LiteralPath $bin -File -Filter '*.dll' | Sort-Object Name | ForEach-Object {
    [ordered]@{ name=$_.Name; sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
})
$compileInputs=@(
    @(Get-ChildItem -LiteralPath (Join-Path $sdk 'include') -File -Recurse)
    @(Get-ChildItem -LiteralPath (Join-Path $sdk 'lib') -File -Filter '*.lib')
) | Sort-Object FullName | ForEach-Object {
    [ordered]@{name=$_.FullName.Substring($sdk.Length);sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}
}
if ($runtime.Count -eq 0) { throw 'SDK runtime DLLs missing' }
$fingerprint=([ordered]@{runtime=$runtime;compileInputs=@($compileInputs)} | ConvertTo-Json -Compress -Depth 6)
$hasher=[Security.Cryptography.SHA256]::Create()
try { $sdkHash=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($fingerprint)))).Replace('-','').ToLowerInvariant() }
finally { $hasher.Dispose() }
if (-not $TargetDir) { $TargetDir = Join-Path $repoRoot "target/ffmpeg-$major-$($sdkHash.Substring(0,12))" }
elseif (-not [IO.Path]::IsPathRooted($TargetDir)) { $TargetDir = Join-Path $repoRoot $TargetDir }
$target = [IO.Path]::GetFullPath($TargetDir)
$allowedRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot 'target')) + [IO.Path]::DirectorySeparatorChar
if (-not $target.StartsWith($allowedRoot,[StringComparison]::OrdinalIgnoreCase)) { throw 'TargetDir must be inside this repository target directory' }
$marker = Join-Path $target 'rd-ffmpeg-sdk.json'
if (Test-Path -LiteralPath $marker) {
    $previous = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    if ($previous.sdkFingerprint -ne $sdkHash) {
        throw 'This target directory belongs to a different SDK; select a fresh TargetDir'
    }
} elseif ((Test-Path -LiteralPath $target) -and @(Get-ChildItem -LiteralPath $target -Force).Count -gt 0) {
    throw 'Existing target has no SDK provenance; select a fresh TargetDir'
}
New-Item -ItemType Directory -Path $target -Force | Out-Null
$record = [ordered]@{ sdk=$sdk; avcodecMajor=$major; sdkFingerprint=$sdkHash; runtime=$runtime; compileInputs=@($compileInputs); version=$version }
$record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $marker -Encoding utf8
$oldSdk = [Environment]::GetEnvironmentVariable('FFMPEG_DIR','Process')
Push-Location $repoRoot
try {
    $env:FFMPEG_DIR = $sdk
    $cargoArgs = @('build','-p',$(if ($Package -eq 'encode') { 'rd-encode' } else { "rd-$Package" }),'--target-dir',$target)
    if ($Package -eq 'encode') { $cargoArgs += '--examples' }
    if ($Release) { $cargoArgs += '--release' }
    & cargo @cargoArgs
    if ($LASTEXITCODE -ne 0) { throw 'Cargo build failed' }
    $profile = if ($Release) { 'release' } else { 'debug' }
    $output = Join-Path $target $profile
    if ($Package -eq 'encode') { $output = Join-Path $output 'examples' }
    Get-ChildItem -LiteralPath $bin -File -Filter '*.dll' | Copy-Item -Destination $output
    Copy-Item -LiteralPath $license -Destination (Join-Path $output 'FFMPEG-LICENSE.txt')
    $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $output 'FFMPEG-BUILD.json') -Encoding utf8
    [ordered]@{ package=$Package; profile=$profile; avcodecMajor=$major; target=$target; output=$output } | ConvertTo-Json
} finally {
    Pop-Location
    if ($null -eq $oldSdk) { Remove-Item Env:FFMPEG_DIR -ErrorAction SilentlyContinue } else { $env:FFMPEG_DIR = $oldSdk }
}
