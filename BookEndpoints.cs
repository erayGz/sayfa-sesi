using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

static class BookEndpoints
{
    public const int MaxPdfBytes = 24 * 1024 * 1024;

    public static void MapBookEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api");
        api.MapGet("/session", (ClaimsPrincipal user) => Results.Json(new { name = user.Identity?.Name }));
        api.MapPost("/register", Register).RequireRateLimiting("account");
        api.MapPost("/login", Login).RequireRateLimiting("account");
        var account = api.MapGroup("").RequireAuthorization();
        account.MapPost("/logout", async (HttpContext context) =>
        {
            await context.SignOutAsync();
            return Results.NoContent();
        });
        account.MapGet("/books", (ClaimsPrincipal user, BookStore store) => store.ListBooks(Owner(user)));
        account.MapGet("/books/trash", (ClaimsPrincipal user, BookStore store) => store.ListBooks(Owner(user), trash: true));
        account.MapPost("/books", Upload);
        account.MapPut("/books/{id:long}/trash", (long id, BookTrashRequest input, ClaimsPrincipal user, BookStore store) =>
            store.SetTrashed(Owner(user), id, input.Trashed) ? Results.NoContent() : Results.NotFound());
        account.MapPut("/books/{id:long}/progress", SaveProgress);
        account.MapGet("/books/{id:long}/notes/{page:int}", GetNote);
        account.MapPut("/books/{id:long}/notes/{page:int}", SaveNote);
        account.MapGet("/books/{id:long}/pdf", (long id, ClaimsPrincipal user, BookStore store) =>
        {
            var pdf = store.GetPdf(Owner(user), id);
            return pdf is null ? Results.NotFound() : Results.File(pdf, "application/pdf", enableRangeProcessing: true);
        });
        account.MapGet("/tracks", () => MusicCatalog.All);
        account.MapPost("/youtube/title", YouTubeTitle).RequireRateLimiting("youtube-metadata");
        account.MapGet("/books/{id:long}/playlists", (long id, ClaimsPrincipal user, BookStore store) =>
            store.GetBook(Owner(user), id) is null ? Results.NotFound() : Results.Ok(store.Playlists(Owner(user), id)));
        account.MapPost("/books/{id:long}/playlists", CreatePlaylist);
        account.MapPut("/books/{id:long}/playlists/{playlistId:long}", UpdatePlaylist);
        account.MapGet("/books/{id:long}/analysis", (long id, ClaimsPrincipal user, BookStore store) =>
            store.GetBook(Owner(user), id) is null ? Results.NotFound() : Results.Json(store.GetAnalysis(Owner(user), id)));
        account.MapGet("/books/{id:long}/mentions", (long id, ClaimsPrincipal user, BookStore store) =>
        {
            var pages = store.GetPages(Owner(user), id);
            if (pages is null) return Results.NotFound();
            var cues = new List<TrackCue>();
            for (var index = 0; index < pages.Length; index++)
            {
                foreach (var track in MusicCatalog.MentionedTracks(pages[index]))
                    cues.Add(new(index + 1, track, "Metinde bu parçanın adı geçiyor."));
            }
            return Results.Ok(cues);
        });
        account.MapPost("/books/{id:long}/analysis", Analyze).RequireRateLimiting("analysis");
        account.MapPut("/books/{id:long}/active-playlist", (long id, SelectRequest selection, ClaimsPrincipal user, BookStore store) =>
            store.SelectPlaylist(Owner(user), id, selection.PlaylistId) ? Results.NoContent() : Results.NotFound());
        account.MapPut("/playlists/{id:long}/sharing", (long id, ShareRequest value, ClaimsPrincipal user, BookStore store) =>
            store.SharePlaylist(Owner(user), id, value.Shared) ? Results.NoContent() : Results.NotFound());
        account.MapDelete("/playlists/{id:long}", (long id, ClaimsPrincipal user, BookStore store) =>
            store.DeletePlaylist(Owner(user), id) ? Results.NoContent() : Results.NotFound());
    }

    private static long Owner(ClaimsPrincipal user) => long.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> Register(AccountRequest input, HttpContext context, BookStore store, IPasswordHasher<string> hasher)
    {
        var email = input.Email?.Trim().ToLowerInvariant() ?? "";
        var name = input.Name?.Trim() ?? "";
        if (name.Length is < 2 or > 60 || !ValidEmail(email) || input.Password is not { Length: >= 8 and <= 128 })
            return Error("Adını, geçerli bir e-posta ve en az 8 karakterli bir şifre gir.");

        var id = store.AddAccount(name, email, hasher.HashPassword(email, input.Password));
        if (id is null) return Results.Conflict(new { error = "Bu e-posta ile bir hesap var." });
        await SignIn(context, id.Value, name);
        return Results.Ok(new { name });
    }

    private static async Task<IResult> Login(AccountRequest input, HttpContext context, BookStore store, IPasswordHasher<string> hasher)
    {
        var email = input.Email?.Trim().ToLowerInvariant() ?? "";
        if (!ValidEmail(email) || input.Password is not { Length: >= 1 and <= 128 })
            return Error("E-posta ve şifreni kontrol et.");

        var account = store.FindAccount(email);
        if (account is null || hasher.VerifyHashedPassword(email, account.Hash, input.Password) == PasswordVerificationResult.Failed)
            return Results.Json(new { error = "E-posta veya şifre hatalı." }, statusCode: 401);
        await SignIn(context, account.Id, account.Name);
        return Results.Ok(new { name = account.Name });
    }

    private static bool ValidEmail(string email) =>
        email.Length <= 254 && MailAddress.TryCreate(email, out var address) && address.Address == email;

    private static Task SignIn(HttpContext context, long id, string name)
    {
        var identity = new ClaimsIdentity(new[]
        {
            new Claim(ClaimTypes.NameIdentifier, id.ToString()),
            new Claim(ClaimTypes.Name, name)
        }, CookieAuthenticationDefaults.AuthenticationScheme);
        return context.SignInAsync(new ClaimsPrincipal(identity), new AuthenticationProperties { IsPersistent = true });
    }

    private static async Task<IResult> Upload(HttpContext context, BookStore store, ILoggerFactory loggerFactory, CancellationToken cancellation)
    {
        if (!context.Request.HasFormContentType) return Error("Bir PDF dosyası seç.");
        IFormCollection form;
        try { form = await context.Request.ReadFormAsync(cancellation); }
        catch (InvalidDataException) { return Error("PDF boyutu en fazla 24 MB olabilir."); }

        var file = form.Files.GetFile("pdf");
        var kind = form["kind"].ToString();
        var title = form["title"].ToString().Trim();
        if (file is null || file.Length is < 5 or > MaxPdfBytes || title.Length is < 1 or > 120 ||
            kind is not ("manga" or "novel" or "technical"))
            return Error("Kitap adını, türünü ve en fazla 24 MB boyutunda bir PDF seç.");

        await using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, cancellation);
        var pdf = buffer.ToArray();
        if (!pdf.AsSpan(0, 5).SequenceEqual("%PDF-"u8)) return Error("Dosya bir PDF olarak okunamadı.");

        string[] pages;
        try
        {
            using var document = PdfDocument.Open(pdf);
            if (document.NumberOfPages is < 1 or > 1200) return Error("PDF 1 ile 1200 sayfa arasında olmalı.");
            pages = new string[document.NumberOfPages];
            foreach (var page in document.GetPages())
            {
                cancellation.ThrowIfCancellationRequested();
                var text = ContentOrderTextExtractor.GetText(page).Trim();
                pages[page.Number - 1] = text[..Math.Min(text.Length, 16000)];
            }
        }
        catch (Exception exception) when (exception is not (OperationCanceledException or OutOfMemoryException))
        {
            loggerFactory.CreateLogger("PdfImport").LogInformation("PDF import failed ({ErrorType}).", exception.GetType().Name);
            return Error("PDF açılamadı. Şifresiz ve geçerli bir PDF dene.");
        }

        var fingerprint = Convert.ToHexString(SHA256.HashData(pdf));
        var book = store.SaveBook(Owner(context.User), title, kind, fingerprint, pdf, pages);
        return book.Trashed
            ? Results.Conflict(new { error = "Bu PDF çöp kutusunda. Kitabı oradan geri yükle." })
            : Results.Ok(book);
    }

    private static IResult SaveProgress(long id, PageProgressRequest input, ClaimsPrincipal user, BookStore store)
    {
        var owner = Owner(user);
        var book = store.GetBook(owner, id);
        if (book is null) return Results.NotFound();
        if (input.Page < 1 || input.Page > book.PageCount) return Error("Geçerli bir sayfa numarası gir.");
        return store.SaveProgress(owner, id, input.Page) ? Results.NoContent() : Results.NotFound();
    }

    private static IResult GetNote(long id, int page, ClaimsPrincipal user, BookStore store)
    {
        var owner = Owner(user);
        var book = store.GetBook(owner, id);
        if (book is null || page < 1 || page > book.PageCount) return Results.NotFound();
        return Results.Ok(new { text = store.GetNote(owner, id, page) });
    }

    private static IResult SaveNote(long id, int page, PageNoteRequest input, ClaimsPrincipal user, BookStore store)
    {
        if (input.Text is null || input.Text.Length > 4000) return Error("Not en fazla 4.000 karakter olabilir.");
        return store.SaveNote(Owner(user), id, page, input.Text.Trim()) ? Results.NoContent() : Results.NotFound();
    }

    private static IResult CreatePlaylist(long id, PlaylistRequest input, ClaimsPrincipal user, BookStore store)
        => WritePlaylist(id, null, input, user, store);

    private static IResult UpdatePlaylist(long id, long playlistId, PlaylistRequest input, ClaimsPrincipal user, BookStore store)
        => WritePlaylist(id, playlistId, input, user, store);

    private static IResult WritePlaylist(long id, long? playlistId, PlaylistRequest input, ClaimsPrincipal user, BookStore store)
    {
        var owner = Owner(user);
        var book = store.GetBook(owner, id);
        if (book is null) return Results.NotFound();
        var name = input.Name?.Trim() ?? "";
        if (name.Length is < 1 or > 70 || input.Tracks is not { Length: >= 1 and <= 24 } ||
            input.Tracks.Any(cue => cue is null || cue.Page < 1 || cue.Page > book.PageCount))
            return Error("Listeye bir ad ve geçerli sayfa numaralarıyla bir veya daha fazla parça ekle.");

        var tracks = new List<TrackCue>();
        foreach (var cue in input.Tracks)
        {
            if (MusicCatalog.Exists(cue.TrackId) && string.IsNullOrWhiteSpace(cue.YouTubeUrl) && cue.StartSeconds is null &&
                string.IsNullOrWhiteSpace(cue.YouTubeLabel))
            {
                tracks.Add(new(cue.Page, cue.TrackId, "Okur seçimi"));
                continue;
            }
            if (string.IsNullOrEmpty(cue.TrackId) && YouTubeLink.TryParse(cue.YouTubeUrl, cue.StartSeconds, out var video) &&
                cue.YouTubeLabel is not { Length: > 180 })
            {
                var label = string.IsNullOrWhiteSpace(cue.YouTubeLabel) ? null : cue.YouTubeLabel.Trim();
                tracks.Add(new(cue.Page, null, "Okur seçimi", video.VideoId, video.StartSeconds, label));
                continue;
            }
            return Error("Katalogdan bir kayıt veya geçerli bir YouTube video bağlantısı seç.");
        }
        if (tracks.Select(cue => (cue.Page, cue.TrackId, cue.YouTubeVideoId, cue.StartSeconds)).Distinct().Count() != tracks.Count)
            return Error("Aynı kaydı aynı sayfaya bir kez ekle.");

        var items = tracks.ToArray();
        if (playlistId is long existing)
            return store.UpdatePlaylist(owner, id, existing, name, items) ? Results.NoContent() : Results.NotFound();
        var listId = store.SavePlaylist(id, name, "manual", items);
        return Results.Ok(new { id = listId });
    }

    private static async Task<IResult> YouTubeTitle(YouTubeTitleRequest input, YouTubeMetadata metadata, CancellationToken cancellation)
    {
        if (!YouTubeLink.TryParse(input.Url, null, out var video)) return Error("Geçerli bir YouTube videosu bağlantısı gir.");
        var title = await metadata.GetTitle(video.VideoId, cancellation);
        return Results.Ok(new { video.VideoId, title });
    }

    private static async Task<IResult> Analyze(long id, AnalysisRequest input, ClaimsPrincipal user,
        BookStore store, BookAnalysis analysis, CancellationToken cancellation)
    {
        var owner = Owner(user);
        var book = store.GetBook(owner, id);
        if (book is null) return Results.NotFound();
        if (input.Start < 1 || input.End < input.Start || input.End > book.PageCount ||
            input.End - input.Start >= 8 || input.Style is { Length: > 120 } || input.RecentTracks is { Length: > 8 })
            return Error("Geçerli bir aralık seç. Bir analizde en fazla 8 sayfa kullanılabilir.");

        var pages = store.GetPages(owner, id);
        if (pages is null) return Results.NotFound();
        var result = await analysis.Analyze(pages, input, book.Kind, cancellation);
        return store.SaveSceneAnalysis(owner, id, result)
            ? Results.Ok(new StoredAnalysis(null, result)) : Results.NotFound();
    }

    private static IResult Error(string message) => Results.BadRequest(new { error = message });
}

sealed record AccountRequest(string? Name, string? Email, string? Password);
sealed record PlaylistRequest(string? Name, PlaylistCueRequest[]? Tracks);
sealed record PlaylistCueRequest(int Page, string? TrackId, string? YouTubeUrl, int? StartSeconds, string? YouTubeLabel = null);
sealed record YouTubeTitleRequest(string? Url);
sealed record SelectRequest(long PlaylistId);
sealed record ShareRequest(bool Shared);
sealed record BookTrashRequest(bool Trashed);
sealed record PageProgressRequest(int Page);
sealed record PageNoteRequest(string? Text);
sealed record AnalysisRequest(int Start, int End, string? Style, string[]? RecentTracks = null);
