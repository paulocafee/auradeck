using System.ComponentModel;
using System.Runtime.InteropServices;

namespace AuraDeck.AsusBridge;

public interface IAsusEnvironment
{
    IReadOnlyList<ServiceStatus> GetServices();
}

/// <summary>
/// Read-only query of the Windows services. It never starts, stops or talks to them.
/// </summary>
public sealed class WindowsAsusEnvironment : IAsusEnvironment
{
    private const int ScManagerConnect = 0x0001;
    private const int ServiceQueryStatus = 0x0004;
    private const int ErrorServiceDoesNotExist = 1060;
    private const int StateRunning = 4;

    public IReadOnlyList<ServiceStatus> GetServices() =>
        [Query("GameSDK Service"), Query("LightingService"), Query("ArmouryCrateService")];

    public static ServiceStatus Query(string name)
    {
        var manager = OpenSCManager(null, null, ScManagerConnect);
        if (manager == 0)
        {
            return new ServiceStatus(name, "unknown");
        }

        try
        {
            var service = OpenService(manager, name, ServiceQueryStatus);
            if (service == 0)
            {
                var missing = Marshal.GetLastPInvokeError() == ErrorServiceDoesNotExist;
                return new ServiceStatus(name, missing ? "notInstalled" : "unknown");
            }

            try
            {
                if (!QueryServiceStatusEx(service, 0, out var status, Marshal.SizeOf<StatusProcess>(), out _))
                {
                    Console.Error.WriteLine(new Win32Exception(Marshal.GetLastPInvokeError()).Message);
                    return new ServiceStatus(name, "unknown");
                }

                return status.CurrentState == StateRunning
                    ? new ServiceStatus(name, "running", status.ProcessId)
                    : new ServiceStatus(name, "stopped");
            }
            finally
            {
                CloseServiceHandle(service);
            }
        }
        finally
        {
            CloseServiceHandle(manager);
        }
    }

    [DllImport("advapi32.dll", EntryPoint = "OpenSCManagerW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern nint OpenSCManager(string? machine, string? database, int access);

    [DllImport("advapi32.dll", EntryPoint = "OpenServiceW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern nint OpenService(nint manager, string name, int access);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryServiceStatusEx(nint service, int level, out StatusProcess status, int size, out int needed);

    [DllImport("advapi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseServiceHandle(nint handle);

    [StructLayout(LayoutKind.Sequential)]
    private struct StatusProcess
    {
        public int ServiceType;
        public int CurrentState;
        public int ControlsAccepted;
        public int Win32ExitCode;
        public int ServiceSpecificExitCode;
        public int CheckPoint;
        public int WaitHint;
        public int ProcessId;
        public int ServiceFlags;
    }
}
