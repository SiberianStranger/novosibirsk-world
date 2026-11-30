param(
    [Parameter(Mandatory)] [string] $Archive,
    [switch] $StartupOnly
)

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
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NativeFixtureInput {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr hwnd, uint message, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")] static extern IntPtr ReadText(IntPtr hwnd, uint message, IntPtr w, StringBuilder l);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int x,y; public uint data,flags,time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint type; public Mouse mouse; }
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
    [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint n,Input[] inputs,int bytes);
    public static void ClickGame(IntPtr game,int x,int y) {
        SetForegroundWindow(game);
        if(GetAncestor(WindowFromPoint(new Point{X=x,Y=y}),2)!=game) throw new Exception("Save button is not on the owned game window");
        if(!SetCursorPos(x,y)) throw new Exception("Could not position pointer on hosted test desktop");
        var inputs=new Input[]{new Input{mouse=new Mouse{flags=2}},new Input{mouse=new Mouse{flags=4}}};
        if(SendInput(2,inputs,Marshal.SizeOf(typeof(Input)))!=2) throw new Exception("Could not click the game save button");
    }
    public static void TypeFilename(IntPtr dialog, IntPtr edit, IntPtr button, string value) {
        if (dialog == IntPtr.Zero || edit == IntPtr.Zero || button == IntPtr.Zero)
            throw new Exception("File picker handle missing");
        SetForegroundWindow(dialog);
        SendMessage(edit,0x00b1,IntPtr.Zero,new IntPtr(-1)); // EM_SETSEL
        foreach(char c in value) SendMessage(edit,0x0102,new IntPtr(c),new IntPtr(1)); // WM_CHAR
        var verify = new StringBuilder(value.Length + 128);
        ReadText(edit,0x000d,new IntPtr(verify.Capacity),verify); // WM_GETTEXT
        if (!String.Equals(verify.ToString(),value,StringComparison.Ordinal))
            throw new Exception("Native edit after typing: " + verify.ToString());
        if(!PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) // BM_CLICK
            throw new Exception("Could not click native confirmation");
    }
}
"@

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
    if ($Label -in @('Сохранить в файл…','Save game to file…')) {
        $rect = $button.Current.BoundingRectangle
        [NativeFixtureInput]::ClickGame([IntPtr]$process.MainWindowHandle,[int]($rect.X+$rect.Width/2),[int]($rect.Y+$rect.Height/2))
    } else {
        $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    }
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
            Where-Object { $ownedIds -contains $_.Current.ProcessId -and $_.Current.Name -in @('Open','Save As') -and $_.Current.IsEnabled } |
            Select-Object -First 1
    }
    if ($dialog.Current.Name -eq 'Save As') {
        $fileHost = Wait-For 'FileNameControlHost' { Find-Child $dialog ([Windows.Automation.AutomationElement]::AutomationIdProperty) 'FileNameControlHost' }
        $edit = Wait-For 'native save name' { Find-Child $fileHost ([Windows.Automation.AutomationElement]::ClassNameProperty) 'Edit' }
    } else {
        $edit = Wait-For 'native open filename' {
            $filter = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty, 'Edit')
            $dialog.FindAll([Windows.Automation.TreeScope]::Descendants, $filter) |
                Where-Object { $_.Current.AutomationId -eq '1148' -and $_.Current.IsEnabled } |
                Select-Object -First 1
        }
    }
    $confirm = Wait-For 'native file confirmation button' {
        $buttonFilter = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty, 'Button')
        $dialog.FindAll([Windows.Automation.TreeScope]::Descendants, $buttonFilter) |
            Where-Object { $_.Current.AutomationId -eq '1' -and $_.Current.Name -in @('Open','Save') -and $_.Current.IsEnabled } |
            Select-Object -First 1
    }
    Write-Host "Native picker: $($dialog.Current.Name), edit $($edit.Current.ClassName)/$($edit.Current.AutomationId), confirm $($confirm.Current.Name), path $FilePath"
    [NativeFixtureInput]::TypeFilename([IntPtr]$dialog.Current.NativeWindowHandle,[IntPtr]$edit.Current.NativeWindowHandle,
        [IntPtr]$confirm.Current.NativeWindowHandle,$FilePath)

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
    if ($StartupOnly) { return }
    $export = Join-Path $work 'export.nsk-save.json'
    Press-GameButton 'Сохранить в файл…'
    Set-DialogFile $export
    $save = Wait-For 'a complete save exported by the native dialog' {
        if (Test-Path -LiteralPath $export) { Get-Content -Raw -LiteralPath $export | ConvertFrom-Json }
    }
    if ($save.format -cne 'novosibirsk-world.save' -or $save.locale -cne 'ru') { throw 'Unexpected native export.' }
    # Edit the actual JSON tree. ConvertFrom-Json treats ISO timestamps as dates and
    # ConvertTo-Json can remove trailing millisecond zeros (".120Z" becomes ".12Z").
    $inputDocument = [System.Text.Json.Nodes.JsonNode]::Parse([IO.File]::ReadAllText($export))
    $timestamp = $inputDocument['savedAt'].ToJsonString()
    $savedX = $save.x
    $savedZ = $save.z
    $regional = Test-Path -LiteralPath (Join-Path $work 'Siberian Kino/content/world/oblast/catalog.json')
    if ($regional) {
        $savedX = -443081.924
        $savedZ = -30761.421
        $inputDocument['x'] = [System.Text.Json.Nodes.JsonValue]::Create([double]$savedX)
        $inputDocument['z'] = [System.Text.Json.Nodes.JsonValue]::Create([double]$savedZ)
        # A synthetic relocation starts on the new street, without vertical state from the old location.
        foreach ($field in @('rigidWalker','flightBase','jumpOrigin','dropping','vehicleDeck')) {
            [void]$inputDocument.Remove($field)
        }
        foreach ($field in @('jumpElapsed','velocityX','velocityZ')) {
            $inputDocument[$field] = [System.Text.Json.Nodes.JsonValue]::Create([double]0)
        }
    }
    $inputDocument['locale'] = [System.Text.Json.Nodes.JsonValue]::Create([string]'en')
    $inputDocument['yaw'] = [System.Text.Json.Nodes.JsonValue]::Create([double]0.72)
    $import = Join-Path $work 'english.nsk-save.json'
    $encoded = $inputDocument.ToJsonString()
    if ([System.Text.Json.Nodes.JsonNode]::Parse($encoded)['savedAt'].ToJsonString() -cne $timestamp) {
        throw 'Test fixture changed the original timestamp.'
    }
    [IO.File]::WriteAllText($import, $encoded, [Text.UTF8Encoding]::new($false))
    Press-GameButton 'Загрузить из файла…'
    Set-DialogFile $import
    Press-GameButton 'Продолжить отсюда'
    Press-Pause 'Pause'
    $roundtrip = Join-Path $work 'roundtrip.nsk-save.json'
    Press-GameButton 'Save game to file…'
    Set-DialogFile $roundtrip
    Write-Host 'Second native save dialog opened in the same game session.'
    $loaded = Wait-For 'a fresh export of the imported game' {
        if (Test-Path -LiteralPath $roundtrip) { Get-Content -Raw -LiteralPath $roundtrip | ConvertFrom-Json }
    }
    if ($loaded.locale -cne 'en' -or [Math]::Abs($loaded.yaw - 0.72) -gt 0.001 -or
        [Math]::Abs($loaded.x - $savedX) -gt 0.1 -or [Math]::Abs($loaded.z - $savedZ) -gt 0.1) {
        throw 'Native save import did not restore the expected state.'
    }
    if ($regional) { Write-Host 'PASS: offline regional save restored at the Tatarsk street checkpoint.' }
    Write-Host 'PASS: native export and import, English HUD, position and heading verified by a second export.'
} catch {
    foreach ($folder in @($work, (Join-Path $env:USERPROFILE 'Downloads'), [Environment]::GetFolderPath('MyDocuments'), (Split-Path $game))) {
        if ($folder -and (Test-Path -LiteralPath $folder)) {
            Get-ChildItem -LiteralPath $folder -File -Filter '*.json' -ErrorAction SilentlyContinue |
                Where-Object LastWriteTimeUtc -gt $process.StartTime.ToUniversalTime().AddMinutes(-1) |
                Select-Object -First 20 | ForEach-Object { Write-Host "Recent candidate file $($_.FullName), $($_.Length) bytes" }
        }
    }
    Write-Host "Exited: $($process.HasExited). Window: $($process.MainWindowTitle)"
    if ($window) {
        $elements = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        $elements | Select-Object -First 65 | ForEach-Object { Write-Host "Game UI: $($_.Current.ClassName) $($_.Current.ControlType.ProgrammaticName) $($_.Current.AutomationId) $($_.Current.Name)" }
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
