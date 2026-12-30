# The calls of Windows that the scripts of this folder use.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class Own {
    delegate bool Each(IntPtr h, IntPtr p);
    public struct Box { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Box r);
    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int l, uint f);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    static bool Has(IntPtr h, uint wanted) {
        uint id; GetWindowThreadProcessId(h, out id);
        return id == wanted;
    }
    // The first window of the process with that class. A hidden window that pictures a page has
    // the class of the app window, so it is left out by its title.
    public static IntPtr Of(uint wanted, string kind) {
        var found = IntPtr.Zero;
        EnumWindows((h, p) => {
            if (!Has(h, wanted)) return true;
            var name = new StringBuilder(64); GetClassName(h, name, 64);
            if (name.ToString() != kind) return true;
            var title = new StringBuilder(64); GetWindowText(h, title, 64);
            if (title.ToString() == "Folium preview") return true;
            found = h;
            return false;
        }, IntPtr.Zero);
        return found;
    }
    public static string Kind(IntPtr h) {
        var name = new StringBuilder(64); GetClassName(h, name, 64);
        return name.ToString();
    }
    // Every top window of the process.
    public static IntPtr[] All(uint wanted) {
        var found = new System.Collections.Generic.List<IntPtr>();
        EnumWindows((h, p) => {
            if (Has(h, wanted)) found.Add(h);
            return true;
        }, IntPtr.Zero);
        return found.ToArray();
    }
}
'@
