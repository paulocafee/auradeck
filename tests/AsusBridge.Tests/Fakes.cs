using AuraDeck.AsusBridge;

namespace AsusBridge.Tests;

internal sealed class FakeEnvironment(bool sdkInstalled = true, string serviceState = "running") : IAsusEnvironment
{
    public SdkStatus GetSdk() => new(sdkInstalled, sdkInstalled ? "3.0" : null, null);

    public ServiceStatus GetLightingService() => new("LightingService", serviceState);

    public IReadOnlyList<ServiceStatus> GetServices() => [GetLightingService(), new("GameSDK Service", "running")];
}

internal sealed class FakeAura : IAuraSessionFactory, IAuraSession, IAuraDeviceList
{
    public List<string> Calls { get; } = [];

    public HashSet<string> Failing { get; } = [];

    public int Devices { get; init; } = 1;

    public bool CanRelease { get; init; } = true;

    public ManualResetEventSlim? Gate { get; init; }

    public ApartmentState Apartment { get; private set; }

    public int Count => Devices;

    public IAuraSession Create()
    {
        Apartment = Thread.CurrentThread.GetApartmentState();
        Record("create");
        return this;
    }

    public void SwitchMode() => Record("switchMode");

    public IAuraDeviceList Enumerate(uint deviceType)
    {
        Record($"enumerate:{deviceType}");
        Gate?.Wait(TimeSpan.FromSeconds(10));
        return this;
    }

    public void ReleaseControl() => Record("releaseControl");

    public IAuraDeviceReader Get(int index) => new Device(this);

    public void Dispose()
    {
    }

    private void Record(string call)
    {
        Calls.Add(call);
        if (Failing.Contains(call.Split(':')[0]))
        {
            throw new InvalidOperationException($"{call} failed");
        }
    }

    private sealed class Device(FakeAura aura) : IAuraDeviceReader
    {
        public string? ReadName() => Read("name", "Fake board");

        public uint ReadType() => Read("type", 0x10000u);

        public int ReadLedCount() => Read("leds", 8);

        public uint ReadWidth() => Read("width", 8u);

        public uint ReadHeight() => Read("height", 1u);

        public void Dispose()
        {
        }

        private T Read<T>(string property, T value) =>
            aura.Failing.Contains(property) ? throw new InvalidOperationException($"{property} failed") : value;
    }
}

internal static class Fakes
{
    public static string ReportDirectory() => Directory.CreateTempSubdirectory("auradeck-test-").FullName;

    public static BridgeService Service(IAsusEnvironment environment) =>
        new(environment, new DiagnosticRunner(environment, new FakeAura(), ReportDirectory()));
}
