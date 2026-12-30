using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json;
using AuraDeck.AsusBridge;

namespace AsusBridge.Tests;

public sealed class BridgeTests
{
    private static BridgeService Service() => new(new FakeEnvironment());

    [Theory]
    [InlineData("not json", "invalidRequest")]
    [InlineData("null", "invalidRequest")]
    [InlineData("""{"id":1,"method":"getStatus"}""", "invalidRequest")]
    [InlineData("""{"id":"1","method":"switchMode"}""", "unknownMethod")]
    [InlineData("""{"id":"1","method":"apply"}""", "unknownMethod")]
    [InlineData("""{"id":"1","method":"diagnosticEnumerate"}""", "unknownMethod")]
    public void RejectsUnsupportedRequests(string line, string code)
    {
        var response = Json(Service().Handle(line));

        Assert.False(response.GetProperty("ok").GetBoolean());
        Assert.Equal(code, response.GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public void StatusReportsServiceStateAndProcess()
    {
        var services = Json(Service().Handle("""{"id":"1","method":"getStatus"}""")).GetProperty("result").GetProperty("services");

        Assert.Equal("running", services[0].GetProperty("state").GetString());
        Assert.Equal(42, services[0].GetProperty("pid").GetInt32());
        Assert.False(services[1].TryGetProperty("pid", out _));
    }

    [Fact]
    public void QueryFailureIsReportedAsAnError()
    {
        var response = Json(new BridgeService(new FakeEnvironment(failing: true)).Handle("""{"id":"1","method":"getStatus"}"""));

        Assert.Equal("internalError", response.GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public void QueriesRealWindowsServicesWithoutElevation()
    {
        // RpcSs always runs on Windows; the second name does not exist.
        var running = WindowsAsusEnvironment.Query("RpcSs");

        Assert.Equal("running", running.State);
        Assert.True(running.Pid > 0);
        Assert.Equal("notInstalled", WindowsAsusEnvironment.Query("AuraDeck.Missing").State);
    }

    [Fact]
    public void PipeAllowsOnlyTheCurrentUserAndDeniesNetworkAccess()
    {
        var rules = PipeServer.CreateSecurity()
            .GetAccessRules(true, true, typeof(SecurityIdentifier))
            .Cast<PipeAccessRule>()
            .ToList();
        using var identity = WindowsIdentity.GetCurrent();

        Assert.Equal(2, rules.Count);
        Assert.Contains(rules, r => r.AccessControlType == AccessControlType.Allow && r.IdentityReference.Equals(identity.User));
        Assert.Contains(rules, r => r.AccessControlType == AccessControlType.Deny
            && ((SecurityIdentifier)r.IdentityReference).IsWellKnown(WellKnownSidType.NetworkSid));
    }

    [Fact]
    public async Task AnswersSeveralClientsOverTheNamedPipe()
    {
        await using var host = new PipeHost(TimeSpan.FromSeconds(5));

        for (var client = 0; client < 6; client++)
        {
            await using var pipe = await host.ConnectAsync();
            using var reader = new StreamReader(pipe);
            await using var writer = new StreamWriter(pipe) { AutoFlush = true, NewLine = "\n" };

            foreach (var id in new[] { "a", "b" })
            {
                await writer.WriteLineAsync($$"""{"id":"{{id}}","method":"getStatus"}""");
                using var response = JsonDocument.Parse((await reader.ReadLineAsync(host.Token))!);

                Assert.Equal(id, response.RootElement.GetProperty("id").GetString());
                Assert.True(response.RootElement.GetProperty("ok").GetBoolean());
            }
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(PipeServer.MaxRequestBytes)]
    public async Task DropsIdleOrOversizedClients(int bytes)
    {
        await using var host = new PipeHost(TimeSpan.FromMilliseconds(200));
        await using var pipe = await host.ConnectAsync();

        await pipe.WriteAsync(new byte[bytes], host.Token);

        Assert.Equal(0, await pipe.ReadAsync(new byte[1], host.Token));
    }

    [Fact]
    public async Task RefusesToShareThePipeNameWithAnotherServer()
    {
        await using var host = new PipeHost(TimeSpan.FromSeconds(5));
        var second = new PipeServer(host.Name, Service(), TimeSpan.FromSeconds(1));

        var error = await Record.ExceptionAsync(() => second.RunAsync(host.Token));

        Assert.True(error is IOException or UnauthorizedAccessException, error?.ToString());
    }

    private static JsonElement Json(BridgeResponse response)
    {
        using var document = JsonDocument.Parse(Protocol.Serialize(response));
        return document.RootElement.Clone();
    }

    private sealed class PipeHost : IAsyncDisposable
    {
        private readonly CancellationTokenSource stop = new();
        private readonly CancellationTokenSource deadline = new(TimeSpan.FromSeconds(15));
        private readonly Task running;

        public PipeHost(TimeSpan idleTimeout)
        {
            var service = Service();
            running = new PipeServer(Name, service, idleTimeout).RunAsync(stop.Token);
        }

        public string Name { get; } = $"auradeck.test.{Guid.NewGuid():N}";

        public CancellationToken Token => deadline.Token;

        public async Task<NamedPipeClientStream> ConnectAsync()
        {
            var pipe = new NamedPipeClientStream(".", Name, PipeDirection.InOut, PipeOptions.Asynchronous);
            await pipe.ConnectAsync(Token);
            return pipe;
        }

        public async ValueTask DisposeAsync()
        {
            await stop.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => running);
            stop.Dispose();
            deadline.Dispose();
        }
    }
}
