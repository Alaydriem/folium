param([int]$Id, [string]$Name, [int]$Wanted)
# Says whether the app window of a process is minimized and maximized. It waits up to 3 s for the
# asked state and brings a minimized window back. The window is found by its class: Windows names
# another window of the process as the main one while this one is minimized.
. (Join-Path $PSScriptRoot "own.ps1")
$window = [Own]::Of($Id, "Tauri Window")
if ($window -eq [IntPtr]::Zero) { exit 1 }
$watch = [Diagnostics.Stopwatch]::StartNew()
do {
    $now = @{
        minimized = [Own]::IsIconic($window)
        maximized = [Own]::IsZoomed($window)
    }
    if ($now[$Name] -eq [bool]$Wanted) { break }
    Start-Sleep -Milliseconds 50
} while ($watch.ElapsedMilliseconds -lt 3000)
"$($now.minimized) $($now.maximized) $($watch.ElapsedMilliseconds)"
if ([Own]::IsIconic($window)) { $null = [Own]::ShowWindow($window, 9) }
