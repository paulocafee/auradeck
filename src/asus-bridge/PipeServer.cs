using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;

namespace AuraDeck.AsusBridge;

public sealed class PipeServer(string pipeName, BridgeService service, TimeSpan idleTimeout)
{
    public const int MaxRequestBytes = 4096;
    private const int MaxClients = 4;

    /// <summary>
    /// Grants access to the current user only and rejects connections arriving over the network.
    /// </summary>
    public static PipeSecurity CreateSecurity()
    {
        using var identity = WindowsIdentity.GetCurrent();
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        security.AddAccessRule(new PipeAccessRule(
            new SecurityIdentifier(WellKnownSidType.NetworkSid, null),
            PipeAccessRights.FullControl,
            AccessControlType.Deny));
        security.AddAccessRule(new PipeAccessRule(identity.User!, PipeAccessRights.FullControl, AccessControlType.Allow));
        return security;
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        var slots = new SemaphoreSlim(MaxClients);
        var options = PipeOptions.Asynchronous | PipeOptions.FirstPipeInstance;

        while (true)
        {
            await slots.WaitAsync(cancellationToken);
            var pipe = NamedPipeServerStreamAcl.Create(
                pipeName,
                PipeDirection.InOut,
                NamedPipeServerStream.MaxAllowedServerInstances,
                PipeTransmissionMode.Byte,
                options,
                inBufferSize: 0,
                outBufferSize: 0,
                CreateSecurity());
            options = PipeOptions.Asynchronous;

            try
            {
                await pipe.WaitForConnectionAsync(cancellationToken);
            }
            catch
            {
                await pipe.DisposeAsync();
                throw;
            }

            _ = ServeAsync(pipe, slots, cancellationToken);
        }
    }

    private async Task ServeAsync(NamedPipeServerStream pipe, SemaphoreSlim slots, CancellationToken cancellationToken)
    {
        try
        {
            await using (pipe)
            {
                var buffer = new byte[MaxRequestBytes];
                var length = 0;
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                timeout.CancelAfter(idleTimeout);

                while (length < buffer.Length)
                {
                    var read = await pipe.ReadAsync(buffer.AsMemory(length), timeout.Token);
                    if (read == 0)
                    {
                        return;
                    }

                    length += read;
                    int end;
                    while ((end = Array.IndexOf(buffer, (byte)'\n', 0, length)) >= 0)
                    {
                        var response = service.Handle(Encoding.UTF8.GetString(buffer, 0, end));
                        await pipe.WriteAsync(Encoding.UTF8.GetBytes(Protocol.Serialize(response) + "\n"), timeout.Token);
                        length -= end + 1;
                        Array.Copy(buffer, end + 1, buffer, 0, length);
                        timeout.CancelAfter(idleTimeout);
                    }
                }
            }
        }
        catch (Exception error) when (error is IOException or OperationCanceledException)
        {
            // The client went away or stayed idle; only its connection is dropped.
        }
        finally
        {
            slots.Release();
        }
    }
}
