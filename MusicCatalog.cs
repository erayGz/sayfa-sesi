using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

static partial class MusicCatalog
{
    private const string PublicDomain = "https://creativecommons.org/publicdomain/mark/1.0/";
    private const string Attribution3 = "https://creativecommons.org/licenses/by/3.0/";
    private const string Attribution4 = "https://creativecommons.org/licenses/by/4.0/";
    private const string Incompetech = "https://www.incompetech.com/music/royalty-free/";

    public static IReadOnlyList<MusicTrack> All { get; } =
    [
        Commons("gymnopedie", "Gymnopédie No. 1", "Erik Satie · Kevin MacLeod", "Gymnopedie_No._1_(ISRC_USUAN1100787).mp3",
            "CC BY 3.0", Attribution3, "piano", "Solo piyano", "low", ["calm", "melancholy"]),
        Commons("clair", "Clair de lune", "Claude Debussy", "Clair_de_Lune_by_Claude_Debussy_(1905,_piano_solo).opus",
            "Kamu malı", PublicDomain, "piano", "Solo piyano", "low", ["melancholy", "calm"]),
        Commons("moonlight", "Moonlight Sonata", "Ludwig van Beethoven · Schwarzer Stern", "Sonate_Clair_de_lune.ogg",
            "Kamu malı", PublicDomain, "piano", "Solo piyano", "low", ["tense", "melancholy", "mystery"]),
        Commons("gnossienne", "Gnossienne No. 1", "Erik Satie · La Pianista", "Satie_-_Gnossienne_1.ogg",
            "CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/", "piano", "Solo piyano", "low", ["mystery", "melancholy"],
            "https://upload.wikimedia.org/wikipedia/commons/transcoded/9/91/Satie_-_Gnossienne_1.ogg/Satie_-_Gnossienne_1.ogg.mp3"),
        Commons("chopin-nocturne", "Nocturne Op. 9 No. 2", "Frédéric Chopin · Musopen", "Nocturne_Op._9_no._2_in_E_flat_major.mp3",
            "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/", "piano", "Solo piyano", "low", ["melancholy", "calm"],
            "https://archive.org/download/musopen-chopin/Nocturne%20Op.%209%20no.%202%20in%20E%20flat%20major.mp3"),
        Commons("bach-prelude", "Prelude in C Major (BWV 846)", "J. S. Bach · Kevin MacLeod", "Kevin_MacLeod_-_J_S_Bach_Prelude_in_C_-_BWV_846.ogg",
            "CC BY 3.0", Attribution3, "piano", "Solo piyano", "low", ["calm", "hopeful"],
            Incompetech + "mp3-royaltyfree/Prelude%20in%20C%20-%20BWV%20846.mp3"),
        MacLeod("bliss", "Almost Bliss", "USUAN1900015", "guitar", "Gitar ve vurmalılar", "low", ["calm", "hopeful"]),
        MacLeod("enchanted", "Enchanted Journey", "USUAN1100799", "harp", "Solo arp", "low", ["hopeful", "calm", "mystery"]),
        MacLeod("air-prelude", "Air Prelude", "USUAN1100337", "wind", "Flüt ve synth", "low", ["mystery", "calm"]),
        MacLeod("dreamy", "Dreamy Flashback", "USUAN1100532", "piano", "Piyano dokusu", "low", ["melancholy", "calm"]),
        MacLeod("evening-harp", "Evening Fall (Harp)", "USUAN1100236", "harp", "Arp", "low", ["melancholy", "calm", "mystery"], "Evening Fall - Harp"),
        MacLeod("eternal-hope", "Eternal Hope", "USUAN1100238", "strings", "Piyano ve yaylılar", "medium", ["hopeful", "calm"]),
        MacLeod("darkest-child", "Darkest Child", "USUAN1100783", "strings", "Çello, kontrbas ve arp", "medium", ["tense", "mystery"]),
        MacLeod("lightless-dawn", "Lightless Dawn", "USUAN1100655", "ambient", "Karanlık ambiyans", "low", ["tense", "mystery"]),
        MacLeod("long-note", "Long Note Two", "USUAN1100420", "ambient", "Sürekli ses dokusu", "low", ["mystery", "tense"]),
        MacLeod("eastern-thought", "Eastern Thought", "USUAN1100682", "percussion", "Vurmalılar ve dokulu eşlik", "medium", ["mystery", "action"]),
        MacLeod("exotic-battle", "Exotic Battle", "USUAN1100451", "percussion", "Ritmik vurmalılar", "high", ["action", "tense"]),
        MacLeod("mountain-king", "Hall of the Mountain King", "USUAN1200072", "orchestra", "Orkestra ve giderek yükselen ritim", "high", ["action", "tense"])
    ];

    private static MusicTrack Commons(string id, string title, string artist, string file, string license, string licenseUrl,
        string instrument, string instrumentLabel, string energy, string[] moods, string? audioUrl = null)
    {
        var hash = Convert.ToHexStringLower(System.Security.Cryptography.MD5.HashData(Encoding.UTF8.GetBytes(file)));
        var encoded = Uri.EscapeDataString(file);
        var url = $"https://upload.wikimedia.org/wikipedia/commons/{hash[0]}/{hash[..2]}/{encoded}";
        if (file.EndsWith(".ogg", StringComparison.Ordinal))
            url += "?utm_campaign=index&utm_content=original&utm_source=commons.wikimedia.org";
        return new(id, title, artist, audioUrl ?? url, $"https://commons.wikimedia.org/wiki/File:{encoded}", license, licenseUrl,
            instrument, instrumentLabel, energy, moods);
    }

    private static MusicTrack MacLeod(string id, string title, string isrc, string instrument, string instrumentLabel,
        string energy, string[] moods, string? file = null) =>
        new(id, title, "Kevin MacLeod", Incompetech + "mp3-royaltyfree/" + Uri.EscapeDataString(file ?? title) + ".mp3",
            Incompetech + "index.html?isrc=" + isrc, "CC BY 4.0", Attribution4, instrument, instrumentLabel, energy, moods, true);

    private static readonly (string Id, string[] Names)[] AlternateTitles =
    [
        ("moonlight", ["moonlight sonata", "ay isigi sonati"]),
        ("gymnopedie", ["gymnopedie no1", "gymnopedie 1"]),
        ("gnossienne", ["gnossienne 1"]),
        ("bach-prelude", ["bwv 846", "prelude in c major"]),
        ("chopin-nocturne", ["nocturne op 9 no 2", "nocturne op 9 no2"])
    ];

    public static bool Exists(string? id) => All.Any(track => track.Id == id);

    private static readonly string[] MusicWords =
        ["kevin macleod", "muzik", "sarki", "sarkisi", "plak", "kaydi", "caliyordu", "caldi", "calmaya", "ezgi", "beste",
            "song", "recording", "played", "playing", "soundtrack", "melody", "hummed"];

    public static bool HasNamedMusic(string page, string title)
    {
        var name = Normalize(title);
        return name.Length >= 3 && HasMusicContext(Normalize(page), name);
    }

    public static bool IsKnownTitle(string title)
    {
        var key = Normalize(title);
        return All.Any(track => Normalize(track.Title) == key) || AlternateTitles.Any(alias => alias.Names.Contains(key));
    }

    public static IEnumerable<string> MentionedTracks(string content)
    {
        var text = Normalize(content);
        var beethoven = Contains(text, "beethoven") && !Contains(text, "debussy") && Contains(text, "clair de lune");
        if (beethoven) yield return "moonlight";
        foreach (var track in All)
        {
            if (beethoven && track.Id is "clair" or "moonlight") continue;
            var name = Normalize(track.Title);
            if ((track.NeedsMusicContext ? HasMusicContext(text, name) : Contains(text, name)) ||
                AlternateTitles.Any(alias => alias.Id == track.Id && alias.Names.Any(name => Contains(text, name))))
                yield return track.Id;
        }
    }

    private static bool HasMusicContext(string text, string title)
    {
        var padded = " " + text + " ";
        var needle = " " + title + " ";
        for (var index = padded.IndexOf(needle, StringComparison.Ordinal); index >= 0;
            index = padded.IndexOf(needle, index + needle.Length - 1, StringComparison.Ordinal))
        {
            var left = Math.Max(0, index - 95);
            var right = Math.Min(padded.Length, index + needle.Length + 95);
            if (MusicWords.Any(word => Contains(padded[left..right], word))) return true;
        }
        return false;
    }

    public static IEnumerable<MusicTrack> Recommend(string mood, string energy, string? preferredMood,
        string? preferredInstrument, HashSet<string> recent) =>
        All.OrderByDescending(track =>
            (track.Moods[0] == mood ? 10 : track.Moods.Contains(mood) ? 7 : 0) +
            (preferredMood is not null && track.Moods.Contains(preferredMood) ? 4 : 0) +
            (track.Instrument == preferredInstrument ? 6 : 0) +
            (track.Energy == energy ? 3 : 0) -
            (recent.Contains(track.Id) ? 6 : 0));

    public static string EnergyLabel(string energy) => energy switch
    {
        "high" => "Yüksek enerji", "medium" => "Orta enerji", _ => "Düşük enerji"
    };

    public static string? PreferredInstrument(string style)
    {
        var normalized = Normalize(style);
        if (Contains(normalized, "piyano") || Contains(normalized, "piano")) return "piano";
        if (Contains(normalized, "yayli") || Contains(normalized, "yaylilar") || Contains(normalized, "strings")) return "strings";
        if (Contains(normalized, "arp") || Contains(normalized, "harp")) return "harp";
        if (Contains(normalized, "gitar") || Contains(normalized, "guitar")) return "guitar";
        if (Contains(normalized, "ambient") || Contains(normalized, "ambiyans")) return "ambient";
        if (Contains(normalized, "orkestra") || Contains(normalized, "orchestral")) return "orchestra";
        return null;
    }

    public static string Normalize(string value)
    {
        var decomposed = value.ToLowerInvariant().Replace('ı', 'i').Normalize(NormalizationForm.FormD);
        var plain = string.Concat(decomposed.Where(character => CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark));
        return Separators().Replace(plain, " ").Trim();
    }

    public static bool Contains(string normalized, string term) =>
        (" " + normalized + " ").Contains(" " + term + " ", StringComparison.Ordinal);

    [GeneratedRegex(@"[^\p{L}\p{N}]+")]
    private static partial Regex Separators();
}

sealed record MusicTrack(string Id, string Title, string Artist, string AudioUrl, string SourceUrl, string License, string LicenseUrl,
    string Instrument, string InstrumentLabel, string Energy, string[] Moods, bool NeedsMusicContext = false);
