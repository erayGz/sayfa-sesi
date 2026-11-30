using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;

static partial class YouTubeLink
{
    private const int MaximumSeconds = 86400;

    public static bool TryParse(string? value, int? start, out YouTubeVideo video)
    {
        video = default;
        if (value is null || value.Length > 1000 || !Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri) ||
            uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || uri.UserInfo.Length != 0)
            return false;

        var query = QueryHelpers.ParseQuery(uri.Query);
        var parts = uri.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var id = uri.IdnHost.ToLowerInvariant() switch
        {
            "youtu.be" when parts.Length == 1 => parts[0],
            "youtube.com" or "www.youtube.com" or "m.youtube.com" or "music.youtube.com" =>
                parts switch
                {
                    ["watch"] => query.TryGetValue("v", out var values) && values.Count == 1 ? values.ToString() : "",
                    ["shorts" or "live" or "embed", var segment] => segment,
                    _ => ""
                },
            _ => ""
        };
        if (!VideoId().IsMatch(id) || start is < 0 or > MaximumSeconds) return false;

        if (start is null && (query.TryGetValue("t", out var time) || query.TryGetValue("start", out time)))
        {
            if (time.Count > 1 || (time.Count == 1 && !TryTime(time.ToString(), out start))) return false;
        }

        video = new(id, start);
        return true;
    }

    private static bool TryTime(string value, out int? seconds)
    {
        seconds = null;
        if (int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var absolute))
        {
            seconds = absolute;
            return absolute is >= 0 and <= MaximumSeconds;
        }

        var match = FormattedTime().Match(value);
        if (!match.Success || value.Length == 0) return false;
        static int Part(Group group) => group.Success ? int.Parse(group.Value, CultureInfo.InvariantCulture) : 0;
        var total = Part(match.Groups[1]) * 3600 + Part(match.Groups[2]) * 60 + Part(match.Groups[3]);
        if (total > MaximumSeconds) return false;
        seconds = total;
        return true;
    }

    [GeneratedRegex(@"\A[A-Za-z0-9_-]{11}\z")]
    private static partial Regex VideoId();

    [GeneratedRegex(@"\A(?:([0-9]{1,2})h)?(?:([0-9]{1,4})m)?(?:([0-9]{1,5})s)?\z")]
    private static partial Regex FormattedTime();
}

readonly record struct YouTubeVideo(string VideoId, int? StartSeconds);
