using AuraDeck.AsusBridge;

namespace AsusBridge.Tests;

internal sealed class FakeEnvironment(bool failing = false) : IAsusEnvironment
{
    public IReadOnlyList<ServiceStatus> GetServices() => failing
        ? throw new InvalidOperationException("query failed")
        : [new("GameSDK Service", "running", 42), new("LightingService", "stopped")];
}
