param([int]$Id, [string]$Do = "lines", [string]$Words = "")
# Reads the menu of the icon by the clock of one process of this run, or chooses one of its lines
# by its words. No menu is shown: a test build notes the handle of the menu at the icon window,
# and a choice is the message that the menu itself sends.
. (Join-Path $PSScriptRoot "own.ps1")
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class Entries {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr GetProp(IntPtr window, string name);
    [DllImport("user32.dll")] public static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll")] public static extern uint GetMenuItemID(IntPtr menu, int place);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetMenuString(IntPtr menu, uint item, StringBuilder s, int n, uint by);
}
'@
$none = [IntPtr]::Zero
$icon = [Own]::Of($Id, "tray_icon_app")
if ($icon -eq $none) { exit 2 }
$menu = [Entries]::GetProp($icon, "FoliumTestMenu")
if ($menu -eq $none) { exit 3 }
$lines = @(for ($at = 0; $at -lt [Entries]::GetMenuItemCount($menu); $at++) {
        $text = New-Object System.Text.StringBuilder 256
        # MF_BYPOSITION
        $null = [Entries]::GetMenuString($menu, $at, $text, 256, 0x400)
        @{ words = $text.ToString(); id = [Entries]::GetMenuItemID($menu, $at) }
    })
if ($Do -eq "lines") {
    ConvertTo-Json -Compress -InputObject @($lines | ForEach-Object { $_.words })
    exit 0
}
$wanted = @($lines | Where-Object { $_.words -eq $Words })
if ($wanted.Count -ne 1) { exit 5 }
# WM_COMMAND
$null = [Own]::PostMessage($icon, 0x111, [IntPtr][long]$wanted[0].id, $none)
