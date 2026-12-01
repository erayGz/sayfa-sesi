using System.Text.Json;
using Microsoft.Data.Sqlite;

sealed class BookStore
{
    private readonly string connectionString;

    public BookStore(string path)
    {
        path = Path.GetFullPath(path);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = path,
            ForeignKeys = true,
            DefaultTimeout = 5
        }.ToString();

        using var connection = Open();
        using var command = Command(connection, """
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, hash TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS books (
                id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id),
                title TEXT NOT NULL, kind TEXT NOT NULL, fingerprint TEXT NOT NULL,
                pdf BLOB NOT NULL, pages TEXT NOT NULL, active_playlist INTEGER REFERENCES playlists(id),
                UNIQUE(owner, fingerprint)
            );
            CREATE TABLE IF NOT EXISTS playlists (
                id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL REFERENCES books(id),
                name TEXT NOT NULL, origin TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0, tracks TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS analyses (
                book_id INTEGER PRIMARY KEY REFERENCES books(id), playlist_id INTEGER NOT NULL REFERENCES playlists(id), result TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS scene_analyses (
                book_id INTEGER PRIMARY KEY REFERENCES books(id), result TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS page_notes (
                book_id INTEGER NOT NULL REFERENCES books(id), page INTEGER NOT NULL, note TEXT NOT NULL,
                PRIMARY KEY (book_id, page)
            );
            CREATE INDEX IF NOT EXISTS book_fingerprint ON books(fingerprint);
            CREATE INDEX IF NOT EXISTS playlist_book ON playlists(book_id);
            """);
        command.ExecuteNonQuery();

        // Existing libraries predate these reader fields. Add them without recreating any table.
        using var migration = connection.BeginTransaction();
        EnsureColumn(connection, migration, "books", "last_page", "INTEGER NOT NULL DEFAULT 1");
        EnsureColumn(connection, migration, "books", "trashed", "INTEGER NOT NULL DEFAULT 0");
        EnsureColumn(connection, migration, "books", "opened_order", "INTEGER NOT NULL DEFAULT 0");
        EnsureColumn(connection, migration, "playlists", "deleted", "INTEGER NOT NULL DEFAULT 0");
        EnsureColumn(connection, migration, "playlists", "cover", "BLOB");
        EnsureColumn(connection, migration, "playlists", "cover_version", "INTEGER NOT NULL DEFAULT 0");
        migration.Commit();
    }

    private static void EnsureColumn(SqliteConnection connection, SqliteTransaction transaction,
        string table, string name, string definition)
    {
        using var info = Command(connection, $"PRAGMA table_info({table})");
        info.Transaction = transaction;
        using (var columns = info.ExecuteReader())
        {
            while (columns.Read())
                if (columns.GetString(1) == name) return;
        }

        using var add = Command(connection, $"ALTER TABLE {table} ADD COLUMN {name} {definition}");
        add.Transaction = transaction;
        add.ExecuteNonQuery();
    }

    private SqliteConnection Open()
    {
        var connection = new SqliteConnection(connectionString);
        connection.Open();
        return connection;
    }

    private static SqliteCommand Command(SqliteConnection connection, string sql, params (string, object)[] values)
    {
        var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (key, value) in values) command.Parameters.AddWithValue(key, value);
        return command;
    }

    public Account? FindAccount(string email)
    {
        using var connection = Open();
        using var command = Command(connection, "SELECT id, name, email, hash FROM users WHERE email = $email", ("$email", email));
        using var rows = command.ExecuteReader();
        return rows.Read() ? new(rows.GetInt64(0), rows.GetString(1), rows.GetString(2), rows.GetString(3)) : null;
    }

    public long? AddAccount(string name, string email, string hash)
    {
        using var connection = Open();
        using var command = Command(connection, """
            INSERT INTO users(name, email, hash) VALUES ($name, $email, $hash)
            ON CONFLICT(email) DO NOTHING RETURNING id
            """, ("$name", name), ("$email", email), ("$hash", hash));
        return (long?)command.ExecuteScalar();
    }

    public IReadOnlyList<BookEntry> ListBooks(long owner, bool trash = false)
    {
        using var connection = Open();
        using var command = Command(connection, """
            SELECT id, title, kind, json_array_length(pages), active_playlist, last_page, trashed FROM books
            WHERE owner = $owner AND trashed = $trash
            ORDER BY CASE WHEN $trash = 0 THEN opened_order END DESC,
                CASE WHEN $trash = 0 THEN last_page > 1 END DESC, id DESC
            """, ("$owner", owner), ("$trash", trash));
        using var rows = command.ExecuteReader();
        var books = new List<BookEntry>();
        while (rows.Read()) books.Add(ReadBook(rows));
        return books;
    }

    public BookEntry? GetBook(long owner, long id)
    {
        using var connection = Open();
        using var command = Command(connection, """
            SELECT id, title, kind, json_array_length(pages), active_playlist, last_page, trashed FROM books
            WHERE id = $id AND owner = $owner AND trashed = 0
            """, ("$id", id), ("$owner", owner));
        using var rows = command.ExecuteReader();
        return rows.Read() ? ReadBook(rows) : null;
    }

    public RoomBook? GetRoomBook(long owner, long id)
    {
        using var connection = Open();
        using var command = Command(connection, """
            SELECT id, fingerprint, json_array_length(pages) FROM books
            WHERE id = $id AND owner = $owner AND trashed = 0
            """, ("$id", id), ("$owner", owner));
        using var row = command.ExecuteReader();
        return row.Read() ? new(row.GetInt64(0), row.GetString(1), row.GetInt32(2)) : null;
    }

    public BookEntry? FindByFingerprint(long owner, string fingerprint)
    {
        using var connection = Open();
        using var command = Command(connection, """
            SELECT id, title, kind, json_array_length(pages), active_playlist, last_page, trashed FROM books
            WHERE owner = $owner AND fingerprint = $fingerprint AND trashed = 0
            """, ("$owner", owner), ("$fingerprint", fingerprint));
        using var row = command.ExecuteReader();
        return row.Read() ? ReadBook(row) : null;
    }

    private static BookEntry ReadBook(SqliteDataReader row) =>
        new(row.GetInt64(0), row.GetString(1), row.GetString(2), row.GetInt32(3),
            row.IsDBNull(4) ? null : row.GetInt64(4), row.GetInt32(5), row.GetBoolean(6));

    public BookEntry SaveBook(long owner, string title, string kind, string fingerprint, byte[] pdf, string[] pages)
    {
        using var connection = Open();
        using var command = Command(connection, """
            INSERT INTO books(owner, title, kind, fingerprint, pdf, pages)
            VALUES ($owner, $title, $kind, $fingerprint, $pdf, $pages)
            ON CONFLICT(owner, fingerprint) DO NOTHING;
            SELECT id, title, kind, json_array_length(pages), active_playlist, last_page, trashed FROM books
            WHERE owner = $owner AND fingerprint = $fingerprint;
            """, ("$owner", owner), ("$title", title), ("$kind", kind), ("$fingerprint", fingerprint),
            ("$pdf", pdf), ("$pages", JsonSerializer.Serialize(pages)));
        using var rows = command.ExecuteReader();
        if (!rows.Read()) throw new InvalidOperationException("Book insert did not return a row.");
        return ReadBook(rows);
    }

    public byte[]? GetPdf(long owner, long id)
    {
        using var connection = Open();
        using var command = Command(connection, "SELECT pdf FROM books WHERE id = $id AND owner = $owner AND trashed = 0",
            ("$id", id), ("$owner", owner));
        return (byte[]?)command.ExecuteScalar();
    }

    public string[]? GetPages(long owner, long id)
    {
        using var connection = Open();
        using var command = Command(connection, "SELECT pages FROM books WHERE id = $id AND owner = $owner AND trashed = 0",
            ("$id", id), ("$owner", owner));
        return command.ExecuteScalar() is string raw ? JsonSerializer.Deserialize<string[]>(raw) : null;
    }

    public bool SaveProgress(long owner, long bookId, int page)
    {
        using var connection = Open();
        using var command = Command(connection, """
            UPDATE books SET last_page = $page
            WHERE id = $id AND owner = $owner AND trashed = 0 AND $page BETWEEN 1 AND json_array_length(pages)
            """, ("$page", page), ("$id", bookId), ("$owner", owner));
        return command.ExecuteNonQuery() == 1;
    }

    public bool MarkOpened(long owner, long bookId)
    {
        using var connection = Open();
        using var command = Command(connection, """
            UPDATE books SET opened_order = (SELECT COALESCE(MAX(opened_order), 0) + 1 FROM books WHERE owner = $owner)
            WHERE id = $id AND owner = $owner AND trashed = 0
            """, ("$id", bookId), ("$owner", owner));
        return command.ExecuteNonQuery() == 1;
    }

    public bool SetTrashed(long owner, long bookId, bool trash)
    {
        using var connection = Open();
        using var command = Command(connection, "UPDATE books SET trashed = $trash WHERE id = $id AND owner = $owner",
            ("$trash", trash), ("$id", bookId), ("$owner", owner));
        return command.ExecuteNonQuery() == 1;
    }

    public string GetNote(long owner, long bookId, int page)
    {
        using var connection = Open();
        using var command = Command(connection, """
            SELECT n.note FROM page_notes AS n JOIN books AS b ON b.id = n.book_id
            WHERE n.book_id = $id AND n.page = $page AND b.owner = $owner AND b.trashed = 0
            """, ("$id", bookId), ("$page", page), ("$owner", owner));
        return (string?)command.ExecuteScalar() ?? "";
    }

    public bool SaveNote(long owner, long bookId, int page, string note)
    {
        using var connection = Open();
        using var command = Command(connection, """
            INSERT INTO page_notes(book_id, page, note)
            SELECT id, $page, $note FROM books
            WHERE id = $id AND owner = $owner AND trashed = 0 AND $page BETWEEN 1 AND json_array_length(pages)
            ON CONFLICT(book_id, page) DO UPDATE SET note = excluded.note
            """, ("$id", bookId), ("$owner", owner), ("$page", page), ("$note", note));
        return command.ExecuteNonQuery() == 1;
    }

    private const string VisiblePlaylists = """
        FROM books AS target
        JOIN books AS b ON b.fingerprint = target.fingerprint AND b.kind = target.kind
        JOIN playlists AS p ON p.book_id = b.id
        JOIN users AS u ON b.owner = u.id
        WHERE target.owner = $owner AND target.id = $book AND target.trashed = 0 AND b.trashed = 0
            AND p.deleted = 0 AND (b.id = target.id OR p.shared = 1)
        """;

    public IReadOnlyList<SavedPlaylist> Playlists(long owner, long bookId)
    {
        using var connection = Open();
        using var command = Command(connection,
            "SELECT p.id, p.name, u.name, p.origin, p.shared, b.id = target.id, p.tracks, " +
            "CASE WHEN p.cover IS NOT NULL THEN p.cover_version END\n" + VisiblePlaylists +
            "\nORDER BY b.id = target.id DESC, p.id DESC", ("$owner", owner), ("$book", bookId));
        using var rows = command.ExecuteReader();
        var lists = new List<SavedPlaylist>();
        while (rows.Read())
        {
            lists.Add(new(rows.GetInt64(0), rows.GetString(1), rows.GetString(2), rows.GetString(3), rows.GetBoolean(4),
                rows.GetBoolean(5), JsonSerializer.Deserialize<TrackCue[]>(rows.GetString(6)) ?? [],
                rows.IsDBNull(7) ? null : rows.GetInt64(7)));
        }
        return lists;
    }

    public byte[]? GetPlaylistCover(long owner, long bookId, long id)
    {
        using var connection = Open();
        using var command = Command(connection, "SELECT p.cover\n" + VisiblePlaylists + "\nAND p.id = $id",
            ("$owner", owner), ("$book", bookId), ("$id", id));
        return command.ExecuteScalar() as byte[];
    }

    public long? SavePlaylist(long owner, long bookId, string name, TrackCue[] tracks, byte[]? cover)
    {
        using var connection = Open();
        using var command = Command(connection, """
            INSERT INTO playlists(book_id, name, origin, tracks, cover, cover_version)
            SELECT id, $name, 'manual', $tracks, $cover, $cover IS NOT NULL
            FROM books WHERE id = $book AND owner = $owner AND trashed = 0 RETURNING id
            """, ("$book", bookId), ("$owner", owner), ("$name", name), ("$tracks", JsonSerializer.Serialize(tracks)),
            ("$cover", (object?)cover ?? DBNull.Value));
        return (long?)command.ExecuteScalar();
    }

    public bool UpdatePlaylist(long owner, long bookId, long id, string name, TrackCue[] tracks, bool replaceCover, byte[]? cover)
    {
        using var connection = Open();
        using var command = Command(connection, """
            UPDATE playlists SET name = $name, tracks = $tracks,
                cover = CASE WHEN $replace THEN $cover ELSE cover END,
                cover_version = cover_version + $replace
            WHERE id = $id AND book_id = $book AND deleted = 0
                AND EXISTS (SELECT 1 FROM books WHERE id = $book AND owner = $owner AND trashed = 0)
            """, ("$name", name), ("$tracks", JsonSerializer.Serialize(tracks)),
            ("$id", id), ("$book", bookId), ("$owner", owner), ("$replace", replaceCover),
            ("$cover", (object?)cover ?? DBNull.Value));
        return command.ExecuteNonQuery() == 1;
    }

    public bool SaveSceneAnalysis(long owner, long bookId, AnalysisResult result)
    {
        using var connection = Open();
        using var command = Command(connection, """
            INSERT INTO scene_analyses(book_id, result)
            SELECT id, $result FROM books WHERE id = $book AND owner = $owner AND trashed = 0
            ON CONFLICT(book_id) DO UPDATE SET result = excluded.result
            """, ("$book", bookId), ("$owner", owner), ("$result", JsonSerializer.Serialize(result)));
        return command.ExecuteNonQuery() == 1;
    }

    public StoredAnalysis? GetAnalysis(long owner, long bookId)
    {
        using var connection = Open();
        using var command = Command(connection, """
            SELECT CASE WHEN s.result IS NULL THEN a.playlist_id END, COALESCE(s.result, a.result)
            FROM books AS b
            LEFT JOIN scene_analyses AS s ON b.id = s.book_id
            LEFT JOIN analyses AS a ON b.id = a.book_id
            WHERE b.id = $book AND b.owner = $owner AND b.trashed = 0
                AND COALESCE(s.result, a.result) IS NOT NULL
            """, ("$book", bookId), ("$owner", owner));
        using var rows = command.ExecuteReader();
        return rows.Read() ? new(rows.IsDBNull(0) ? null : rows.GetInt64(0),
            JsonSerializer.Deserialize<AnalysisResult>(rows.GetString(1))!) : null;
    }

    public bool SharePlaylist(long owner, long id, bool shared)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = Command(connection, """
            UPDATE playlists SET shared = $shared
            WHERE id = $id AND deleted = 0 AND book_id IN (SELECT id FROM books WHERE owner = $owner AND trashed = 0)
            """, ("$shared", shared), ("$id", id), ("$owner", owner));
        command.Transaction = transaction;
        if (command.ExecuteNonQuery() != 1) return false;
        if (!shared)
        {
            using var clear = Command(connection, "UPDATE books SET active_playlist = NULL WHERE active_playlist = $id AND owner <> $owner",
                ("$id", id), ("$owner", owner));
            clear.Transaction = transaction;
            clear.ExecuteNonQuery();
        }
        transaction.Commit();
        return true;
    }

    public bool DeletePlaylist(long owner, long id)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var delete = Command(connection, """
            UPDATE playlists SET deleted = 1, shared = 0
            WHERE id = $id AND deleted = 0 AND book_id IN (SELECT id FROM books WHERE owner = $owner AND trashed = 0)
            """, ("$id", id), ("$owner", owner));
        delete.Transaction = transaction;
        if (delete.ExecuteNonQuery() != 1) return false;

        using var clear = Command(connection, "UPDATE books SET active_playlist = NULL WHERE active_playlist = $id", ("$id", id));
        clear.Transaction = transaction;
        clear.ExecuteNonQuery();
        transaction.Commit();
        return true;
    }

    public bool SelectPlaylist(long owner, long bookId, long playlistId)
    {
        using var connection = Open();
        using var command = Command(connection, """
            UPDATE books SET active_playlist = $playlist
            WHERE owner = $owner AND id = $book AND trashed = 0 AND EXISTS (
                SELECT 1 FROM playlists AS p JOIN books AS b ON b.id = p.book_id
                WHERE p.id = $playlist AND p.deleted = 0 AND b.trashed = 0
                AND b.fingerprint = books.fingerprint AND b.kind = books.kind
                AND (b.id = books.id OR p.shared = 1)
            )
            """, ("$playlist", playlistId), ("$owner", owner), ("$book", bookId));
        return command.ExecuteNonQuery() == 1;
    }
}

sealed record Account(long Id, string Name, string Email, string Hash);
sealed record BookEntry(long Id, string Title, string Kind, int PageCount, long? ActivePlaylist, int LastPage, bool Trashed);
sealed record TrackCue(int Page, string? TrackId, string Reason, string? YouTubeVideoId = null, int? StartSeconds = null,
    string? YouTubeLabel = null);
sealed record SavedPlaylist(long Id, string Name, string Author, string Origin, bool Shared, bool Owned, TrackCue[] Tracks,
    long? CoverVersion);
sealed record StoredAnalysis(long? PlaylistId, AnalysisResult Result);
