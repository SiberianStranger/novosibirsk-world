param([Parameter(Mandatory)] [string] $Archive)

$ErrorActionPreference = 'Stop'
if ($env:RUNNER_OS -cne 'Windows' -or -not $env:RUNNER_TEMP) {
    throw 'Run this check on the Windows GitHub Actions runner.'
}
$work = Join-Path $env:RUNNER_TEMP ('nsk-desktop-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
try {
    $listener.Start()
    $port = $listener.LocalEndpoint.Port
} finally {
    $listener.Stop()
}

& tar.exe -xf (Resolve-Path -LiteralPath $Archive).Path -C $work
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the portable game for the desktop check.' }
$game = Join-Path $work 'Siberian Kino/SiberianKino.exe'
$runtime = Join-Path $work 'Siberian Kino/WebView2Runtime/msedgewebview2.exe'
$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER = Split-Path $runtime
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $work 'profile'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = @(
    "--remote-debugging-port=$port", '--remote-debugging-address=127.0.0.1',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-background-networking', '--proxy-server=http://127.0.0.1:9',
    '--proxy-bypass-list=<-loopback>'
) -join ' '

$process = Start-Process -FilePath $game -WorkingDirectory (Split-Path $game) -WindowStyle Hidden -PassThru
try {
    Write-Output "Testing our Windows game process $($process.Id) via 127.0.0.1:$port with a fresh WebView2 profile."
    & node (Join-Path $PSScriptRoot 'ci-desktop.mjs') $port $work
    if ($LASTEXITCODE -ne 0) { throw 'The Windows client did not pass the integration check. See the CDP details above.' }
} finally {
    try {
        if (-not $process.HasExited) {
            & taskkill.exe /PID $process.Id /T /F
            $null = $process.WaitForExit(5000)
        }
    } finally {
        # The exact binary path belongs to this run even if the host exited first.
        Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Where-Object Path -eq $runtime |
            Stop-Process -Force -ErrorAction SilentlyContinue
        $process.Dispose()
    }
}
