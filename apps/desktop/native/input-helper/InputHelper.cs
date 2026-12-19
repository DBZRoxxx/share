// Share's keyboard helper for games run as administrator.
//
// Windows (UIPI) hides keyboard and mouse input from a normal app while a
// program running as administrator has focus, which many games with anti-cheat
// do, so Share's own input hook goes deaf there. This helper runs elevated and
// passes the events on to Share over a named pipe (see src/main/elevated-input.ts).
//
// Windows only asks the user once: `--setup` elevates `--install`, which copies
// the helper to Program Files (only administrators can change it there) and
// registers an on-demand task that runs it with the highest privileges. Share
// then starts it through the Task Scheduler with no prompt (`--run`).
//
//   --setup --id <id> --share <Share.exe>   asks Windows, runs --install elevated
//   --install --id <id> --sid <sid> --share <Share.exe>
//   --uninstall                             removes every Share helper task and the folder
//   --run --id <id> --share <Share.exe>     the helper itself
//
// Compiled by scripts/build-input-helper.mjs with the C# 5 compiler of the
// .NET Framework that ships with Windows: no newer syntax here.

using System;
using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Principal;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("Tavernly")]
[assembly: AssemblyProduct("Tavernly")]
[assembly: AssemblyDescription("Atalhos do Tavernly em jogos abertos como administrador")]
[assembly: AssemblyCompany("Tavernly")]
[assembly: AssemblyCopyright("Copyright © 2026 Ezequiel")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class InputHelper
{
    /** Bumped when Share must reinstall the helper (it says so in its hello). */
    const int Protocol = 1;

    const string TaskPrefix = "Share Input Helper ";
    const int ErrorCancelled = 1223;

    static int Main(string[] args)
    {
        try
        {
            string mode = args.Length > 0 ? args[0] : "";
            string id = Arg(args, "--id");
            string share = Arg(args, "--share");
            if (mode == "--setup") return Setup(id, share);
            if (mode == "--install") return Install(id, Arg(args, "--sid"), share);
            if (mode == "--uninstall") return Uninstall();
            if (mode == "--run") return Run(id, share);
            if (mode == "--version") return Protocol;
            return 2;
        }
        catch (Exception)
        {
            return 1;
        }
    }

    static string Arg(string[] args, string name)
    {
        for (int i = 0; i < args.Length - 1; i++)
            if (args[i] == name) return args[i + 1];
        return null;
    }

    static bool ValidId(string id)
    {
        if (string.IsNullOrEmpty(id) || id.Length > 32) return false;
        foreach (char c in id)
            if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
        return true;
    }

    static string Quote(string value)
    {
        return "\"" + value.Replace("\"", "") + "\"";
    }

    static string InstallDir()
    {
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            "Share", "InputHelper");
    }

    static string InstalledExe()
    {
        return Path.Combine(InstallDir(), "ShareInputHelper.exe");
    }

    // --- setup / install / uninstall ---------------------------------------

    /** Runs --install as administrator: the one time Windows asks. */
    static int Setup(string id, string share)
    {
        if (!ValidId(id) || string.IsNullOrEmpty(share)) return 2;
        string sid = WindowsIdentity.GetCurrent().User.Value;
        var info = new ProcessStartInfo(Assembly.GetExecutingAssembly().Location)
        {
            Arguments = "--install --id " + id + " --sid " + sid + " --share " + Quote(share),
            Verb = "runas",
            UseShellExecute = true,
            WindowStyle = ProcessWindowStyle.Hidden,
        };
        try
        {
            using (Process process = Process.Start(info))
            {
                process.WaitForExit();
                return process.ExitCode;
            }
        }
        catch (Win32Exception error)
        {
            return error.NativeErrorCode == ErrorCancelled ? ErrorCancelled : 1;
        }
    }

    static int Install(string id, string sid, string share)
    {
        if (!ValidId(id) || string.IsNullOrEmpty(sid) || string.IsNullOrEmpty(share)) return 2;
        // Throws when it isn't a SID.
        new SecurityIdentifier(sid);

        // Share may still run the installed copy: stop it before replacing the file.
        // Only that one: the --setup waiting for this process has the same name.
        foreach (Process old in Process.GetProcessesByName("ShareInputHelper"))
        {
            try
            {
                if (old.Id == Process.GetCurrentProcess().Id) continue;
                if (!string.Equals(old.MainModule.FileName, InstalledExe(), StringComparison.OrdinalIgnoreCase))
                    continue;
                old.Kill();
                old.WaitForExit(3000);
            }
            catch (Exception) { }
        }
        Directory.CreateDirectory(InstallDir());
        string source = Assembly.GetExecutingAssembly().Location;
        if (!string.Equals(Path.GetFullPath(source), Path.GetFullPath(InstalledExe()),
                StringComparison.OrdinalIgnoreCase))
            File.Copy(source, InstalledExe(), true);

        string xml =
            "<?xml version=\"1.0\" encoding=\"UTF-16\"?>\n" +
            "<Task version=\"1.2\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\n" +
            "  <RegistrationInfo><Description>Atalhos do Tavernly em jogos abertos como administrador. Iniciado pelo Tavernly durante as chamadas.</Description></RegistrationInfo>\n" +
            "  <Principals><Principal id=\"Author\">" +
            "<UserId>" + sid + "</UserId>" +
            "<LogonType>InteractiveToken</LogonType>" +
            "<RunLevel>HighestAvailable</RunLevel>" +
            "</Principal></Principals>\n" +
            "  <Settings>" +
            "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>" +
            "<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>" +
            "<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>" +
            "<AllowHardTerminate>true</AllowHardTerminate>" +
            "<StartWhenAvailable>false</StartWhenAvailable>" +
            "<AllowStartOnDemand>true</AllowStartOnDemand>" +
            "<Enabled>true</Enabled>" +
            "<Hidden>false</Hidden>" +
            "<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>" +
            "<Priority>4</Priority>" +
            "<IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>" +
            "</Settings>\n" +
            "  <Actions Context=\"Author\"><Exec>" +
            "<Command>" + SecurityElement.Escape(InstalledExe()) + "</Command>" +
            "<Arguments>" + SecurityElement.Escape("--run --id " + id + " --share " + Quote(share)) + "</Arguments>" +
            "</Exec></Actions>\n" +
            "</Task>\n";
        string file = Path.GetTempFileName();
        try
        {
            File.WriteAllText(file, xml, Encoding.Unicode);
            return Schtasks("/create /tn " + Quote(TaskPrefix + id) + " /xml " + Quote(file) + " /f");
        }
        finally
        {
            try { File.Delete(file); } catch (Exception) { }
        }
    }

    static int Uninstall()
    {
        // Every Windows user of this PC has a task of their own.
        var list = new ProcessStartInfo("schtasks.exe", "/query /fo csv /nh")
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            CreateNoWindow = true,
        };
        using (Process query = Process.Start(list))
        {
            string output = query.StandardOutput.ReadToEnd();
            query.WaitForExit();
            foreach (string line in output.Split('\n'))
            {
                int start = line.IndexOf("\"\\" + TaskPrefix, StringComparison.Ordinal);
                if (start != 0) continue;
                int end = line.IndexOf('"', 2);
                if (end > 2) Schtasks("/delete /tn " + Quote(line.Substring(2, end - 2)) + " /f");
            }
        }
        // This very file may be the one running: remove the folder once it exits.
        var cleanup = new ProcessStartInfo("cmd.exe",
            "/d /c ping -n 3 127.0.0.1 >nul & rmdir /s /q " + Quote(InstallDir()))
        {
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        Process.Start(cleanup);
        return 0;
    }

    static int Schtasks(string arguments)
    {
        var info = new ProcessStartInfo("schtasks.exe", arguments)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        using (Process process = Process.Start(info))
        {
            process.WaitForExit();
            return process.ExitCode;
        }
    }

    // --- run ---------------------------------------------------------------

    const int WH_KEYBOARD_LL = 13;
    const int WH_MOUSE_LL = 14;
    const int WM_KEYDOWN = 0x100, WM_KEYUP = 0x101, WM_SYSKEYDOWN = 0x104, WM_SYSKEYUP = 0x105;
    const int WM_MBUTTONDOWN = 0x207, WM_MBUTTONUP = 0x208, WM_XBUTTONDOWN = 0x20B, WM_XBUTTONUP = 0x20C;
    const uint WM_APP_START = 0x8001, WM_APP_STOP = 0x8002, WM_APP_QUIT = 0x8003;
    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode, scanCode, flags, time; public IntPtr extra; }

    [StructLayout(LayoutKind.Sequential)]
    struct MSLLHOOKSTRUCT { public int x, y; public uint mouseData, flags, time; public IntPtr extra; }

    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }

    delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")]
    static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")]
    static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")]
    static extern bool PostThreadMessage(uint thread, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int vk);
    [DllImport("kernel32.dll")]
    static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")]
    static extern IntPtr GetModuleHandle(string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out uint pid);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    // Kept in fields: the garbage collector must not take the delegates Windows calls.
    static HookProc keyboardProc = OnKeyboard;
    static HookProc mouseProc = OnMouse;
    static IntPtr keyboardHook = IntPtr.Zero;
    static IntPtr mouseHook = IntPtr.Zero;
    static uint hookThread;
    static readonly BlockingCollection<string> outbox = new BlockingCollection<string>(4096);

    /** The pipe's server must be the Share.exe the task was registered for. */
    static bool ServerIsShare(NamedPipeClientStream pipe, string share)
    {
        uint pid;
        if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle.DangerousGetHandle(), out pid)) return false;
        IntPtr process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process == IntPtr.Zero) return false;
        try
        {
            var name = new StringBuilder(1024);
            int size = name.Capacity;
            if (!QueryFullProcessImageName(process, 0, name, ref size)) return false;
            return string.Equals(Path.GetFullPath(name.ToString()), Path.GetFullPath(share),
                StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            CloseHandle(process);
        }
    }

    static int Run(string id, string share)
    {
        if (!ValidId(id) || string.IsNullOrEmpty(share)) return 2;
        // Asynchronous (overlapped) handle: one thread reads while another writes,
        // which a synchronous pipe handle would serialize into a deadlock.
        using (var pipe = new NamedPipeClientStream(".", "share-input-" + id, PipeDirection.InOut,
            PipeOptions.Asynchronous))
        {
            pipe.Connect(10000);
            if (!ServerIsShare(pipe, share)) return 4;

            var hooks = new Thread(HookLoop) { IsBackground = true };
            hooks.Start();
            while (hookThread == 0) Thread.Sleep(5);

            var writer = new Thread(() =>
            {
                try
                {
                    byte[] hello = Encoding.ASCII.GetBytes("hello " + Protocol + "\n");
                    pipe.Write(hello, 0, hello.Length);
                    foreach (string line in outbox.GetConsumingEnumerable())
                    {
                        byte[] bytes = Encoding.ASCII.GetBytes(line);
                        pipe.Write(bytes, 0, bytes.Length);
                    }
                }
                catch (Exception)
                {
                    Environment.Exit(0);
                }
            }) { IsBackground = true };
            writer.Start();

            // Commands from Share, one per line; the pipe closing means Share is gone.
            var command = new StringBuilder();
            var buffer = new byte[64];
            while (true)
            {
                int read;
                try { read = pipe.Read(buffer, 0, buffer.Length); }
                catch (Exception) { break; }
                if (read <= 0) break;
                for (int i = 0; i < read; i++)
                {
                    char c = (char)buffer[i];
                    if (c != '\n') { command.Append(c); if (command.Length > 32) return 5; continue; }
                    string line = command.ToString().Trim();
                    command.Length = 0;
                    if (line == "start") PostThreadMessage(hookThread, WM_APP_START, IntPtr.Zero, IntPtr.Zero);
                    else if (line == "stop") PostThreadMessage(hookThread, WM_APP_STOP, IntPtr.Zero, IntPtr.Zero);
                    else if (line == "quit") return 0;
                }
            }
            PostThreadMessage(hookThread, WM_APP_QUIT, IntPtr.Zero, IntPtr.Zero);
            return 0;
        }
    }

    /** Owns the hooks: low-level hooks run on the thread that set them, which needs a message loop. */
    static void HookLoop()
    {
        hookThread = GetCurrentThreadId();
        IntPtr module = GetModuleHandle(null);
        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
        {
            if (msg.message == WM_APP_START && keyboardHook == IntPtr.Zero)
            {
                keyboardHook = SetWindowsHookEx(WH_KEYBOARD_LL, keyboardProc, module, 0);
                mouseHook = SetWindowsHookEx(WH_MOUSE_LL, mouseProc, module, 0);
            }
            else if (msg.message == WM_APP_STOP || msg.message == WM_APP_QUIT)
            {
                if (keyboardHook != IntPtr.Zero) UnhookWindowsHookEx(keyboardHook);
                if (mouseHook != IntPtr.Zero) UnhookWindowsHookEx(mouseHook);
                keyboardHook = IntPtr.Zero;
                mouseHook = IntPtr.Zero;
                if (msg.message == WM_APP_QUIT) break;
            }
        }
    }

    static bool Down(int vk)
    {
        return (GetAsyncKeyState(vk) & 0x8000) != 0;
    }

    /** 1 Ctrl, 2 Alt, 4 Shift, 8 Windows. */
    static int Modifiers()
    {
        return (Down(0x11) ? 1 : 0) | (Down(0x12) ? 2 : 0) | (Down(0x10) ? 4 : 0) |
            (Down(0x5B) || Down(0x5C) ? 8 : 0);
    }

    static void Send(string line)
    {
        // A stalled pipe drops events instead of stalling the keyboard.
        outbox.TryAdd(line);
    }

    static IntPtr OnKeyboard(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0)
        {
            int message = wParam.ToInt32();
            var data = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            string type = message == WM_KEYDOWN || message == WM_SYSKEYDOWN ? "kd"
                : message == WM_KEYUP || message == WM_SYSKEYUP ? "ku" : null;
            // The virtual-key code: Share converts it the way its own hook does (uiohook-keys.ts).
            if (type != null)
                Send(type + " " + data.vkCode + " " + (data.flags & 1) + " " + Modifiers() + "\n");
        }
        return CallNextHookEx(keyboardHook, code, wParam, lParam);
    }

    static IntPtr OnMouse(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0)
        {
            int message = wParam.ToInt32();
            int button = 0;
            if (message == WM_MBUTTONDOWN || message == WM_MBUTTONUP) button = 3;
            else if (message == WM_XBUTTONDOWN || message == WM_XBUTTONUP)
            {
                var data = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                int x = (int)(data.mouseData >> 16);
                button = x == 1 ? 4 : x == 2 ? 5 : 0;
            }
            if (button != 0)
            {
                bool down = message == WM_MBUTTONDOWN || message == WM_XBUTTONDOWN;
                Send((down ? "md " : "mu ") + button + " " + Modifiers() + "\n");
            }
        }
        return CallNextHookEx(mouseHook, code, wParam, lParam);
    }
}
