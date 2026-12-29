param([int]$Id, [string]$File, [string]$Text, [int]$Cancel = 0)
# Asks one process of this run to end the session, as Windows does, to that process only. The script
# is loaded first and waits for a line, so that the question can follow a key at once. It looks at
# the file at the moment the answer is there, and then ends the session at once, or cancels it.
. (Join-Path $PSScriptRoot "own.ps1")
$window = [Own]::Of($Id, "Tauri Window")
$loop = [Own]::Of($Id, "Tao Thread Event Target")
$none = [IntPtr]::Zero
if ($window -eq $none -or $loop -eq $none) { exit 1 }
"ready"
[Console]::Out.Flush()
$null = [Console]::In.ReadLine()
$sent = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$watch = [Diagnostics.Stopwatch]::StartNew()
# WM_QUERYENDSESSION
$answer = [Own]::SendMessage($window, 0x11, $none, $none)
$held = $watch.ElapsedMilliseconds
$saved = (Get-Content -Raw -LiteralPath $File).Contains($Text)
$watch.Restart()
$null = [Own]::SendMessage($loop, 0x11, $none, $none)
$again = $watch.ElapsedMilliseconds
# Windows asks each window of the process. The one of the event loop gets its end last, because
# the process ends with it.
$others = @([Own]::All($Id) | Where-Object { $_ -ne $window -and $_ -ne $loop })
foreach ($other in $others) { $null = [Own]::SendMessage($other, 0x11, $none, $none) }
# WM_ENDSESSION, TRUE when the session ends and FALSE when it was cancelled.
$end = [IntPtr](1 - $Cancel)
$null = [Own]::SendMessage($window, 0x16, $end, $none)
foreach ($other in $others) { $null = [Own]::SendMessage($other, 0x16, $end, $none) }
$null = [Own]::SendMessage($loop, 0x16, $end, $none)
@{ sent = $sent; held = $held; again = $again; saved = $saved; answer = [int64]$answer } |
    ConvertTo-Json -Compress
