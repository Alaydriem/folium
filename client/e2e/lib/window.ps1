param([int]$Id, [string]$Name, [int]$Wanted)
# Says whether the app window of a process is minimized and maximized. It waits up to 3 s for the
# asked state and brings a minimized window back. The window is found by its class: Windows names
# another window of the process as the main one while this one is minimized.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AppWindow {
    delegate bool Each(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
    public static IntPtr Of(uint wanted) {
        var found = IntPtr.Zero;
        EnumWindows((h, p) => {
            uint id; GetWindowThreadProcessId(h, out id);
            if (id != wanted) return true;
            var name = new StringBuilder(64); GetClassName(h, name, 64);
            if (name.ToString() != "Tauri Window") return true;
            found = h;
            return false;
        }, IntPtr.Zero);
        return found;
    }
}
'@
$window = [AppWindow]::Of($Id)
if ($window -eq [IntPtr]::Zero) { exit 1 }
$watch = [Diagnostics.Stopwatch]::StartNew()
do {
    $now = @{
        minimized = [AppWindow]::IsIconic($window)
        maximized = [AppWindow]::IsZoomed($window)
    }
    if ($now[$Name] -eq [bool]$Wanted) { break }
    Start-Sleep -Milliseconds 50
} while ($watch.ElapsedMilliseconds -lt 3000)
"$($now.minimized) $($now.maximized) $($watch.ElapsedMilliseconds)"
if ([AppWindow]::IsIconic($window)) { $null = [AppWindow]::ShowWindow($window, 9) }
