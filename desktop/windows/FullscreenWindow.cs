using System;
using System.Runtime.InteropServices;
using System.Text;

public static class WhaleFullscreenWindow
{
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Bounds, WorkArea; public int Flags; }

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int length);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);

    public static bool IsActive(int whalePid)
    {
        int notification;
        if (SHQueryUserNotificationState(out notification) == 0 && notification == 3) return true; // Exclusive Direct3D.
        IntPtr window = GetForegroundWindow();
        uint pid;
        if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out pid) == 0 || pid == whalePid) return false;
        const int styleIndex = -16, caption = 0x00C00000;
        if (IsZoomed(window) && (GetWindowLong(window, styleIndex) & caption) == caption) return false;
        var name = new StringBuilder(128);
        GetClassName(window, name, name.Capacity);
        switch (name.ToString()) {
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd": return false;
        }

        // Compare client pixels on the window's monitor. Maximized windows
        // still reserve space for their frame or the taskbar.
        IntPtr previous = IntPtr.Zero;
        try {
            try { previous = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
            var monitor = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
            Rect client;
            if (!GetMonitorInfo(MonitorFromWindow(window, 2), ref monitor) || !GetClientRect(window, out client)) return false;
            var start = new Point { X = client.Left, Y = client.Top };
            var end = new Point { X = client.Right, Y = client.Bottom };
            return ClientToScreen(window, ref start) && ClientToScreen(window, ref end)
                && start.X <= monitor.Bounds.Left && start.Y <= monitor.Bounds.Top
                && end.X >= monitor.Bounds.Right && end.Y >= monitor.Bounds.Bottom;
        } finally {
            if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous);
        }
    }
}
