param(
    [ValidateSet('aarch64-linux-android', 'aarch64-apple-darwin', 'aarch64-apple-ios')]
    [string[]]$Targets = @('aarch64-linux-android', 'aarch64-apple-darwin', 'aarch64-apple-ios'),
    [string]$NdkHome = $env:NDK_HOME
)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$logs = Join-Path $projectRoot 'target/local-qa'
New-Item -ItemType Directory -Path $logs -Force | Out-Null
$installed = & rustup target list --installed
if ($LASTEXITCODE -ne 0) { throw 'Unable to read installed Rust targets.' }
$results = @()
Push-Location $projectRoot
try {
    foreach ($target in $Targets) {
        if ($target -notin $installed) { throw "Install the Rust standard library first: rustup target add $target" }
        if ($target -eq 'aarch64-linux-android') {
            if (!$NdkHome) { throw 'Set -NdkHome / NDK_HOME for Android native dependencies.' }
            $toolchain = Join-Path $NdkHome 'toolchains/llvm/prebuilt/windows-x86_64/bin'
            $compiler = Join-Path $toolchain 'aarch64-linux-android24-clang.cmd'
            if (!(Test-Path -LiteralPath $compiler)) { throw 'Android NDK ARM64 compiler missing.' }
            $env:CC_aarch64_linux_android = $compiler
            $env:AR_aarch64_linux_android = Join-Path $toolchain 'llvm-ar.exe'
            $env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = $compiler
            $packages = @('rd-proto', 'rd-transport', 'rd-security', 'rd-relay', 'rd-switch', 'rd-touch-translate', 'rd-tunnel', 'rd-launcher', 'rd-ssh')
            $scope = 'Shared core metadata + native dependency compilation; not app installation'
        } else {
            # No Apple SDK/linker is available on Windows. Only these portable
            # libraries can be checked here; never call this an Apple app build.
            $packages = @('rd-proto', 'rd-touch-translate', 'rd-launcher', 'rd-ssh', 'rd-apple-screen', 'rd-crash', 'rd-sandbox')
            $scope = 'Portable library metadata only; no Xcode SDK, app linking, signing or execution'
        }
        $packageArgs = @(); foreach ($package in $packages) { $packageArgs += @('-p', $package) }
        $log = Join-Path $logs "shared-$target.log"
        & cargo check --locked --target $target @packageArgs *> $log
        $code = $LASTEXITCODE
        $results += [ordered]@{ target = $target; packages = $packages; scope = $scope; passed = $code -eq 0; exitCode = $code; log = $log }
        Get-Content -LiteralPath $log -Tail 5
        if ($code -ne 0) { throw "Shared library check failed: $target. See $log" }
    }
    [ordered]@{ checkedUtc = [DateTime]::UtcNow.ToString('o'); rust = (& rustc --version); cargoLockSha256 = (Get-FileHash Cargo.lock -Algorithm SHA256).Hash; results = $results } |
        ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $logs 'shared-platforms.json') -Encoding utf8
} finally { Pop-Location }
