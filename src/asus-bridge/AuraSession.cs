using System.Runtime.InteropServices;

namespace AuraDeck.AsusBridge;

public interface IAuraSessionFactory
{
    IAuraSession Create();
}

public interface IAuraSession : IDisposable
{
    bool CanRelease { get; }

    void SwitchMode();

    IAuraDeviceList Enumerate(uint deviceType);

    void ReleaseControl();
}

public interface IAuraDeviceList : IDisposable
{
    int Count { get; }

    IAuraDeviceReader Get(int index);
}

public interface IAuraDeviceReader : IDisposable
{
    string? ReadName();

    uint ReadType();

    int ReadLedCount();

    uint ReadWidth();

    uint ReadHeight();
}

/// <summary>
/// Official Aura SDK COM class. Only the members declared below can be called: no Apply and no property setters.
/// </summary>
public sealed class ComAuraSessionFactory : IAuraSessionFactory
{
    private static readonly Guid AuraSdkClass = new("05921124-5057-483E-A037-E9497B523590");

    public IAuraSession Create() =>
        new Session(Activator.CreateInstance(Type.GetTypeFromCLSID(AuraSdkClass, throwOnError: true)!)!);

    private static void Release(object? instance)
    {
        if (instance is not null && Marshal.IsComObject(instance))
        {
            Marshal.ReleaseComObject(instance);
        }
    }

    private sealed class Session(object instance) : IAuraSession
    {
        private readonly IComAuraSdk2? sdk = instance as IComAuraSdk2;

        public bool CanRelease => sdk is not null;

        public void SwitchMode() => sdk!.SwitchMode();

        public IAuraDeviceList Enumerate(uint deviceType) => new DeviceList(sdk!.Enumerate(deviceType));

        public void ReleaseControl() => sdk!.ReleaseControl(0);

        public void Dispose() => Release(instance);
    }

    private sealed class DeviceList(IComAuraDeviceCollection devices) : IAuraDeviceList
    {
        public int Count => devices.Count;

        public IAuraDeviceReader Get(int index) => new DeviceReader(devices[index]);

        public void Dispose() => Release(devices);
    }

    private sealed class DeviceReader(IComAuraDevice device) : IAuraDeviceReader
    {
        public string? ReadName() => device.Name;

        public uint ReadType() => device.Type;

        public int ReadLedCount()
        {
            var lights = device.Lights;
            try
            {
                return lights.Count;
            }
            finally
            {
                Release(lights);
            }
        }

        public uint ReadWidth() => device.Width;

        public uint ReadHeight() => device.Height;

        public void Dispose() => Release(device);
    }
}

// IIDs and DISPIDs match the installed AuraServiceLib 1.0 type library.
[ComImport, Guid("EE69DBAE-33FF-4E45-B378-01797A59852D"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
internal interface IComAuraSdk2
{
    [DispId(1)]
    IComAuraDeviceCollection Enumerate(uint devType);

    [DispId(2)]
    void SwitchMode();

    [DispId(3)]
    void ReleaseControl(uint reserve);
}

[ComImport, Guid("87FC56AB-99CA-4FD3-B561-2EEDD719DA57"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
internal interface IComAuraDeviceCollection
{
    [DispId(2)]
    int Count { get; }

    [DispId(0)]
    IComAuraDevice this[int index] { get; }
}

[ComImport, Guid("6A30D789-F5DA-4F26-BF09-6DFB9DEDF91E"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
internal interface IComAuraDevice
{
    [DispId(7)]
    IComAuraLightCollection Lights { get; }

    [DispId(8)]
    uint Type { get; }

    [DispId(9)]
    string Name { get; }

    [DispId(13)]
    uint Width { get; }

    [DispId(14)]
    uint Height { get; }
}

[ComImport, Guid("003065BC-B562-454E-ADCB-A9B70042D486"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
internal interface IComAuraLightCollection
{
    [DispId(2)]
    int Count { get; }
}
