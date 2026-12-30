using System.Diagnostics;
using AuraDeck.AsusBridge;

var pipeName = Option("--pipe") ?? Protocol.DefaultPipeName;
using var shutdown = new CancellationTokenSource();

Console.CancelKeyPress += (_, e) =>
{
    e.Cancel = true;
    shutdown.Cancel();
};

if (int.TryParse(Option("--parent-pid"), out var parentId))
{
    _ = StopWithParentAsync(parentId);
}

var environment = new WindowsAsusEnvironment();
var reports = Path.Combine(
    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AuraDeck", "diagnostics");
var diagnostic = new DiagnosticRunner(environment, new ComAuraSessionFactory(), reports);
var server = new PipeServer(pipeName, new BridgeService(environment, diagnostic), TimeSpan.FromSeconds(5));

try
{
    await server.RunAsync(shutdown.Token);
}
catch (OperationCanceledException)
{
    return 0;
}
catch (Exception error) when (error is IOException or UnauthorizedAccessException)
{
    Console.Error.WriteLine($"Unable to open pipe '{pipeName}' (is another bridge running?): {error.Message}");
    return 1;
}

return 0;

string? Option(string name)
{
    var index = Array.IndexOf(args, name);
    return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
}

async Task StopWithParentAsync(int id)
{
    try
    {
        using var parent = Process.GetProcessById(id);
        await parent.WaitForExitAsync();
    }
    catch (ArgumentException)
    {
        // The parent had already exited.
    }

    await shutdown.CancelAsync();
}
