using System.Security.Claims;

static class RoomEndpoints
{
    public static void MapRoomEndpoints(this WebApplication app)
    {
        var account = app.MapGroup("/api").RequireAuthorization();
        account.MapPost("/books/{id:long}/rooms", Create).RequireRateLimiting("room-invite");
        var room = account.MapGroup("/rooms/{code}");
        room.MapPost("/join", Join).RequireRateLimiting("room-invite");
        room.MapGet("", (string code, ClaimsPrincipal user, ReadingRooms rooms) =>
            rooms.Get(code, Owner(user)) is { } state ? Results.Ok(state) : Unavailable());
        room.MapGet("/events", Stream);
        room.MapPut("/page", SetPage);
        room.MapDelete("", (string code, ClaimsPrincipal user, ReadingRooms rooms) =>
            rooms.Leave(code, Owner(user), endRoom: true) ? Results.NoContent() : Unavailable());
        room.MapDelete("/members/me", (string code, ClaimsPrincipal user, ReadingRooms rooms) =>
            rooms.Leave(code, Owner(user), endRoom: false) ? Results.NoContent() : Unavailable());
    }

    private static IResult Create(long id, RoomPage input, ClaimsPrincipal user, BookStore books, ReadingRooms rooms)
    {
        var owner = Owner(user);
        if (books.GetRoomBook(owner, id) is not { } book) return Results.NotFound();
        if (input.Page < 1 || input.Page > book.PageCount) return Results.BadRequest(new { error = "Select a valid page." });
        return rooms.Create(owner, book, input.Page) is { } state ? Results.Ok(state)
            : Results.Conflict(new { error = "Could not open another room. Close one of your open rooms and try again." });
    }

    private static IResult Join(string code, ClaimsPrincipal user, BookStore books, ReadingRooms rooms)
    {
        var owner = Owner(user);
        if (rooms.Find(code) is not { } target || books.GetRoomBook(target.Host, target.Book.Id) is null) return Unavailable();
        var book = owner == target.Host ? books.GetBook(owner, target.Book.Id) : books.FindByFingerprint(owner, target.Book.Fingerprint);
        if (book is null)
            return Results.Conflict(new { error = "Add the same PDF to your library to join." });
        var entry = rooms.Join(code, owner, book.Id);
        if (entry.Full) return Results.Conflict(new { error = "This reading room is full." });
        return entry.Snapshot is { } state ? Results.Ok(new { room = state, book }) : Unavailable();
    }

    private static IResult Stream(string code, ClaimsPrincipal user, BookStore books, ReadingRooms rooms)
    {
        var owner = Owner(user);
        if (rooms.Get(code, owner) is not { } state || books.GetBook(owner, state.BookId) is null) return Unavailable();
        return rooms.Subscribe(code, owner) is { } updates ? TypedResults.ServerSentEvents(updates) : Unavailable();
    }

    private static IResult SetPage(string code, RoomPage input, ClaimsPrincipal user, BookStore books, ReadingRooms rooms)
    {
        var owner = Owner(user);
        if (rooms.Get(code, owner) is not { IsHost: true } room || books.GetRoomBook(owner, room.BookId) is not { } book)
            return Unavailable();
        if (input.Page < 1 || input.Page > book.PageCount) return Results.BadRequest(new { error = "Select a valid page." });
        return rooms.SetPage(code, owner, input.Page) ? Results.NoContent() : Unavailable();
    }

    private static long Owner(ClaimsPrincipal user) => long.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static IResult Unavailable() => Results.NotFound(new { error = "This room is closed or you no longer have access." });
    private sealed record RoomPage(int Page);
}
