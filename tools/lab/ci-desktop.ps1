param([Parameter(Mandatory)] [string] $Archive)

$ErrorActionPreference = 'Stop'
if ($env:RUNNER_OS -cne 'Windows' -or -not $env:RUNNER_TEMP) {
    throw 'Run this check on the Windows GitHub Actions runner.'
}
$work = Join-Path $env:RUNNER_TEMP ('nsk-desktop-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
& tar.exe -xf (Resolve-Path -LiteralPath $Archive).Path -C $work
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the portable game for the desktop check.' }
$game = Join-Path $work 'Siberian Kino/SiberianKino.exe'
$runtime = Join-Path $work 'Siberian Kino/WebView2Runtime/msedgewebview2.exe'
$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER = Split-Path $runtime
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $work 'profile'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = @(
    '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--force-renderer-accessibility', '--disable-features=CalculateNativeWinOcclusion',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-background-networking', '--proxy-server=http://127.0.0.1:9',
    '--proxy-bypass-list=<-loopback>'
) -join ' '

# This is the foreground application under test on the disposable Windows desktop.
$start = [Diagnostics.ProcessStartInfo]::new($game)
$start.UseShellExecute = $false
$start.WorkingDirectory = Split-Path $game
$process = [Diagnostics.Process]::Start($start)
try {
    $activePort = Join-Path $env:WEBVIEW2_USER_DATA_FOLDER 'EBWebView/DevToolsActivePort'
    $until = [datetime]::UtcNow.AddSeconds(50)
    while (-not (Test-Path -LiteralPath $activePort) -and [datetime]::UtcNow -lt $until -and -not $process.HasExited) {
        Start-Sleep -Milliseconds 300
    }
    if (-not (Test-Path -LiteralPath $activePort)) { throw 'WebView2 did not create DevToolsActivePort in the isolated profile.' }
    $port = [int](Get-Content -LiteralPath $activePort -TotalCount 1)
    Write-Output "Testing the extracted game process $($process.Id) on the runtime-selected loopback port $port."
    & node (Join-Path $PSScriptRoot 'ci-desktop.mjs') $port $work
    if ($LASTEXITCODE -ne 0) { throw 'The Windows client did not pass the integration check. See the CDP details above.' }
} catch {
    Write-Output "Exited: $($process.HasExited). Window: $($process.MainWindowTitle)"
    Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object ExecutablePath -eq $runtime |
        ForEach-Object { Write-Output "Embedded WebView2 $($_.ProcessId) $($_.CommandLine)" }
    if ($process.MainWindowHandle -ne 0) {
        Add-Type -AssemblyName UIAutomationClient
        $window = [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
        $elements = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        $elements | Select-Object -First 45 | ForEach-Object { Write-Output "Game UI: $($_.Current.Name)" }
    }
    throw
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
