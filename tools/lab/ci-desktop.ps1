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
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms

function Wait-For([string]$Label, [scriptblock]$Probe) {
    $deadline = [datetime]::UtcNow.AddSeconds(35)
    do {
        if ($process.HasExited) { throw "Game exited while waiting for $Label" }
        try {
            $result = & $Probe
            if ($result) { return $result }
        } catch [Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 200
    } while ([datetime]::UtcNow -lt $deadline)
    throw "Timed out waiting for $Label"
}

function Find-Child($Root, $Property, $Value) {
    $condition = [Windows.Automation.PropertyCondition]::new($Property, $Value)
    $Root.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
}

function Press-GameButton([string]$Label) {
    Write-Host "Game button: $Label"
    $button = Wait-For $Label {
        $match = Find-Child $window ([Windows.Automation.AutomationElement]::NameProperty) $Label
        if ($match -and $match.Current.IsEnabled -and -not $match.Current.IsOffscreen) { $match }
    }
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function Press-Pause([string]$Language) {
    $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
    $button = Wait-For "walking HUD in $Language" {
        $window.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) |
            Where-Object { $_.Current.Name -match "^$Language\s+Esc$" -and -not $_.Current.IsOffscreen } |
            Select-Object -First 1
    }
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function Set-DialogFile([string]$FilePath) {
    $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
    $dialog = Wait-For 'the game file chooser' {
        $ownedIds = @($process.Id) + @(Get-Process msedgewebview2 -ErrorAction SilentlyContinue |
            Where-Object Path -eq $runtime | ForEach-Object Id)
        $dialogs = @($window.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)) +
            @([Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $condition))
        $dialogs |
            Where-Object { $ownedIds -contains $_.Current.ProcessId -and $_.Current.IsEnabled } |
            Select-Object -First 1
    }
    # The English Windows runner's standard Open and Save As dialogs share Alt+N.
    # Shell extensions may reuse automation ID 1001 for unrelated controls.
    $dialog.SetFocus()
    [Windows.Forms.SendKeys]::SendWait('%n')
    $edit = Wait-For 'focused filename edit in the game dialog' {
        $focus = [Windows.Automation.AutomationElement]::FocusedElement
        if ($focus.Current.ProcessId -eq $dialog.Current.ProcessId -and
            $focus.Current.ControlType -eq [Windows.Automation.ControlType]::Edit) { $focus }
    }
    [Windows.Forms.SendKeys]::SendWait('^a')
    # RUNNER_TEMP paths can contain SendKeys bracket or modifier characters.
    $typedPath = $FilePath -replace '([+^%~(){}\[\]])', '{$1}'
    [Windows.Forms.SendKeys]::SendWait($typedPath)
    [Windows.Forms.SendKeys]::SendWait('{ENTER}')
}

# Only this extracted runtime is disconnected, on an ephemeral hosted runner.
$rule = New-NetFirewallRule -DisplayName ('Offline Siberian Kino ' + [Guid]::NewGuid()) -Direction Outbound -Program $runtime -Action Block -Profile Any
$start = [Diagnostics.ProcessStartInfo]::new($game)
$start.UseShellExecute = $false
$start.WorkingDirectory = Split-Path $game
$process = [Diagnostics.Process]::Start($start)
try {
    $window = Wait-For 'the extracted game window' {
        $process.Refresh()
        if ($process.MainWindowHandle -ne 0) { [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle) }
    }
    Press-GameButton 'Начать прогулку'
    Press-Pause 'Пауза'
    Write-Host 'PASS: launched the extracted game offline, entered the walking scene and paused.'
    $export = Join-Path $work 'export.nsk-save.json'
    Press-GameButton 'Сохранить в файл…'
    Set-DialogFile $export
    $save = Wait-For 'a complete save exported by the native dialog' {
        if (Test-Path -LiteralPath $export) { Get-Content -Raw -LiteralPath $export | ConvertFrom-Json }
    }
    if ($save.format -cne 'novosibirsk-world.save' -or $save.locale -cne 'ru') { throw 'Unexpected native export.' }
    $savedX = $save.x
    $savedZ = $save.z
    $save.locale = 'en'
    $save.yaw = 0.72
    $import = Join-Path $work 'english.nsk-save.json'
    [IO.File]::WriteAllText($import, ($save | ConvertTo-Json -Depth 18), [Text.UTF8Encoding]::new($false))
    Press-GameButton 'Загрузить из файла…'
    Set-DialogFile $import
    Press-GameButton 'Продолжить отсюда'
    Press-Pause 'Pause'
    $roundtrip = Join-Path $work 'roundtrip.nsk-save.json'
    Press-GameButton 'Save game to file…'
    Set-DialogFile $roundtrip
    $loaded = Wait-For 'a fresh export of the imported game' {
        if (Test-Path -LiteralPath $roundtrip) { Get-Content -Raw -LiteralPath $roundtrip | ConvertFrom-Json }
    }
    if ($loaded.locale -cne 'en' -or [Math]::Abs($loaded.yaw - 0.72) -gt 0.001 -or
        [Math]::Abs($loaded.x - $savedX) -gt 0.1 -or [Math]::Abs($loaded.z - $savedZ) -gt 0.1) {
        throw 'Native save import did not restore the expected state.'
    }
    Write-Host 'PASS: native file export, load preview, English HUD, position and heading verified by a second exported file.'
} catch {
    Write-Host "Exited: $($process.HasExited). Window: $($process.MainWindowTitle)"
    if ($window) {
        $elements = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        $elements | Select-Object -First 65 | ForEach-Object { Write-Host "Game UI: $($_.Current.Name)" }
    }
    throw
} finally {
    try {
        if (-not $process.HasExited) {
            & taskkill.exe /PID $process.Id /T /F
            $null = $process.WaitForExit(5000)
        }
    } finally {
        Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Where-Object Path -eq $runtime |
            Stop-Process -Force -ErrorAction SilentlyContinue
        $process.Dispose()
        $rule | Remove-NetFirewallRule
    }
}
