namespace AuraDeck.AsusBridge;

/// <summary>
/// Answers the protocol. Only diagnosticEnumerate, with a confirmation token, reaches the Aura SDK.
/// </summary>
public sealed class BridgeService(IAsusEnvironment environment, DiagnosticRunner diagnostic)
{
    private const string BlockedReason =
        "The documented Aura SDK sequence requires SwitchMode (LED control acquisition) before Enumerate.";

    private static readonly Capabilities SupportedCapabilities = new(
        ["getStatus", "discoverDevices", "getCapabilities", "prepareDiagnostic", "diagnosticEnumerate", "getDiagnosticReport"],
        [
            new("motherboard", 0x10000),
            new("ledStrip", 0x11000),
            new("gpu", 0x20000),
            new("dram", 0x70000),
            new("waterCooler", 0xD1000),
        ],
        CanEnumerate: false,
        CanControlLighting: false);

    public BridgeResponse Handle(string line)
    {
        var request = Protocol.Parse(line);
        if (request?.Id is null || request.Method is null)
        {
            return Failure(request?.Id, "invalidRequest", "Expected a JSON object with string 'id' and 'method'.");
        }

        try
        {
            return request.Method switch
            {
                "getStatus" => Success(request.Id, GetStatus()),
                "discoverDevices" => Success(request.Id, DiscoverDevices()),
                "getCapabilities" => Success(request.Id, SupportedCapabilities),
                "prepareDiagnostic" => Success(request.Id, diagnostic.Prepare()),
                "diagnosticEnumerate" => StartDiagnostic(request.Id, request.Token),
                "getDiagnosticReport" => Success(request.Id, diagnostic.GetReport()),
                _ => Failure(request.Id, "unknownMethod", "Unsupported method."),
            };
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            return Failure(request.Id, "internalError", "Unable to inspect the ASUS environment.");
        }
    }

    private BridgeStatus GetStatus()
    {
        var sdk = environment.GetSdk();
        var service = environment.GetLightingService();

        return new BridgeStatus(
            typeof(BridgeService).Assembly.GetName().Version!.ToString(3),
            sdk,
            service,
            Com: diagnostic.ComActivated ? "activated" : "notActivated",
            diagnostic.ControlAcquired,
            GetEnumeration(sdk, service),
            diagnostic.GetReport().DeviceCount,
            environment.GetServices());
    }

    private BridgeResponse StartDiagnostic(string id, string? token)
    {
        var refusal = diagnostic.TryStart(token);
        return refusal is null
            ? Success(id, diagnostic.GetReport())
            : Failure(id, refusal, refusal == "diagnosticBusy"
                ? "A diagnostic is already running."
                : "A valid confirmation token from prepareDiagnostic is required.");
    }

    private DiscoveryResult DiscoverDevices()
    {
        var enumeration = GetEnumeration(environment.GetSdk(), environment.GetLightingService());
        return new DiscoveryResult(enumeration.State, enumeration.Reason, []);
    }

    private static EnumerationStatus GetEnumeration(SdkStatus sdk, ServiceStatus service)
    {
        if (!sdk.Installed)
        {
            return new EnumerationStatus("sdkUnavailable", "Aura SDK COM library is not registered or is missing.");
        }

        return service.State == "running"
            ? new EnumerationStatus("blocked", BlockedReason)
            : new EnumerationStatus("serviceUnavailable", $"{service.Name} is {service.State}.");
    }

    private static BridgeResponse Success(string id, object result) => new(id, true, result);

    private static BridgeResponse Failure(string? id, string code, string message) =>
        new(id, false, Error: new BridgeError(code, message));
}
