using System.ComponentModel;
using System.Diagnostics;
using System.ServiceProcess;
using Microsoft.Win32;

namespace AuraDeck.AsusBridge;

public interface IAsusEnvironment
{
    SdkStatus GetSdk();

    ServiceStatus GetLightingService();

    IReadOnlyList<ServiceStatus> GetServices();
}

/// <summary>
/// Read-only inspection of the registry, the SDK file and the service state. It never activates the COM class.
/// </summary>
public sealed class WindowsAsusEnvironment : IAsusEnvironment
{
    private const string AuraSdkClsid = "{05921124-5057-483E-A037-E9497B523590}";
    private const string ServiceName = "LightingService";
    private const int ErrorServiceDoesNotExist = 1060;

    public SdkStatus GetSdk()
    {
        using var key = Registry.ClassesRoot.OpenSubKey($@"CLSID\{AuraSdkClsid}\InprocServer32");
        var path = (key?.GetValue(null) as string)?.Trim('"');

        return path is not null && File.Exists(path)
            ? new SdkStatus(true, FileVersionInfo.GetVersionInfo(path).FileVersion, path)
            : new SdkStatus(false, null, null);
    }

    public ServiceStatus GetLightingService() => Query(ServiceName);

    public IReadOnlyList<ServiceStatus> GetServices() =>
        [Query(ServiceName), Query("ArmouryCrateService"), Query("GameSDK Service")];

    private static ServiceStatus Query(string name)
    {
        try
        {
            using var controller = new ServiceController(name);
            var state = controller.Status == ServiceControllerStatus.Running ? "running" : "stopped";
            return new ServiceStatus(name, state);
        }
        catch (InvalidOperationException error)
        {
            var missing = error.InnerException is Win32Exception { NativeErrorCode: ErrorServiceDoesNotExist };
            return new ServiceStatus(name, missing ? "notInstalled" : "unknown");
        }
    }
}
