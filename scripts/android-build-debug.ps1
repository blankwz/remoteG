param(
    [ValidateSet('aarch64', 'x86_64')][string]$Target = 'aarch64',
    [string]$SdkRoot = $env:ANDROID_HOME,
    [string]$JavaHome = $env:JAVA_HOME,
    [string]$NdkHome = $env:NDK_HOME
)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$appRoot = Join-Path $projectRoot 'apps/rd-controller'
$androidRoot = Join-Path $appRoot 'src-tauri/gen/android'
$flavor = if ($Target -eq 'aarch64') { 'arm64' } else { 'x86_64' }
$apk = Join-Path $androidRoot "app/build/outputs/apk/$flavor/debug/app-$flavor-debug.apk"
if (!(Test-Path -LiteralPath (Join-Path $SdkRoot 'platform-tools/adb.exe'))) { throw 'Set -SdkRoot / ANDROID_HOME to an installed Android SDK.' }
if (!(Test-Path -LiteralPath (Join-Path $JavaHome 'bin/java.exe'))) { throw 'Set -JavaHome / JAVA_HOME to a JDK.' }
if (!(Test-Path -LiteralPath (Join-Path $NdkHome 'source.properties'))) { throw 'Set -NdkHome / NDK_HOME to an installed NDK.' }
$env:ANDROID_HOME = [IO.Path]::GetFullPath($SdkRoot)
$env:JAVA_HOME = [IO.Path]::GetFullPath($JavaHome)
$env:NDK_HOME = [IO.Path]::GetFullPath($NdkHome)
$proxyFlags = @()
if ($env:HTTPS_PROXY) {
    $buildProxy = $null
    if ([Uri]::TryCreate($env:HTTPS_PROXY, [UriKind]::Absolute, [ref]$buildProxy) -and $buildProxy.Scheme -eq 'http' -and !$buildProxy.UserInfo) {
        # Java does not consume HTTPS_PROXY itself. Keep this process-local;
        # never copy proxy credentials or modify the user's Gradle properties.
        $proxyFlags = @("-Dhttps.proxyHost=$($buildProxy.Host)", "-Dhttps.proxyPort=$($buildProxy.Port)", "-Dhttp.proxyHost=$($buildProxy.Host)", "-Dhttp.proxyPort=$($buildProxy.Port)")
        $env:GRADLE_OPTS = ($env:GRADLE_OPTS + ' ' + ($proxyFlags -join ' ')).Trim()
    }
}
$logs = Join-Path $projectRoot 'target/local-qa'
New-Item -ItemType Directory -Path $logs -Force | Out-Null
$runId = [Guid]::NewGuid().ToString('N')
$buildLog = Join-Path $logs "android-$Target-$runId.log"
if (!(Test-Path -LiteralPath (Join-Path $androidRoot 'gradlew.bat'))) {
    & pnpm -C $appRoot tauri android init --ci --skip-targets-install
    if ($LASTEXITCODE -ne 0) { throw 'Android initialization failed.' }
}
Write-Output "Building Android $Target debug; log: $buildLog"
& pnpm -C $appRoot tauri android build --debug --target $Target --split-per-abi --apk --ci *> $buildLog
$nativeExit = $LASTEXITCODE
$mode = 'tauri'
if ($nativeExit -ne 0) {
    $text = Get-Content -LiteralPath $buildLog -Raw
    if ($text -notmatch 'Creation symbolic link is not allowed for this system' -or $text -match 'error\[E[0-9]+\]|error: could not compile') {
        Get-Content -LiteralPath $buildLog -Tail 35
        throw "Tauri Android build failed ($nativeExit)."
    }
    # Native Rust and asset generation already succeeded. On Windows without
    # symlink privileges, package the exact library by copying instead. Do not
    # change system settings, skip compilation errors, or reuse an unrelated SO.
    $abi = if ($Target -eq 'aarch64') { 'arm64-v8a' } else { 'x86_64' }
    $arch = if ($Target -eq 'aarch64') { 'Arm64' } else { 'X86_64' }
    $nativeLibrary = Join-Path $projectRoot "target/$Target-linux-android/debug/librd_controller_lib.so"
    if (!(Test-Path -LiteralPath $nativeLibrary)) { throw 'Native library missing after Tauri compilation.' }
    $destination = Join-Path $androidRoot "app/src/main/jniLibs/$abi/librd_controller_lib.so"
    New-Item -ItemType Directory -Path (Split-Path $destination) -Force | Out-Null
    Copy-Item -LiteralPath $nativeLibrary -Destination $destination -Force
    if ((Get-FileHash -LiteralPath $nativeLibrary -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash) { throw 'Native library copy mismatch.' }
    # Tauri generates these dependency paths from this checkout/registry.
    if (!(Test-Path -LiteralPath (Join-Path $androidRoot 'tauri.settings.gradle'))) { throw 'Tauri Gradle dependency settings missing.' }
    $sdkProperty = $env:ANDROID_HOME.Replace('\', '/').Replace(':', '\:')
    Set-Content -LiteralPath (Join-Path $androidRoot 'local.properties') -Value "sdk.dir=$sdkProperty" -Encoding ascii
    $gradleLog = Join-Path $logs "android-gradle-$Target-$runId.log"
    # Incremental ZIP packaging can leave the old uncompressed debug SO as
    # unused space and double the APK. Gradle cleans only this packaging task's
    # declared outputs, then packages the already compiled library afresh.
    Push-Location $androidRoot
    try {
        & ./gradlew.bat ":app:cleanPackage${arch}Debug" ":app:assemble${arch}Debug" -x ":app:rustBuild${arch}Debug" --console=plain @proxyFlags *> $gradleLog
        $gradleExit = $LASTEXITCODE
    } finally { Pop-Location }
    if ($gradleExit -ne 0) { Get-Content -LiteralPath $gradleLog -Tail 45; throw "Android Gradle packaging failed ($gradleExit)." }
    $mode = 'native-compiled-library-copy'
}
if (!(Test-Path -LiteralPath $apk)) { throw "Expected debug APK missing: $apk" }
$result = [ordered]@{ target = $Target; debugApk = $apk; bytes = (Get-Item -LiteralPath $apk).Length; sha256 = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash; packaging = $mode; nativeLog = $buildLog }
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $logs "android-$Target-result.json") -Encoding utf8
$result | ConvertTo-Json
