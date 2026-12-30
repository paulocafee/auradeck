namespace AuraDeck.AsusBridge;

public sealed record StepResult(string Status, string? HResult = null, string? Message = null)
{
    public static readonly StepResult NotRun = new("notRun");

    public static readonly StepResult Ok = new("ok");

    public static StepResult Failed(Exception error) => new("failed", $"0x{error.HResult:X8}", error.Message);

    public static StepResult Failed(string message) => new("failed", Message: message);
}

public sealed record DiagnosticDevice(
    string Id,
    int Index,
    string? Name,
    string? Type,
    string? TypeCode,
    int? LedCount,
    uint? Width,
    uint? Height,
    int? ZoneCount,
    IReadOnlyList<string> Interfaces,
    IReadOnlyList<string> Errors);

public sealed record DiagnosticReport
{
    public string State { get; init; } = "idle";

    public string Outcome { get; init; } = "notRun";

    public DateTimeOffset? StartedAt { get; init; }

    public DateTimeOffset? FinishedAt { get; init; }

    public long? DurationMs { get; init; }

    public string? AuraDeckVersion { get; init; }

    public SdkStatus? Sdk { get; init; }

    public IReadOnlyList<ServiceStatus> Services { get; init; } = [];

    public string Apartment { get; init; } = "MTA";

    public StepResult Preflight { get; init; } = StepResult.NotRun;

    public StepResult ComActivation { get; init; } = StepResult.NotRun;

    public StepResult ReleaseInterface { get; init; } = StepResult.NotRun;

    public StepResult SwitchMode { get; init; } = StepResult.NotRun;

    public StepResult Enumerate { get; init; } = StepResult.NotRun;

    public int? DeviceCount { get; init; }

    public IReadOnlyList<DiagnosticDevice> Devices { get; init; } = [];

    public StepResult ReleaseControl { get; init; } = StepResult.NotRun;

    public IReadOnlyList<string> Errors { get; init; } = [];

    public bool ColorWritesRequested { get; init; }

    public string? ReportFile { get; init; }
}
