param([int]$Id, [string]$Do = "look")
# Looks at the app window of one process of this run, or sends one message to a window of that
# process. No other process is ever touched.
. (Join-Path $PSScriptRoot "own.ps1")
$window = [Own]::Of($Id, "Tauri Window")
if ($window -eq [IntPtr]::Zero) { exit 1 }
$none = [IntPtr]::Zero
switch ($Do) {
    # WM_CLOSE: what Alt+F4 and the menu of the taskbar send.
    "close" { $null = [Own]::PostMessage($window, 0x10, $none, $none) }
    "twice" {
        $null = [Own]::PostMessage($window, 0x10, $none, $none)
        $null = [Own]::PostMessage($window, 0x10, $none, $none)
    }
    # Minimized as by the desktop key, which tells the window nothing but its new size.
    "minimize" { $null = [Own]::ShowWindow($window, 6) }
    # To another place, without the focus.
    "move" { $null = [Own]::SetWindowPos($window, $none, 140, 90, 1240, 760, 0x14) }
    # WM_SYSCOMMAND with SC_MINIMIZE: a click on the button in the taskbar.
    "taskbar" { $null = [Own]::PostMessage($window, 0x112, [IntPtr]0xF020, $none) }
    "look" {
        $box = New-Object Own+Box
        $null = [Own]::GetWindowRect($window, [ref]$box)
        @{
            visible = [Own]::IsWindowVisible($window)
            minimized = [Own]::IsIconic($window)
            maximized = [Own]::IsZoomed($window)
            front = [Own]::GetForegroundWindow() -eq $window
            place = "$($box.Left),$($box.Top),$($box.Right),$($box.Bottom)"
        } | ConvertTo-Json -Compress
    }
}
