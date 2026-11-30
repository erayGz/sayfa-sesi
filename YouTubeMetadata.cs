using System.Net.Http.Json;
using Microsoft.Extensions.Caching.Memory;

sealed class YouTubeMetadata(HttpClient client, IMemoryCache cache, ILogger<YouTubeMetadata> logger)
{
    public async Task<string?> GetTitle(string videoId, CancellationToken cancellation)
    {
        var key = "youtube-title:" + videoId;
        if (cache.TryGetValue(key, out string? title)) return title;

        var watch = "https://www.youtube.com/watch?v=" + videoId;
        try
        {
            using var response = await client.GetAsync("/oembed?format=json&url=" + Uri.EscapeDataString(watch), cancellation);
            if (response.IsSuccessStatusCode)
            {
                var data = await response.Content.ReadFromJsonAsync<VideoMetadata>(cancellationToken: cancellation);
                var value = data?.Title?.Trim();
                if (!string.IsNullOrWhiteSpace(value)) title = value[..Math.Min(180, value.Length)];
            }
            else logger.LogInformation("YouTube metadata returned {Status}.", response.StatusCode);
        }
        catch (Exception exception) when (!cancellation.IsCancellationRequested &&
            exception is HttpRequestException or System.Text.Json.JsonException or OperationCanceledException)
        {
            logger.LogInformation("YouTube title unavailable ({ErrorType}).", exception.GetType().Name);
        }

        cache.Set(key, title, title is null ? TimeSpan.FromMinutes(2) : TimeSpan.FromHours(6));
        return title;
    }

    private sealed record VideoMetadata(string? Title);
}
