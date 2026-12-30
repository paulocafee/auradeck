using System.Runtime.InteropServices;
using System.Text.Json;
using AuraDeck.AsusBridge;

namespace AsusBridge.Tests;

public sealed class DiagnosticTests : IDisposable
{
    private readonly string reports = Fakes.ReportDirectory();

    public void Dispose() => Directory.Delete(reports, recursive: true);

    [Fact]
    public void RunsTheDocumentedSequenceOnceAndStoresTheReport()
    {
        var aura = new FakeAura();

        var report = Run(aura);

        Assert.Equal(["create", "switchMode", "enumerate:0", "releaseControl"], aura.Calls);
        Assert.Equal(ApartmentState.MTA, aura.Apartment);
        Assert.Equal("devicesFound", report.Outcome);
        var device = Assert.Single(report.Devices);
        Assert.Equal(("Fake board", "motherboard", 8), (device.Name, device.Type, device.LedCount));
        Assert.False(report.ColorWritesRequested);

        // A new process reads the stored report without running anything.
        var other = new FakeAura();
        Assert.Equal("devicesFound", Runner(other).GetReport().Outcome);
        Assert.Empty(other.Calls);
    }

    [Theory]
    [InlineData("create", "comActivationFailed", "create")]
    [InlineData("switchMode", "switchModeFailed", "create,switchMode")]
    [InlineData("enumerate", "enumerateFailed", "create,switchMode,enumerate:0,releaseControl")]
    [InlineData("releaseControl", "releaseFailed", "create,switchMode,enumerate:0,releaseControl")]
    public void RecordsEachFailureAndReleasesOnlyWhatWasAcquired(string failing, string outcome, string calls)
    {
        var aura = new FakeAura { Failing = { failing } };

        var report = Run(aura);

        Assert.Equal(outcome, report.Outcome);
        Assert.Equal(calls.Split(','), aura.Calls);
        Assert.Equal("completed", report.State);
    }

    [Fact]
    public void ReportsAnEmptyEnumeration()
    {
        var report = Run(new FakeAura { Devices = 0 });

        Assert.Equal("empty", report.Outcome);
        Assert.Equal("ok", report.ReleaseControl.Status);
    }

    [Fact]
    public void KeepsOtherPropertiesWhenOneCannotBeRead()
    {
        var report = Run(new FakeAura { Failing = { "leds" } });

        var device = Assert.Single(report.Devices);
        Assert.Null(device.LedCount);
        Assert.Equal("Fake board", device.Name);
        Assert.StartsWith("Lights:", Assert.Single(device.Errors));
    }

    [Fact]
    public void NeverAcquiresWithoutTheReleaseInterface()
    {
        var aura = new FakeAura { CanRelease = false };

        Assert.Equal("releaseUnavailable", Run(aura).Outcome);
        Assert.Equal(["create"], aura.Calls);
    }

    [Theory]
    [InlineData(false, "running")]
    [InlineData(true, "stopped")]
    public void DoesNotActivateComWhenPreflightFails(bool sdkInstalled, string serviceState)
    {
        var aura = new FakeAura();

        var report = Run(aura, new FakeEnvironment(sdkInstalled, serviceState));

        Assert.Equal("preflightFailed", report.Outcome);
        Assert.Empty(aura.Calls);
    }

    [Fact]
    public void RequiresASingleUseToken()
    {
        var aura = new FakeAura();
        var runner = Runner(aura);

        Assert.Equal("confirmationRequired", runner.TryStart(null));
        var token = runner.Prepare().Token;
        Assert.Equal("confirmationRequired", runner.TryStart("wrong"));
        Assert.Empty(aura.Calls);
        Assert.Null(runner.TryStart(token));
        Assert.True(runner.Wait(TimeSpan.FromSeconds(10)));
        Assert.Equal("confirmationRequired", runner.TryStart(token));
        Assert.Single(aura.Calls, "switchMode");
    }

    [Fact]
    public void RefusesConcurrentRunsAndStillReleasesAfterATimeout()
    {
        using var gate = new ManualResetEventSlim();
        var aura = new FakeAura { Gate = gate };
        var runner = Runner(aura, timeout: TimeSpan.Zero);

        Assert.Null(runner.TryStart(runner.Prepare().Token));
        Assert.Equal("diagnosticBusy", runner.TryStart(runner.Prepare().Token));
        Assert.Equal("timedOut", runner.GetReport().State);

        gate.Set();
        Assert.True(runner.Wait(TimeSpan.FromSeconds(10)));
        Assert.Equal("releaseControl", aura.Calls[^1]);
    }

    [Fact]
    public void StartsOnlyThroughTheConfirmedProtocolOperation()
    {
        var aura = new FakeAura();
        var runner = Runner(aura);
        var service = new BridgeService(new FakeEnvironment(), runner);

        foreach (var method in new[] { "getStatus", "discoverDevices", "getCapabilities", "getDiagnosticReport", "prepareDiagnostic" })
        {
            Assert.True(service.Handle($$"""{"id":"1","method":"{{method}}"}""").Ok);
        }

        Assert.False(service.Handle("""{"id":"1","method":"diagnosticEnumerate"}""").Ok);
        Assert.Empty(aura.Calls);

        var token = runner.Prepare().Token;
        Assert.True(service.Handle($$"""{"id":"1","method":"diagnosticEnumerate","token":"{{token}}"}""").Ok);
        Assert.True(runner.Wait(TimeSpan.FromSeconds(10)));
        using var status = JsonDocument.Parse(Protocol.Serialize(service.Handle("""{"id":"2","method":"getStatus"}""")));
        Assert.Equal(1, status.RootElement.GetProperty("result").GetProperty("deviceCount").GetInt32());
    }

    // Rehearses the late-bound IDispatch declarations on a Windows object, without touching the Aura SDK.
    [Fact]
    public void LateBoundComDeclarationsInvokeMembersByDispId()
    {
        var type = Type.GetTypeFromProgID("Scripting.Dictionary", throwOnError: true)!;
        var outer = (IDictionaryProbe)Activator.CreateInstance(type)!;
        var inner = (IDictionaryProbe)Activator.CreateInstance(type)!;

        outer.Add(0, inner);

        Assert.Equal(1, outer.Count);
        Assert.Equal(0, outer[0].Count);
    }

    [ComImport, Guid("42C642C1-97E1-11CF-978F-00A02463E06F"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
    private interface IDictionaryProbe
    {
        [DispId(1)]
        void Add(object key, object item);

        [DispId(2)]
        int Count { get; }

        [DispId(0)]
        IDictionaryProbe this[object key] { get; }
    }

    private DiagnosticRunner Runner(FakeAura aura, IAsusEnvironment? environment = null, TimeSpan? timeout = null) =>
        new(environment ?? new FakeEnvironment(), aura, reports, timeout);

    private DiagnosticReport Run(FakeAura aura, IAsusEnvironment? environment = null)
    {
        var runner = Runner(aura, environment);

        Assert.Null(runner.TryStart(runner.Prepare().Token));
        Assert.True(runner.Wait(TimeSpan.FromSeconds(10)));
        return runner.GetReport();
    }
}
