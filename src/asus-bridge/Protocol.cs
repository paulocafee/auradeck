using System.Text.Json;
using System.Text.Json.Serialization;

namespace AuraDeck.AsusBridge;

public sealed record BridgeRequest(string? Id, string? Method, string? Token = null);

public sealed record BridgeError(string Code, string Message);

public sealed record BridgeResponse(string? Id, bool Ok, object? Result = null, BridgeError? Error = null);

public sealed record SdkStatus(bool Installed, string? Version, string? LibraryPath);

public sealed record ServiceStatus(string Name, string State);

public sealed record EnumerationStatus(string State, string Reason);

public sealed record BridgeStatus(
    string BridgeVersion,
    SdkStatus Sdk,
    ServiceStatus Service,
    string Com,
    bool ControlAcquired,
    EnumerationStatus Enumeration,
    int? DeviceCount,
    IReadOnlyList<ServiceStatus> Services);

public sealed record AuraDevice(
    string Id,
    string? Name,
    string Type,
    int LedCount,
    IReadOnlyList<string> Capabilities,
    string State);

public sealed record DiscoveryResult(string State, string Reason, IReadOnlyList<AuraDevice> Devices);

public sealed record DeviceType(string Type, int Code);

public sealed record Capabilities(
    IReadOnlyList<string> Methods,
    IReadOnlyList<DeviceType> DeviceTypes,
    bool CanEnumerate,
    bool CanControlLighting);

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
