namespace AuraDeck.AsusBridge;

/// <summary>
/// Answers the protocol. The bridge only reports service states; it has no path to the Aura SDK.
/// </summary>
public sealed class BridgeService(IAsusEnvironment environment)
{
    private static readonly string Version = typeof(BridgeService).Assembly.GetName().Version!.ToString(3);

    public BridgeResponse Handle(string line)
    {
        var request = Protocol.Parse(line);
        if (request?.Id is null || request.Method is null)
        {
            return Failure(request?.Id, "invalidRequest", "Expected a JSON object with string 'id' and 'method'.");
        }

        if (request.Method != "getStatus")
        {
            return Failure(request.Id, "unknownMethod", "Unsupported method.");
        }

        try
        {
            return new BridgeResponse(request.Id, true, new BridgeStatus(Version, environment.GetServices()));
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            return Failure(request.Id, "internalError", "Unable to query the ASUS services.");
        }
    }

    private static BridgeResponse Failure(string? id, string code, string message) =>
        new(id, false, Error: new BridgeError(code, message));
}
