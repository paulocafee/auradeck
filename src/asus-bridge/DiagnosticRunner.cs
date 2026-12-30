using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;

namespace AuraDeck.AsusBridge;

public sealed record DiagnosticTicket(string Token, string Warning, int ExpiresInSeconds);

/// <summary>
/// The only code path that acquires LED control. Each run consumes one confirmation token.
/// </summary>
public sealed class DiagnosticRunner(
    IAsusEnvironment environment,
    IAuraSessionFactory factory,
    string reportDirectory,
    TimeSpan? timeout = null)
{
    public const string Warning =
        "O Aura SDK vai assumir o controle dos dispositivos Aura e o Armoury Crate pode perder temporariamente o "
        + "efeito personalizado. A liberação retorna ao efeito padrão, não necessariamente ao seu perfil.";

    private const string MutexName = @"Local\AuraDeck.AsusDiagnostic";
    private static readonly TimeSpan TokenLifetime = TimeSpan.FromMinutes(1);

    private static readonly JsonSerializerOptions FileOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly Lock gate = new();
    private readonly TimeSpan limit = timeout ?? TimeSpan.FromSeconds(90);
    private readonly Stopwatch elapsed = new();
    private DiagnosticReport report = new();
    private string? token;
    private DateTimeOffset tokenExpiry;
    private Thread? worker;

    public bool ControlAcquired { get; private set; }

    public bool ComActivated { get; private set; }

    public DiagnosticTicket Prepare()
    {
        lock (gate)
        {
            token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
            tokenExpiry = DateTimeOffset.Now + TokenLifetime;
            return new DiagnosticTicket(token, Warning, (int)TokenLifetime.TotalSeconds);
        }
    }

    /// <summary>
    /// Starts one run in the background. Returns an error code when the request is refused.
    /// </summary>
    public string? TryStart(string? confirmation)
    {
        lock (gate)
        {
            if (worker is { IsAlive: true })
            {
                return "diagnosticBusy";
            }

            if (token is null || confirmation != token || DateTimeOffset.Now > tokenExpiry)
            {
                return "confirmationRequired";
            }

            token = null;
            var startedAt = DateTimeOffset.Now;
            report = new DiagnosticReport
            {
                State = "running",
                StartedAt = startedAt,
                AuraDeckVersion = typeof(DiagnosticRunner).Assembly.GetName().Version!.ToString(3),
                ReportFile = Path.Combine(reportDirectory, $"aura-diagnostic-{startedAt:yyyyMMdd-HHmmss-fff}.json"),
            };
            elapsed.Restart();
            worker = new Thread(Run) { IsBackground = false, Name = "aura-diagnostic" };
            worker.SetApartmentState(ApartmentState.MTA);
            worker.Start();
            return null;
        }
    }

    public DiagnosticReport GetReport()
    {
        lock (gate)
        {
            if (worker is null)
            {
                return LoadLatest() ?? report;
            }

            return report.State == "running" && elapsed.Elapsed > limit ? report with { State = "timedOut" } : report;
        }
    }

    public bool Wait(TimeSpan time) => worker?.Join(time) ?? true;

    private void Update(Func<DiagnosticReport, DiagnosticReport> change)
    {
        lock (gate)
        {
            report = change(report);
        }

        try
        {
            Save();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // Losing the file must never prevent the release of an acquired control.
            Console.Error.WriteLine(error.Message);
        }
    }

    private void AddError(string stage, Exception error) =>
        Update(r => r with { Errors = [.. r.Errors, $"{stage}: 0x{error.HResult:X8} {error.Message}"] });

    private void Save()
    {
        Directory.CreateDirectory(reportDirectory);
        var temporary = report.ReportFile + ".tmp";
        File.WriteAllText(temporary, JsonSerializer.Serialize(report, FileOptions));
        File.Move(temporary, report.ReportFile!, overwrite: true);
    }

    private DiagnosticReport? LoadLatest()
    {
        try
        {
            var latest = Directory.Exists(reportDirectory)
                ? Directory.GetFiles(reportDirectory, "aura-diagnostic-*.json").Max(StringComparer.Ordinal)
                : null;
            if (latest is null)
            {
                return null;
            }

            var stored = JsonSerializer.Deserialize<DiagnosticReport>(File.ReadAllText(latest), FileOptions);
            return stored?.State == "running" ? stored with { State = "interrupted" } : stored;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException)
        {
            Console.Error.WriteLine(error.Message);
            return null;
        }
    }

    private void Run()
    {
        try
        {
            using var mutex = new Mutex(false, MutexName);
            if (!TryLock(mutex))
            {
                Update(r => r with { Preflight = StepResult.Failed("Another diagnostic is running.") });
                return;
            }

            try
            {
                Diagnose();
            }
            finally
            {
                mutex.ReleaseMutex();
            }
        }
        catch (Exception error)
        {
            AddError("diagnostic", error);
        }
        finally
        {
            Update(r => r with
            {
                State = "completed",
                Outcome = GetOutcome(r),
                FinishedAt = DateTimeOffset.Now,
                DurationMs = elapsed.ElapsedMilliseconds,
            });
        }
    }

    private static bool TryLock(Mutex mutex)
    {
        try
        {
            return mutex.WaitOne(0);
        }
        catch (AbandonedMutexException)
        {
            return true;
        }
    }

    private void Diagnose()
    {
        var sdk = environment.GetSdk();
        var services = environment.GetServices();
        var lighting = environment.GetLightingService();
        var problem = !sdk.Installed ? "Aura SDK is not installed."
            : lighting.State != "running" ? $"{lighting.Name} is {lighting.State}."
            : null;

        lock (gate)
        {
            report = report with
            {
                Sdk = sdk,
                Services = services,
                Preflight = problem is null ? StepResult.Ok : StepResult.Failed(problem),
            };
        }

        // Fails here, before touching the SDK, when the report cannot be stored.
        Save();

        if (problem is not null)
        {
            return;
        }

        IAuraSession session;
        try
        {
            session = factory.Create();
        }
        catch (Exception error)
        {
            Update(r => r with { ComActivation = StepResult.Failed(error) });
            return;
        }

        ComActivated = true;
        try
        {
            Update(r => r with { ComActivation = StepResult.Ok });
            AcquireAndEnumerate(session);
        }
        finally
        {
            Dispose(session, "disposeSdk");
        }
    }

    private void AcquireAndEnumerate(IAuraSession session)
    {
        if (!session.CanRelease)
        {
            Update(r => r with { ReleaseInterface = StepResult.Failed("IAuraSdk2 is unavailable; control not acquired.") });
            return;
        }

        Update(r => r with { ReleaseInterface = StepResult.Ok });

        try
        {
            session.SwitchMode();
        }
        catch (Exception error)
        {
            Update(r => r with { SwitchMode = StepResult.Failed(error) });
            return;
        }

        ControlAcquired = true;
        try
        {
            Update(r => r with { SwitchMode = StepResult.Ok });
            Enumerate(session);
        }
        finally
        {
            try
            {
                session.ReleaseControl();
                ControlAcquired = false;
                Update(r => r with { ReleaseControl = StepResult.Ok });
            }
            catch (Exception error)
            {
                Update(r => r with { ReleaseControl = StepResult.Failed(error) });
            }
        }
    }

    private void Enumerate(IAuraSession session)
    {
        try
        {
            var list = session.Enumerate(0);
            try
            {
                var count = list.Count;
                Update(r => r with { Enumerate = StepResult.Ok, DeviceCount = count });

                for (var index = 0; index < count; index++)
                {
                    var device = ReadDevice(list, index);
                    Update(r => r with { Devices = [.. r.Devices, device] });
                }
            }
            finally
            {
                Dispose(list, "disposeCollection");
            }
        }
        catch (Exception error)
        {
            Update(r => r with { Enumerate = StepResult.Failed(error) });
        }
    }

    private DiagnosticDevice ReadDevice(IAuraDeviceList list, int index)
    {
        var errors = new List<string>();
        var id = $"aura-device-{index}";
        IAuraDeviceReader reader;
        try
        {
            reader = list.Get(index);
        }
        catch (Exception error)
        {
            errors.Add($"item: 0x{error.HResult:X8} {error.Message}");
            return new DiagnosticDevice(id, index, null, null, null, null, null, null, null, [], errors);
        }

        T? Read<T>(string property, Func<T> read)
        {
            try
            {
                return read();
            }
            catch (Exception error)
            {
                errors.Add($"{property}: 0x{error.HResult:X8} {error.Message}");
                return default;
            }
        }

        try
        {
            var name = Read("Name", reader.ReadName);
            var type = Read<uint?>("Type", () => reader.ReadType());
            var leds = Read<int?>("Lights", () => reader.ReadLedCount());
            var width = Read<uint?>("Width", () => reader.ReadWidth());
            var height = Read<uint?>("Height", () => reader.ReadHeight());

            return new DiagnosticDevice(
                id,
                index,
                name,
                type is null ? null : TypeName(type.Value),
                type is null ? null : $"0x{type.Value:X}",
                leds,
                width,
                height,
                ZoneCount: null,
                ["IAuraSyncDevice"],
                errors);
        }
        finally
        {
            Dispose(reader, "disposeDevice");
        }
    }

    private void Dispose(IDisposable resource, string stage)
    {
        try
        {
            resource.Dispose();
        }
        catch (Exception error)
        {
            AddError(stage, error);
        }
    }

    private static string TypeName(uint code) => code switch
    {
        0x10000 => "motherboard",
        0x11000 => "ledStrip",
        0x20000 => "gpu",
        0x70000 => "dram",
        0xD1000 => "waterCooler",
        _ => "other",
    };

    private static string GetOutcome(DiagnosticReport r)
    {
        if (r.ReleaseControl.Status == "failed")
        {
            return "releaseFailed";
        }

        if (r.Preflight.Status != "ok")
        {
            return "preflightFailed";
        }

        if (r.ComActivation.Status != "ok")
        {
            return "comActivationFailed";
        }

        if (r.ReleaseInterface.Status != "ok")
        {
            return "releaseUnavailable";
        }

        if (r.SwitchMode.Status != "ok")
        {
            return "switchModeFailed";
        }

        if (r.Enumerate.Status != "ok")
        {
            return "enumerateFailed";
        }

        return r.DeviceCount == 0 ? "empty" : "devicesFound";
    }
}
