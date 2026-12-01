using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

sealed class LocalBookModel(IHttpClientFactory clients, IConfiguration config, ILogger<LocalBookModel> logger) : IDisposable
{
    private readonly SemaphoreSlim capacity = new(1, 1);
    public const string ClientName = "local-book-model";

    public async Task<ModelReply<T>> Generate<T>(string instructions, string prompt, JsonElement format, int maxTokens,
        CancellationToken cancellation, string? modelName = null, double temperature = 0.1) where T : class
    {
        if (!capacity.Wait(0, cancellation)) return new("busy");
        try
        {
            using var client = clients.CreateClient(ClientName);
            var options = new Dictionary<string, object> { ["temperature"] = temperature, ["num_ctx"] = 4096, ["num_predict"] = maxTokens };
            if (config.GetValue<int?>("Books:GpuLayers") is int gpuLayers) options["num_gpu"] = gpuLayers;
            using var response = await client.PostAsJsonAsync("/api/generate", new
            {
                model = modelName ?? config["Books:Model"] ?? "qwen2.5:1.5b",
                system = instructions, prompt, format, stream = false, think = false, options
            }, cancellation);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogInformation("Ollama returned HTTP {Status}.", (int)response.StatusCode);
                return new(response.StatusCode switch
                {
                    HttpStatusCode.NotFound => "model-missing",
                    HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable => "busy",
                    _ => "model-error"
                });
            }

            var payload = await response.Content.ReadFromJsonAsync<OllamaReply>(cancellationToken: cancellation);
            if (payload is not { Response: { Length: > 0 } json } || payload.DoneReason == "length")
                return new("invalid-response");
            var result = JsonSerializer.Deserialize<T>(json, JsonSerializerOptions.Web);
            return result is null ? new("invalid-response") : new("ready", result);
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            return new("timeout");
        }
        catch (HttpRequestException exception) when (!cancellation.IsCancellationRequested)
        {
            logger.LogInformation("Ollama connection failed ({Error}).", exception.HttpRequestError);
            return new("unavailable");
        }
        catch (JsonException)
        {
            return new("invalid-response");
        }
        finally
        {
            capacity.Release();
        }
    }

    public void Dispose() => capacity.Dispose();
    private sealed record OllamaReply(string? Response,
        [property: System.Text.Json.Serialization.JsonPropertyName("done_reason")] string? DoneReason);
}

sealed record ModelReply<T>(string Status, T? Result = null) where T : class;
