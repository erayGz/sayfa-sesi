function invitationCode() {
  const code = new URLSearchParams(location.hash.slice(1)).get("room");
  return /^[\w-]{24}$/.test(code ?? "") ? code : null;
}

function inviteUrl(code) {
  const url = new URL(location.href);
  url.hash = code ? "room=" + code : "";
  return url.href;
}

export function createRoomController({ api, busy, openLibrary, openReader, openBook, goToPage, currentBook }) {
  const field = id => document.getElementById(id);
  const dialog = field("reading-room");
  const description = field("room-description");
  const feedback = field("room-feedback");
  const create = field("room-create");
  const join = field("room-join");
  const leave = field("room-leave");
  const follow = field("room-follow");
  const open = field("room-open");
  const invite = field("room-invite-open");
  const link = field("room-link");
  const status = field("room-status");
  let session;
  let notice = "";

  function render() {
    const snapshot = session?.snapshot;
    const code = invitationCode();
    const pending = code && code !== snapshot?.code;
    invite.hidden = !pending;
    field("room-bar").hidden = !snapshot && !notice;
    open.textContent = snapshot ? "Open room" : "Reading room";
    follow.hidden = !snapshot || snapshot.isHost;
    follow.textContent = session?.following ? "Pause following" : "Follow room";
    let message = notice;
    if (snapshot) {
      const state = snapshot.isHost ? "Host"
        : !snapshot.hostOnline ? "Host is connecting"
        : session.following ? "Following the room" : "Following paused";
      message = !session.connected || session.syncError
        ? "Reconnecting to the room…"
        : state + " · Page " + snapshot.page + " · " + snapshot.online + " online";
    }
    if (status.textContent !== message) status.textContent = message;

    field("room-share").hidden = !snapshot?.isHost || Boolean(pending);
    create.hidden = Boolean(pending || snapshot || !currentBook());
    join.hidden = !pending;
    field("room-library").hidden = !pending;
    leave.hidden = !snapshot || Boolean(pending);
    leave.textContent = snapshot?.isHost ? "Close room" : "Leave room";
    if (snapshot?.isHost && !pending) {
      const url = inviteUrl(snapshot.code);
      if (link.value !== url) link.value = url;
    }
    description.textContent = pending
      ? "Add the same PDF to your library to follow the host's reading position."
      : snapshot?.isHost ? "You control the page. Share the invite with readers who have the same PDF."
      : snapshot ? "Follow the host's page or read at your own pace."
      : "Start a room to read this book together.";
  }

  function show() {
    feedback.textContent = "";
    render();
    if (!dialog.open) dialog.showModal();
  }

  function forget({ message = "", releaseGuest = false } = {}) {
    const previous = session;
    session = undefined;
    notice = message;
    if (previous) {
      previous.events?.close();
      clearTimeout(previous.retry);
      clearTimeout(previous.publishRetry);
      if (invitationCode() === previous.snapshot.code) history.replaceState(history.state, "", inviteUrl(null));
      if (releaseGuest && !previous.snapshot.isHost)
        api(previous.path + "/members/me", "DELETE", undefined, true).catch(() => {});
    }
    if (dialog.open) feedback.textContent = message;
    render();
  }

  function receive(state, snapshot) {
    if (session !== state || snapshot.revision < state.snapshot.revision) return;
    if (snapshot.closed) {
      forget({ message: "The reading room has closed." });
      return;
    }
    state.connected = true;
    state.snapshot = snapshot;
    if (state.following && currentBook()?.page !== snapshot.page) goToPage(snapshot.page, true);
    render();
  }

  function openEvents(state) {
    const stream = new EventSource("/api" + state.path + "/events");
    state.events = stream;
    stream.onmessage = event => receive(state, JSON.parse(event.data));
    stream.onerror = async () => {
      if (session !== state || state.events !== stream) return;
      state.connected = false;
      render();
      try {
        await api(state.path);
      } catch (error) {
        if (session !== state || state.events !== stream) return;
        if (error.status === 401 || error.status === 404) {
          forget({ message: "The reading room closed or your session expired." });
          return;
        }
      }
      if (session === state && state.events === stream && stream.readyState === EventSource.CLOSED)
        state.retry = setTimeout(() => openEvents(state), 1500);
    };
  }

  function connect(snapshot) {
    notice = "";
    const state = session = {
      snapshot, path: "/rooms/" + snapshot.code, following: !snapshot.isHost, connected: false
    };
    history.replaceState(history.state, "", inviteUrl(snapshot.code));
    render();
    openEvents(state);
  }

  async function publish(state) {
    if (state.publishing || state.publishRetry) return;
    state.publishing = true;
    try {
      while (session === state && state.pendingPage != null) {
        const page = state.pendingPage;
        state.pendingPage = undefined;
        try {
          await api(state.path + "/page", "PUT", { page });
          state.syncError = false;
          if (session === state) render();
        } catch (error) {
          if (session !== state) return;
          if (error.status === 401 || error.status === 404) {
            forget({ message: "The reading room closed or your session expired." });
            return;
          }
          state.syncError = true;
          state.pendingPage ??= page;
          state.publishRetry = setTimeout(() => {
            state.publishRetry = undefined;
            if (session === state) void publish(state);
          }, 1500);
          render();
          return;
        }
      }
    } finally {
      state.publishing = false;
    }
  }

  open.addEventListener("click", show);
  invite.addEventListener("click", show);
  window.addEventListener("hashchange", () => {
    if (invitationCode() && invitationCode() !== session?.snapshot.code && !document.querySelector("dialog[open]")) show();
    else render();
  });
  field("room-library").addEventListener("click", () => {
    dialog.close();
    openLibrary();
  });
  create.addEventListener("click", () => {
    const book = currentBook();
    if (!book) return;
    void busy(create, "Opening room…", async () => {
      const snapshot = await api("/books/" + book.book.id + "/rooms", "POST", { page: book.page });
      if (currentBook() !== book) return;
      connect(snapshot);
      if (book.page !== snapshot.page) {
        session.pendingPage = book.page;
        void publish(session);
      }
      field("room-copy").focus();
    }, feedback);
  });
  join.addEventListener("click", () => {
    const code = invitationCode();
    if (!code) return;
    void busy(join, "Joining…", async () => {
      const { book, room } = await api("/rooms/" + code + "/join", "POST");
      if (invitationCode() !== code) return;
      dialog.close();
      if (currentBook()?.book.id === book.id) {
        forget({ releaseGuest: true });
        connect(room);
        openReader();
        goToPage(room.page, true);
      } else {
        const loading = openBook(book, false, room.page);
        connect(room);
        await loading;
      }
    }, feedback);
  });
  follow.addEventListener("click", () => {
    if (!session || session.snapshot.isHost) return;
    session.following = !session.following;
    if (session.following) goToPage(session.snapshot.page, true);
    render();
  });
  leave.addEventListener("click", () => {
    const state = session;
    if (!state) return;
    void busy(leave, "Please wait…", async () => {
      try {
        await api(state.path + (state.snapshot.isHost ? "" : "/members/me"), "DELETE");
      } catch (error) {
        if (error.status !== 404) throw error;
      }
      if (session === state) forget({ message: state.snapshot.isHost ? "The reading room has closed." : "You left the room." });
      dialog.close();
      open.focus();
    }, feedback);
  });
  field("room-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(link.value);
      feedback.textContent = "Link copied.";
    } catch {
      link.focus();
      link.select();
      feedback.textContent = "Link selected. Press Ctrl+C to copy.";
    }
  });

  if (invitationCode()) show();
  else render();

  return {
    leaveReader() {
      forget({ releaseGuest: true });
    },
    localPage(page, changed) {
      if (!session || !changed) return;
      if (session.snapshot.isHost) {
        session.pendingPage = page;
        void publish(session);
      } else if (session.following) {
        session.following = false;
        render();
      }
    }
  };
}
