using System.Globalization;
using System.Text.RegularExpressions;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

static partial class PdfReadingText
{
    private static readonly CultureInfo Turkish = CultureInfo.GetCultureInfo("tr-TR");

    public static string Extract(Page page) => RepairInitial(ContentOrderTextExtractor.GetText(page).Trim(), page);

    public static void RepairSavedInitials(string[] pages, int start, int end, Func<byte[]?> loadPdf,
        CancellationToken cancellation)
    {
        var candidates = Enumerable.Range(start, end - start + 1)
            .Where(page => SeparatedInitial().IsMatch(pages[page - 1])).ToArray();
        if (candidates.Length == 0 || loadPdf() is not { } pdf) return;

        try
        {
            using var document = PdfDocument.Open(pdf);
            foreach (var number in candidates)
            {
                cancellation.ThrowIfCancellationRequested();
                pages[number - 1] = RepairInitial(pages[number - 1], document.GetPage(number));
            }
        }
        catch (Exception exception) when (exception is not (OperationCanceledException or OutOfMemoryException))
        {
            // Text already saved with the book remains usable when its layout cannot be re-read.
        }
    }

    public static string Reflow(string text) => LineWrap().Replace(text.Replace("\u00AD", ""), "$1$2");

    public static string ModelOpening(string text) => CapitalsAtOpening().Replace(text,
        match => match.Value[..1] + match.Value[1..].ToLower(Turkish));

    private static string RepairInitial(string text, Page page)
    {
        var match = SeparatedInitial().Match(text);
        if (!match.Success) return text;

        var initial = match.Groups["initial"];
        var rest = match.Groups["rest"];
        var letters = page.Letters.Where(letter => !string.IsNullOrWhiteSpace(letter.Value)).Take(32).ToArray();
        for (var index = 0; index + 2 < letters.Length; index++)
        {
            var first = letters[index];
            var next = letters[index + 1];
            if (first.Value != initial.Value || next.Value != rest.Value[..1] || letters[index + 2].Value != rest.Value[1..2])
                continue;

            var large = first.BoundingBox;
            var normal = next.BoundingBox;
            var height = normal.Height;
            var gap = normal.Left - large.Right;
            var baseline = next.StartBaseLine.Y;
            if (height > 0 && large.Height >= height * 1.65 && gap >= -height && gap <= height * 1.5 &&
                baseline >= large.Bottom - height && baseline <= large.Top + height / 2)
            {
                var separator = initial.Index + initial.Length;
                return text.Remove(separator, rest.Index - separator);
            }
        }
        return text;
    }

    [GeneratedRegex(@"\A(?:[\p{Z}\s]*\d{1,4}[ \t]*\r?\n)?\s*(?<initial>\p{Lu})\s+(?<rest>\p{Lu}{3,})(?!\p{L})")]
    private static partial Regex SeparatedInitial();

    [GeneratedRegex(@"(?<!\p{L})(\p{L}{2,})[-\u2010][ \t]*\r?\n[ \t]*(\p{Ll}{2,})")]
    private static partial Regex LineWrap();

    [GeneratedRegex(@"\A\p{Lu}{4,}(?=[,;:]?\s+\p{Ll})")]
    private static partial Regex CapitalsAtOpening();
}
