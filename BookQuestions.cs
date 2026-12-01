using System.Text.RegularExpressions;

static partial class BookQuestions
{
    public const int MaxQuestionLength = 300;
    public const int MaxPages = 8;
    private const int PassageLimit = 540;
    private const int SourceLimit = 8;

    private static readonly HashSet<string> StopWords = new(StringComparer.Ordinal)
    {
        "acikla", "aciklar", "aciklayabilir", "anlat", "anlatir", "anlatabilir", "bir", "bu", "demek", "gore",
        "hangi", "ile", "icin", "ilgili", "kitap", "kitapta", "konusu", "lutfen", "mi", "mu", "midir", "misin", "musun",
        "misiniz", "musunuz", "ne", "neden", "nedir", "nerede", "nasil", "neler", "oldugu", "olarak", "sayfa",
        "sayfada", "tanimla", "tanimi", "ve", "veya", "the", "what", "why", "how", "which", "about", "does", "can",
        "could", "is", "are", "was", "for", "from", "with", "and", "this", "that", "please", "explain", "define",
        "an", "of", "by", "to", "do", "it", "me", "temelde", "istiyor", "soru", "soruyu",
        "sorular", "sorulari", "sorularin", "sorusu", "olcuyor", "test"
    };

    private static readonly HashSet<string> Endings = new(StringComparer.Ordinal)
    {
        "a", "e", "i", "u", "yi", "yu", "ya", "ye", "da", "de", "ta", "te", "dan", "den", "tan", "ten",
        "in", "un", "nin", "nun", "na", "ne", "si", "su", "lar", "ler", "lari", "leri", "s", "es",
        "dir", "dur", "tir", "tur", "sidir", "sudur", "sina", "sine", "sini", "sunu", "sinin", "sunun"
    };

    public static SourcePassage[] SelectSources(string[] pages, int start, int end, string question, CancellationToken cancellation)
    {
        var terms = Words(question).Where(word => !StopWords.Contains(word)).Distinct().ToArray();
        var candidates = new List<(SourcePassage Source, int Offset, int Score)>();
        for (var page = start; page <= end; page++)
        {
            cancellation.ThrowIfCancellationRequested();
            var text = Whitespace().Replace(pages[page - 1], " ").Trim();
            foreach (var (excerpt, offset) in Windows(text))
            {
                if (!excerpt.Any(char.IsLetter)) continue;
                candidates.Add((new(page, excerpt), offset, Score(excerpt, terms)));
            }
        }

        var ranked = candidates.OrderByDescending(item => item.Score).ToArray();
        return ranked.Where(item => item.Score > 0).Take(4)
            .Concat(ranked.DistinctBy(item => item.Source.Page))
            .Concat(ranked)
            .DistinctBy(item => (item.Source.Page, item.Offset)).Take(SourceLimit)
            .OrderBy(item => item.Source.Page).ThenBy(item => item.Offset)
            .Select(item => item.Source).ToArray();
    }

    private static int Score(string text, string[] terms)
    {
        var normalized = Normalize(text);
        var words = normalized.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var exact = words.ToHashSet(StringComparer.Ordinal);
        var score = 0;
        foreach (var term in terms)
        {
            if (exact.Contains(term)) score += 4;
            else if (words.Any(word => SameRoot(word, term))) score += 2;
        }
        if (score > 0 && terms.Length > 1 && MusicCatalog.Contains(normalized, string.Join(" ", terms))) score += 3;
        return score;
    }

    private static string Normalize(string value) =>
        MusicCatalog.Normalize(TechnicalNames().Replace(value, match => match.Value.ToLowerInvariant() switch
        {
            "c#" => "csharp", "c++" => "cplusplus", _ => "dotnet"
        }));

    private static IEnumerable<string> Words(string value) =>
        Normalize(value).Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(word => word.Length > 1 || word.All(char.IsDigit));

    private static bool SameRoot(string left, string right)
    {
        if (left == right) return true;
        var (shorter, longer) = left.Length < right.Length ? (left, right) : (right, left);
        if (shorter.Length < 4 || !Endings.Contains(longer[shorter.Length..])) return false;
        if (longer.StartsWith(shorter, StringComparison.Ordinal)) return true;
        return (shorter[^1], longer[shorter.Length - 1]) is ('k', 'g') or ('p', 'b') or ('t', 'd') &&
            longer.AsSpan(0, shorter.Length - 1).SequenceEqual(shorter.AsSpan(0, shorter.Length - 1));
    }

    private static IEnumerable<(string Text, int Offset)> Windows(string text)
    {
        for (var start = 0; start < text.Length;)
        {
            var end = Math.Min(start + PassageLimit, text.Length);
            if (end < text.Length)
            {
                var boundary = text.LastIndexOf(' ', end, end - start);
                if (boundary > start + PassageLimit / 2) end = boundary;
            }
            yield return (text[start..end].Trim(), start);
            if (end == text.Length) yield break;
            var overlap = end - 125;
            var nextBoundary = text.IndexOf(' ', overlap, end - overlap);
            start = nextBoundary >= 0 ? nextBoundary + 1 : overlap;
        }
    }

    [GeneratedRegex(@"\s+")] private static partial Regex Whitespace();
    [GeneratedRegex(@"(?<![\p{L}\p{N}])(?:c\#|c\+\+|\.net)(?![\p{L}\p{N}])", RegexOptions.IgnoreCase)]
    private static partial Regex TechnicalNames();
}
