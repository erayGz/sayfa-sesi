using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using Microsoft.AspNetCore.WebUtilities;

sealed class ReadingRooms
{
    private const int RoomLimit = 64;
    private const int MemberLimit = 8;
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(6);
    private static readonly TimeSpan Heartbeat = TimeSpan.FromSeconds(15);
    private readonly object gate = new();
    private readonly Dictionary<string, Room> rooms = new(StringComparer.Ordinal);

    public RoomSnapshot? Create(long owner, RoomBook book, int page)
    {
        lock (gate)
        {
            foreach (var old in rooms.Values.Where(room => !IsOpen(room)).ToArray()) Close(old);
            var existing = rooms.Values.FirstOrDefault(room => room.Host == owner && room.Book.Id == book.Id);
            if (existing is not null) return Snapshot(existing, existing.Members[owner]);
            if (rooms.Count >= RoomLimit || rooms.Values.Count(room => room.Host == owner) >= 3) return null;

            var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(18));
            var room = new Room(code, owner, book, page, DateTimeOffset.UtcNow + Lifetime);
            var member = new Member(owner, book.Id, true);
            room.Members.Add(owner, member);
            rooms.Add(code, room);
            return Snapshot(room, member);
        }
    }

    public (long Host, RoomBook Book)? Find(string code)
    {
        lock (gate)
            return TryFind(code, out var room) ? (room.Host, room.Book) : null;
    }

    public (RoomSnapshot? Snapshot, bool Full) Join(string code, long owner, long bookId)
    {
        lock (gate)
        {
            if (!TryFind(code, out var room)) return (null, false);
            if (room.Members.TryGetValue(owner, out var member))
                return member.BookId == bookId ? (Snapshot(room, member), false) : (null, false);
            if (room.Members.Count >= MemberLimit)
            {
                var cutoff = DateTimeOffset.UtcNow - TimeSpan.FromMinutes(2);
                foreach (var offline in room.Members.Values.Where(person =>
                    !person.IsHost && person.Connections == 0 && person.OfflineSince < cutoff).ToArray())
                    room.Members.Remove(offline.Owner);
                if (room.Members.Count >= MemberLimit) return (null, true);
            }

            member = new Member(owner, bookId, false);
            room.Members.Add(owner, member);
            return (Snapshot(room, member), false);
        }
    }

    public RoomSnapshot? Get(string code, long owner)
    {
        lock (gate)
            return TryFind(code, out var room) && room.Members.TryGetValue(owner, out var member) ? Snapshot(room, member) : null;
    }

    public bool SetPage(string code, long owner, int page)
    {
        lock (gate)
        {
            if (!TryFind(code, out var room) || room.Host != owner || page < 1 || page > room.Book.PageCount) return false;
            if (room.Page != page)
            {
                room.Page = page;
                room.Notify();
            }
            return true;
        }
    }

    public bool Leave(string code, long owner, bool endRoom)
    {
        lock (gate)
        {
            if (!TryFind(code, out var room) || !room.Members.TryGetValue(owner, out var member) || member.IsHost != endRoom)
                return false;
            if (endRoom) Close(room);
            else
            {
                room.Members.Remove(owner);
                room.Notify();
            }
            return true;
        }
    }

    public void RemoveBook(long owner, long bookId)
    {
        lock (gate)
        {
            foreach (var room in rooms.Values.ToArray())
            {
                if (!room.Members.TryGetValue(owner, out var member) || member.BookId != bookId) continue;
                if (member.IsHost) Close(room);
                else
                {
                    room.Members.Remove(owner);
                    room.Notify();
                }
            }
        }
    }

    public IAsyncEnumerable<RoomSnapshot>? Subscribe(string code, long owner)
    {
        lock (gate)
        {
            if (!TryFind(code, out var room) || !room.Members.TryGetValue(owner, out var member) || member.Connections >= 3)
                return null;
            if (++member.Connections == 1) room.Notify();
            return Updates(room, member);
        }
    }

    private async IAsyncEnumerable<RoomSnapshot> Updates(Room room, Member member,
        [EnumeratorCancellation] CancellationToken cancellation = default)
    {
        try
        {
            while (!cancellation.IsCancellationRequested)
            {
                RoomSnapshot snapshot;
                Task changed;
                lock (gate)
                {
                    if (!IsOpen(room) && !room.Closed) Close(room);
                    var removed = !room.Members.TryGetValue(member.Owner, out var current) || current != member;
                    snapshot = Snapshot(room, member) with { Closed = room.Closed || removed };
                    changed = room.Changed.Task;
                }
                yield return snapshot;
                if (snapshot.Closed) yield break;
                try { await changed.WaitAsync(Heartbeat, cancellation); }
                catch (TimeoutException) { }
            }
        }
        finally
        {
            lock (gate)
            {
                if (--member.Connections == 0)
                {
                    member.OfflineSince = DateTimeOffset.UtcNow;
                    if (!room.Closed) room.Notify();
                }
            }
        }
    }

    private bool TryFind(string code, out Room room)
    {
        if (code.Length == 24 && rooms.TryGetValue(code, out var found))
        {
            if (IsOpen(found))
            {
                room = found;
                return true;
            }
            Close(found);
        }
        room = null!;
        return false;
    }

    private static bool IsOpen(Room room) => !room.Closed && DateTimeOffset.UtcNow < room.ExpiresAt;

    private void Close(Room room)
    {
        room.Closed = true;
        rooms.Remove(room.Code);
        room.Notify();
    }

    private static RoomSnapshot Snapshot(Room room, Member member) => new(room.Code, member.BookId, member.IsHost, room.Page,
        room.Members.Values.Count(person => person.Connections > 0),
        room.Members[room.Host].Connections > 0, room.Revision, room.Closed);

    private sealed class Room(string code, long host, RoomBook book, int page, DateTimeOffset expiresAt)
    {
        public string Code { get; } = code;
        public long Host { get; } = host;
        public RoomBook Book { get; } = book;
        public DateTimeOffset ExpiresAt { get; } = expiresAt;
        public int Page { get; set; } = page;
        public bool Closed { get; set; }
        public long Revision { get; private set; }
        public Dictionary<long, Member> Members { get; } = new();
        public TaskCompletionSource Changed { get; private set; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Notify()
        {
            Revision++;
            var previous = Changed;
            Changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
            previous.TrySetResult();
        }
    }

    private sealed class Member(long owner, long bookId, bool isHost)
    {
        public long Owner { get; } = owner;
        public long BookId { get; } = bookId;
        public bool IsHost { get; } = isHost;
        public int Connections { get; set; }
        public DateTimeOffset OfflineSince { get; set; } = DateTimeOffset.UtcNow;
    }
}

sealed record RoomBook(long Id, string Fingerprint, int PageCount);
sealed record RoomSnapshot(string Code, long BookId, bool IsHost, int Page, int Online, bool HostOnline, long Revision, bool Closed);
