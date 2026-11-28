[CmdletBinding()]
param(
    [string] $WebDist,
    [string] $WebBase,
    [string] $DotNet = 'dotnet',
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*$')]
    [string] $Version = 'p1',
    [switch] $BuildWeb
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if ($env:OS -eq 'Windows_NT' -and -not $env:NSK_RESOURCE_JOB -and (Test-Path -LiteralPath (Join-Path $repo 'local/qa/host-policy.json'))) {
    $pass = @()
    foreach ($parameter in $PSBoundParameters.GetEnumerator()) {
        if ($parameter.Value -is [switch]) {
            if ($parameter.Value.IsPresent) { $pass += "-$($parameter.Key)" }
        } else { $pass += "-$($parameter.Key)"; $pass += [string]$parameter.Value }
    }
    $shellPath = (Get-Process -Id $PID).Path
    & python -I -S (Join-Path $repo 'tools/lab/host_budget.py') run windows-package -- $shellPath -NoProfile -File $PSCommandPath @pass
    exit $LASTEXITCODE
}
$work = Join-Path $repo 'local/desktop'
$versionRuntime = '158.0.4370.45'
$cabName = "Microsoft.WebView2.FixedVersionRuntime.$versionRuntime.x64.cab"
$cab = Join-Path $work $cabName
$cabHash = 'A7D41BC8B51F5594130113C8E218742A2762FBC74C4EE4C2A4E59B9EC172AFF5'
$cabUrl = "https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/4fe269a2-de5a-488b-b6a0-9d9a42d641b8/$cabName"
$archiveName = "Siberian-Kino-$Version-windows-x64"
$archive = Join-Path $work "$archiveName.zip"
if (Test-Path -LiteralPath $archive) { throw "Version archive already exists: $archive. Keep it and choose a new version." }
$stage = Join-Path $work ($archiveName + '-' + [Guid]::NewGuid().ToString('N'))
$payload = Join-Path $stage 'Siberian Kino'

if ($BuildWeb) {
    Push-Location $repo
    try {
        npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'The Vite build failed.' }
    } finally {
        Pop-Location
    }
}

if (-not $WebDist) { $WebDist = Join-Path $repo 'docs/play' }
$webIndex = Join-Path $WebDist 'index.html'
if (-not (Test-Path -LiteralPath $webIndex -PathType Leaf)) {
    throw "Missing built client at $webIndex. Run npm run build or specify -WebDist."
}
$WebDist = (Resolve-Path -LiteralPath $WebDist).Path
if (-not $PSBoundParameters.ContainsKey('WebBase')) {
    $index = Get-Content -LiteralPath $webIndex -Raw
    $script = [regex]::Match($index, '<script\b[^>]*\bsrc=["''](?<src>[^"'']+)["'']', 'IgnoreCase')
    if (-not $script.Success) { throw 'Cannot infer Vite base. Specify -WebBase / or a project path.' }
    $source = $script.Groups['src'].Value
    if ($source -match '^(?<prefix>/(?:[A-Za-z0-9_.-]+/)*)assets/') {
        $WebBase = $Matches.prefix
    } elseif ($source -match '^(\./)?assets/') {
        $WebBase = '/'
    } else {
        throw "Cannot infer Vite base from $source. Specify -WebBase."
    }
}
if ($WebBase -notmatch '^/(?:[A-Za-z0-9_.-]+/)*$' -or $WebBase -match '/\.{1,2}/') {
    throw 'WebBase must be a local path beginning and ending with a slash.'
}

New-Item -ItemType Directory -Force -Path $payload | Out-Null
if (-not (Test-Path -LiteralPath $cab -PathType Leaf)) {
    $partialCab = "$cab.$([Guid]::NewGuid().ToString('N')).part"
    & curl.exe --fail --silent --show-error --location --connect-timeout 30 --retry 2 $cabUrl --output $partialCab
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $partialCab).Hash -ne $cabHash) {
        throw 'Microsoft WebView2 download failed or the SHA-256 did not match.'
    }
    Move-Item -LiteralPath $partialCab -Destination $cab
} elseif ((Get-FileHash -LiteralPath $cab).Hash -ne $cabHash) {
    throw "WebView2 cabinet failed SHA-256 validation. Replace $cab with the official download."
}

$dotnetExe = Get-Command $DotNet -CommandType Application | Select-Object -First 1
& $dotnetExe.Source publish (Join-Path $PSScriptRoot 'SiberianKino.csproj') -c Release --self-contained true `
    --disable-build-servers -m:1 -p:RestoreDisableParallel=true -o $payload
if ($LASTEXITCODE -ne 0) { throw 'Publishing the Windows host failed.' }
$dotnetRoot = Split-Path -Parent $dotnetExe.Source
Copy-Item -LiteralPath (Join-Path $dotnetRoot 'LICENSE.txt') -Destination (Join-Path $payload 'DotNet-LICENSE.txt')
Copy-Item -LiteralPath (Join-Path $dotnetRoot 'ThirdPartyNotices.txt') -Destination (Join-Path $payload 'DotNet-ThirdPartyNotices.txt')

$expandPath = Join-Path $stage 'expand'
New-Item -ItemType Directory -Path $expandPath | Out-Null
$expandLog = Join-Path $stage 'expand.log'
& expand.exe $cab '-F:*' $expandPath *> $expandLog
if ($LASTEXITCODE -ne 0) { throw "Expanding WebView2 failed. See $expandLog." }
$runtimeExe = @(Get-ChildItem -LiteralPath $expandPath -Recurse -File -Filter 'msedgewebview2.exe')
if ($runtimeExe.Count -ne 1) { throw 'The WebView2 cabinet does not contain one browser executable.' }
Move-Item -LiteralPath $runtimeExe[0].Directory.FullName -Destination (Join-Path $payload 'WebView2Runtime')

$content = Join-Path $payload 'content'
$webTarget = Join-Path $content $WebBase.Trim('/')
New-Item -ItemType Directory -Force -Path $webTarget | Out-Null
Get-ChildItem -LiteralPath $WebDist -Force | Copy-Item -Destination $webTarget -Recurse -Force
Set-Content -LiteralPath (Join-Path $payload 'web-entry.txt') -Value "${WebBase}index.html" -Encoding ascii
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'PLAY.txt') -Destination $payload
foreach ($file in @('LICENSE.md', 'ATTRIBUTION.md')) {
    Copy-Item -LiteralPath (Join-Path $repo $file) -Destination $payload
}

$partialArchive = Join-Path $stage "$archiveName.zip"
& tar.exe -a -cf $partialArchive -C $stage 'Siberian Kino'
if ($LASTEXITCODE -ne 0) { throw 'Creating the portable ZIP failed.' }
[IO.File]::Move($partialArchive, $archive)
$hash = (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$archive.sha256" -Value "$hash  $archiveName.zip" -Encoding ascii
Get-Item -LiteralPath $archive
Write-Output "SHA-256 $hash"
Write-Output "Unpacked directory: $payload"
