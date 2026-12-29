# Runs a program, and all that it starts, on a Windows desktop of its own. No window of it is ever
# on the screen of the person, and none can take the keyboard. The exit code is the program's.
# Usage: quiet.ps1 <program> <arguments...>
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class Quiet {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Startup {
        public int cb; public string reserved, desktop, title;
        public int x, y, width, height, columns, rows, fill, flags;
        public short show, reserved2; public IntPtr data, input, output, error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Started { public IntPtr process, thread; public int processId, threadId; }
    [StructLayout(LayoutKind.Sequential)]
    struct Basic {
        public long processTime, jobTime; public uint flags; public UIntPtr min, max;
        public uint active; public UIntPtr affinity; public uint priority, scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Limits {
        public Basic basic;
        public ulong reads, writes, others, readBytes, writeBytes, otherBytes;
        public UIntPtr processMemory, jobMemory, peakProcess, peakJob;
    }
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags,
        uint access, IntPtr security);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string program, string line, IntPtr process, IntPtr thread,
        bool inherit, uint flags, IntPtr environment, string folder, ref Startup startup,
        out Started started);
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll")]
    static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);

    static void Must(bool held) { if (!held) throw new Win32Exception(); }

    static IntPtr Standard(int which) {
        var handle = GetStdHandle(which);
        SetHandleInformation(handle, 1, 1);
        return handle;
    }

    public static int Run(string line, string folder) {
        var name = "folium-e2e-" + System.Diagnostics.Process.GetCurrentProcess().Id;
        Must(CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero)
            != IntPtr.Zero);
        // The job ends what runs in it when this script ends, also when it is stopped.
        var job = CreateJobObject(IntPtr.Zero, null);
        var limits = new Limits();
        limits.basic.flags = 0x2000;
        Must(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
        var startup = new Startup();
        startup.cb = Marshal.SizeOf(startup);
        startup.desktop = name;
        startup.flags = 0x100;
        startup.input = Standard(-10);
        startup.output = Standard(-11);
        startup.error = Standard(-12);
        Started started;
        // CREATE_SUSPENDED and CREATE_NO_WINDOW
        Must(CreateProcess(null, line, IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x08000000,
            IntPtr.Zero, folder, ref startup, out started));
        Must(AssignProcessToJobObject(job, started.process));
        ResumeThread(started.thread);
        WaitForSingleObject(started.process, 0xFFFFFFFF);
        int code;
        Must(GetExitCodeProcess(started.process, out code));
        return code;
    }
}
'@
$line = ($args | ForEach-Object { '"' + ($_ -replace '"', '\"') + '"' }) -join ' '
exit [Quiet]::Run($line, (Get-Location).ProviderPath)
