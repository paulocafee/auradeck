using System.Text.Json;
using System.Text.Json.Serialization;

namespace AuraDeck.AsusBridge;

public sealed record BridgeRequest(string? Id, string? Method);

public sealed record BridgeError(string Code, string Message);

public sealed record BridgeResponse(string? Id, bool Ok, object? Result = null, BridgeError? Error = null);

public sealed record ServiceStatus(string Name, string State, int? Pid = null);

public sealed record BridgeStatus(string BridgeVersion, IReadOnlyList<ServiceStatus> Services);

public static class Protocol
{
    public const string DefaultPipeName = "auradeck.aura-bridge";

    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static string Serialize(BridgeResponse response) => JsonSerializer.Serialize(response, Options);

    public static BridgeRequest? Parse(string line)
    {
        try
        {
            return JsonSerializer.Deserialize<BridgeRequest>(line, Options);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
