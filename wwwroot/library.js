import { createRoomController } from "./rooms.js?v=2";
import { stopPageTurn, turnPage } from "./page-turn.js";

const el = id => document.getElementById(id);
const library = el("library-page");
const libraryPath = "/kitapligim";
const accountForm = el("account-form");
const uploadForm = el("upload-book");
const listForm = el("book-playlist-form");
const editForm = el("playlist-edit-form");
const editDialog = el("playlist-edit");
const analysisForm = el("analysis-form");
const analysisReview = el("analysis-review");
const reader = el("pdf-reader");
const stage = el("pdf-stage");
const noteDialog = el("page-note");
const noteForm = el("page-note-form");
const questionDialog = el("book-question");
const questionForm = el("book-question-form");
const questionFeedback = el("book-question-feedback");
const questionResult = el("book-question-result");
const player = new Audio();
player.preload = "none";
const previewPlayer = new Audio();
previewPlayer.preload = "none";
const kinds = { novel: "Novel", manga: "Manga", technical: "Technical book" };
const origins = { manual: "Reader playlist", ollama: "Local AI", mixed: "Local AI and rule-based analysis", rules: "Rule-based suggestion", "no-text": "No text found" };

let register = false;
let pdfModule;
let opened;
let editingPlaylist;
let activeYouTube;
const videoTitleRequests = new Map();
let showingTrash = false;
let recentBook;
let openedWrite = Promise.resolve();
const progressWrites = new Map();
let soundOn = false;
let pausedOnPage;
let openTrackPicker;
let trackPreview;
let playing;
let lastTrack;
let pendingTracks = [];
let playbackVersion = 0;

async function api(path, method = "GET", body, keepalive = false, signal) {
  const headers = {};
  if (method !== "GET") headers["X-Sayfa-Request"] = "1";
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch("/api" + path, { method, headers, body, keepalive, signal });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  const messages = {
    401: "Check your sign-in details or sign in again.",
    404: "This item is no longer available.",
    429: "A request is already in progress or you made too many attempts. Try again shortly."
  };
  throw Object.assign(new Error(data?.error ?? messages[response.status] ?? "Could not complete the request."), { status: response.status });
}

async function busy(button, label, action, feedback) {
  const initial = button.textContent;
  button.textContent = label;
  button.disabled = true;
  feedback.textContent = "";
  try {
    await action();
  } catch (error) {
    setFeedback(feedback, error.message);
  } finally {
    button.textContent = initial;
    button.disabled = false;
  }
}

function setFeedback(element, text) {
  element.textContent = text;
  if (element.id === "pdf-feedback") element.hidden = !text;
}

function actionMenu(name, actions) {
  const menu = document.createElement("details");
  menu.className = "actions-menu";
  const trigger = document.createElement("summary");
  trigger.textContent = "⋯";
  trigger.setAttribute("aria-label", name + " options");
  const content = document.createElement("div");
  for (const [label, action] of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => action(button));
    content.append(button);
  }
  menu.append(trigger, content);
  return menu;
}

document.addEventListener("click", event => {
  for (const menu of document.querySelectorAll(".actions-menu[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
document.addEventListener("keydown", event => {
  const menu = event.target.closest?.(".actions-menu[open]");
  if (event.key !== "Escape" || !menu) return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector("summary").focus();
});

async function refreshLibrary() {
  const { name } = await api("/session");
  el("login-section").hidden = Boolean(name);
  el("shelf-section").hidden = !name;
  if (!name) return;

  el("account-display").textContent = name;
  await refreshShelf();
}

async function refreshShelf() {
  const trash = showingTrash;
  const shelf = el("book-shelf");
  el("shelf-books").setAttribute("aria-pressed", String(!trash));
  el("shelf-trash").setAttribute("aria-pressed", String(trash));
  el("upload-panel").hidden = trash;
  el("recent-book").hidden = true;
  shelf.replaceChildren();
  await Promise.allSettled([openedWrite, ...progressWrites.values()]);
  const items = await api(trash ? "/books/trash" : "/books");
  if (trash !== showingTrash) return;
  renderRecentBook(trash ? null : items[0]);
  shelf.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("li");
    empty.className = "library-status";
    empty.textContent = trash ? "Trash is empty." : "Your library is empty.";
    shelf.append(empty);
  }

  for (const book of items) {
    const item = document.createElement("li");
    item.className = "shelf-row";
    const entry = document.createElement(trash ? "div" : "button");
    entry.className = "shelf-entry";
    if (!trash) {
      entry.type = "button";
      entry.addEventListener("click", () => openBook(book));
    }
    const cover = reviewText("span", "", "shelf-cover");
    cover.setAttribute("aria-hidden", "true");
    cover.append(reviewText("span", "", "book-icon"));
    const info = reviewText("span", "", "shelf-info");
    info.append(reviewText("strong", book.title),
      reviewText("span", kinds[book.kind] + " · " + book.lastPage + " / " + book.pageCount, "shelf-meta"));
    if (!trash) {
      const progress = document.createElement("progress");
      progress.max = book.pageCount;
      progress.value = book.lastPage;
      progress.setAttribute("aria-hidden", "true");
      info.append(progress);
    }
    entry.append(cover, info);
    item.append(entry, actionMenu(book.title, [[trash ? "Restore" : "Move to trash", button => {
      busy(button, "Please wait…", async () => {
        await api("/books/" + book.id + "/trash", "PUT", { trashed: !trash });
        if (!trash && opened?.book.id === book.id) closeBook();
        await refreshShelf();
        setFeedback(el("library-status"), trash ? "Book restored." : "Book moved to trash.");
        el(showingTrash ? "shelf-trash" : "shelf-books").focus();
      }, el("library-status"));
    }]]));
    shelf.append(item);
  }
}

for (const [id, trash] of [["shelf-books", false], ["shelf-trash", true]]) {
  el(id).addEventListener("click", () => {
    if (showingTrash === trash) return;
    showingTrash = trash;
    setFeedback(el("library-status"), "");
    refreshShelf().catch(error => setFeedback(el("library-status"), error.message));
  });
}

function renderRecentBook(book) {
  recentBook = book;
  el("recent-book").hidden = !book;
  if (!book) return;
  el("resume-name").textContent = book.title;
  el("resume-position").textContent = kinds[book.kind] + " · Page " + book.lastPage + " / " + book.pageCount;
  el("resume-progress").max = book.pageCount;
  el("resume-progress").value = book.lastPage;
}

function showScreen(focus = false) {
  const inLibrary = location.pathname.replace(/\/$/, "") === libraryPath;
  library.hidden = !inLibrary;
  el("demo-workspace").hidden = inLibrary || Boolean(opened);
  el("demo-mode-switch").hidden = inLibrary || Boolean(opened);
  el("book-workspace").hidden = inLibrary || !opened;
  el("open-library").setAttribute("aria-current", inLibrary ? "page" : "false");
  document.title = inLibrary ? "Sayfa Sesi — My Library" : "Sayfa Sesi — Reader";
  if (inLibrary) {
    closeTrackPicker();
    stopTrackPreview();
    document.dispatchEvent(new Event("library:open"));
    el("library-status").textContent = "";
    refreshLibrary().catch(error => setFeedback(el("library-status"), error.message));
  }
  if (focus) {
    window.scrollTo(0, 0);
    if (inLibrary) el("library-heading").focus();
    else if (opened) el("uploaded-title").focus();
    else el("open-library").focus();
  }
}

function navigate(path) {
  if (location.pathname !== path) history.pushState(null, "", path + location.hash);
  showScreen(true);
}

function openLibrary() { navigate(libraryPath); }

for (const [id, path] of [["open-library", libraryPath], ["library-back", "/"]]) {
  el(id).addEventListener("click", event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(path);
  });
}
window.addEventListener("popstate", () => showScreen(true));
el("resume-open").addEventListener("click", () => { if (recentBook) void openBook(recentBook); });
function setAccountMode(createAccount) {
  register = createAccount;
  el("account-name-field").hidden = !register;
  accountForm.elements.name.required = register;
  accountForm.elements.password.autocomplete = register ? "new-password" : "current-password";
  el("account-submit").textContent = register ? "Create account" : "Sign in";
  el("change-account-mode").textContent = register ? "Back to sign in" : "Create account";
}

el("change-account-mode").addEventListener("click", () => setAccountMode(!register));

accountForm.addEventListener("submit", event => {
  event.preventDefault();
  busy(event.submitter, "Please wait…", async () => {
    await api(register ? "/register" : "/login", "POST", Object.fromEntries(new FormData(accountForm)));
    accountForm.reset();
    await refreshLibrary();
  }, el("library-status"));
});

el("log-out").addEventListener("click", event => {
  busy(event.currentTarget, "Please wait…", async () => {
    await Promise.allSettled(progressWrites.values());
    await api("/logout", "POST");
    setAccountMode(false);
    showingTrash = false;
    closeBook();
    await refreshLibrary();
  }, el("library-status"));
});

uploadForm.addEventListener("submit", event => {
  event.preventDefault();
  busy(event.submitter, "Adding PDF…", async () => {
    const book = await api("/books", "POST", new FormData(uploadForm));
    uploadForm.reset();
    await openBook(book, true);
  }, el("library-status"));
});

async function openBook(book, showAnalysisPanel = false, initialPage = book.lastPage) {
  closeBook(false);
  const state = { book, page: initialPage, lists: [], tracks: new Map(), mentions: new Map(), tab: "recommended" };
  opened = state;
  openedWrite = openedWrite.then(() => api("/books/" + book.id + "/opened", "PUT", undefined, true)).catch(() => {});
  document.dispatchEvent(new Event("library:open"));
  el("uploaded-title").textContent = book.title;
  el("uploaded-title").title = book.title;
  navigate("/");
  el("uploaded-kind").textContent = kinds[book.kind];
  el("original-pdf").href = "/api/books/" + book.id + "/pdf";
  el("pdf-canvas").hidden = true;
  el("pdf-message").textContent = "Opening PDF…";
  setFeedback(el("pdf-feedback"), "");
  el("playlist-feedback").textContent = "";
  el("analysis-result").replaceChildren();
  el("analysis-review-open").hidden = true;
  setFeedback(el("analysis-feedback"), "");
  setFeedback(el("analysis-review-status"), "");
  setFeedback(el("draft-feedback"), "");
  setFeedback(el("analysis-draft-status"), "");
  el("analysis-draft-link").hidden = true;
  el("book-analysis").open = showAnalysisPanel;
  el("create-book-playlist").open = false;
  el("saved-playlists").replaceChildren();
  listForm.reset();
  showCoverPreview(listForm);
  analysisForm.reset();
  el("cue-rows").replaceChildren();
  for (const field of ["start", "end"]) analysisForm.elements[field].max = book.pageCount;
  analysisForm.elements.start.value = state.page;
  analysisForm.elements.end.value = Math.min(state.page + 2, book.pageCount);
  renderPage();
  renderLists();
  const resources = loadBookData(state).catch(error => {
    if (opened === state) el("playlist-feedback").textContent = error.message;
  });
  await Promise.all([loadPdf(state), resources]);
}

async function loadBookData(state) {
  const prefix = "/books/" + state.book.id;
  const [catalog, lists, mentions, latest] = await Promise.all([
    api("/tracks"), api(prefix + "/playlists"), api(prefix + "/mentions"), api(prefix + "/analysis")
  ]);
  if (opened !== state) return;
  state.lists = lists;
  state.tracks = new Map(catalog.map(track => [track.id, track]));
  state.mentions = new Map();
  for (const cue of mentions) {
    if (!state.mentions.has(cue.page)) state.mentions.set(cue.page, []);
    state.mentions.get(cue.page).push(cue);
  }
  renderLists();
  const analysis = state.analysisResult ?? latest?.result;
  if (analysis) showAnalysis(analysis);
}

async function loadPdf(state) {
  try {
    pdfModule ??= import("./pdfjs/pdf.min.mjs");
    const pdfjs = await pdfModule;
    if (opened !== state) return;
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./pdfjs/pdf.worker.min.mjs", import.meta.url).href;
    const assets = new URL("./pdfjs/", import.meta.url).href;
    state.loading = pdfjs.getDocument({
      url: "/api/books/" + state.book.id + "/pdf",
      cMapUrl: assets + "cmaps/", cMapPacked: true,
      standardFontDataUrl: assets + "standard_fonts/", wasmUrl: assets + "wasm/",
      iccUrl: assets + "iccs/", isEvalSupported: false
    });
    state.pdf = await state.loading.promise;
    if (opened === state) renderPage();
  } catch {
    if (opened === state) el("pdf-message").textContent = "Could not display the page. You can open the PDF in a new tab.";
  }
}

function closeBook(showDemo = true) {
  readingRoom.leaveReader();
  closeTrackPicker();
  const previous = opened;
  opened = undefined;
  previous?.analysisRequest?.abort();
  previous?.questionRequest?.abort();
  previous?.renderTask?.cancel();
  stopPageTurn(stage);
  stage.removeAttribute("aria-busy");
  previous?.loading?.destroy().catch(() => {});
  closeYouTubePlayer();
  if (editDialog.open) editDialog.close();
  if (noteDialog.open) noteDialog.close();
  if (questionDialog.open) questionDialog.close();
  if (analysisReview.open) analysisReview.close();
  leaveFullscreen();
  soundOn = false;
  lastTrack = undefined;
  stopAudio();
  if (showDemo && library.hidden) showScreen();
}

el("back-demo").addEventListener("click", () => closeBook());

function renderPage() {
  const { page, book } = opened;
  el("uploaded-page-status").textContent = "Page " + page + " / " + book.pageCount;
  el("page-number").max = book.pageCount;
  el("page-number").value = page;
  el("page-total").textContent = "/ " + book.pageCount;
  el("uploaded-progress").max = book.pageCount;
  el("uploaded-progress").value = page;
  el("uploaded-previous").disabled = page === 1;
  el("uploaded-next").disabled = page === book.pageCount;
  renderYouTubeLinks();
  if (opened.pdf) drawPage(opened, page);
}

async function drawPage(state, number) {
  state.renderTask?.cancel();
  stopPageTurn(stage);
  const canvas = el("pdf-canvas");
  const message = el("pdf-message");
  const drawing = state.drawing = (state.drawing ?? 0) + 1;
  stage.setAttribute("aria-busy", "true");
  if (canvas.hidden) message.textContent = "Loading page…";
  try {
    const page = await state.pdf.getPage(number);
    if (opened !== state || state.drawing !== drawing) return;
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(2.4, 1750 / Math.max(original.width, original.height));
    const viewport = page.getViewport({ scale });
    const next = document.createElement("canvas");
    next.width = Math.ceil(viewport.width);
    next.height = Math.ceil(viewport.height);
    state.renderTask = page.render({ canvas: next, viewport });
    await state.renderTask.promise;
    if (opened !== state || state.drawing !== drawing) return;
    const direction = number - state.renderedPage;
    if (!canvas.hidden && Math.abs(direction) === 1) turnPage(stage, canvas, direction);
    canvas.width = next.width;
    canvas.height = next.height;
    canvas.getContext("2d").drawImage(next, 0, 0);
    stage.style.setProperty("--paper-ratio", String(viewport.width / viewport.height));
    state.renderedPage = number;
    canvas.hidden = false;
    message.textContent = "";
  } catch (error) {
    if (opened === state && state.drawing === drawing && error.name !== "RenderingCancelledException") {
      message.textContent = "Could not display this page. You can open the PDF in a new tab.";
      canvas.hidden = true;
    }
  } finally {
    if (opened === state && state.drawing === drawing) stage.removeAttribute("aria-busy");
  }
}

function saveProgress(state, page) {
  const id = state.book.id;
  const previous = progressWrites.get(id) ?? Promise.resolve();
  const request = previous.then(() => api("/books/" + id + "/progress", "PUT", { page }, true))
    .catch(() => {
      if (opened === state && state.page === page) {
        setFeedback(el("pdf-feedback"), "Could not save your reading position. Confirm the page number again to retry.");
      }
    }).finally(() => {
      if (progressWrites.get(id) === request) progressWrites.delete(id);
    });
  progressWrites.set(id, request);
}

function goToPage(page, fromRoom = false) {
  const state = opened;
  if (!state) return;
  const jump = el("page-number");
  if (!Number.isInteger(page) || page < 1 || page > state.book.pageCount) {
    setFeedback(el("pdf-feedback"), "Enter a page number from 1 to " + state.book.pageCount + ".");
    jump.focus();
    return;
  }
  setFeedback(el("pdf-feedback"), "");
  if (!fromRoom) {
    readingRoom.localPage(page, page !== state.page);
    saveProgress(state, page);
  }
  if (page === state.page) return;
  state.page = page;
  stage.scrollTo(0, 0);
  if (!soundOn && pausedOnPage !== undefined) stopAudio();
  if (!el("book-analysis").open) {
    analysisForm.elements.start.value = page;
    analysisForm.elements.end.value = Math.min(page + 2, state.book.pageCount);
  }
  renderPage();
  playPage();
}

el("uploaded-previous").addEventListener("click", () => goToPage(opened.page - 1));
el("uploaded-next").addEventListener("click", () => goToPage(opened.page + 1));
el("page-jump").addEventListener("submit", event => {
  event.preventDefault();
  goToPage(el("page-number").valueAsNumber);
});

function readSetting(key) {
  try { return localStorage.getItem("sayfa-sesi-" + key); }
  catch { return null; }
}

function storeSetting(key, value) {
  try { localStorage.setItem("sayfa-sesi-" + key, value); }
  catch { /* The current tab can still use the setting. */ }
}

for (const [input, key] of [[el("pdf-fit"), "fit"], [el("pdf-theme"), "theme"]]) {
  const saved = readSetting(key);
  if ([...input.options].some(option => option.value === saved)) input.value = saved;
  reader.dataset[key] = input.value;
  input.addEventListener("change", () => {
    reader.dataset[key] = input.value;
    if (key === "fit") stage.scrollTo(0, 0);
    storeSetting(key, input.value);
  });
}

function isFullscreen() {
  return document.fullscreenElement === reader || reader.classList.contains("is-expanded");
}

function updateFullscreen() {
  const expanded = isFullscreen();
  if (expanded) closeYouTubePlayer();
  el("pdf-fullscreen").setAttribute("aria-pressed", String(expanded));
  el("pdf-fullscreen").textContent = expanded ? "Exit full screen" : "Full screen";
}

function leaveFullscreen() {
  if (document.fullscreenElement === reader) document.exitFullscreen().catch(() => {});
  reader.classList.remove("is-expanded");
  updateFullscreen();
}

el("pdf-fullscreen").addEventListener("click", async () => {
  if (isFullscreen()) {
    leaveFullscreen();
    return;
  }
  try {
    if (!reader.requestFullscreen) throw new Error("Fullscreen unavailable");
    await reader.requestFullscreen();
  } catch {
    if (opened) reader.classList.add("is-expanded");
  }
  updateFullscreen();
});
document.addEventListener("fullscreenchange", updateFullscreen);
document.addEventListener("keydown", event => {
  if (event.defaultPrevented || !opened || noteDialog.open || !library.hidden) return;
  if (event.key === "Escape" && isFullscreen()) leaveFullscreen();
  if (!reader.contains(event.target) || event.target.closest?.("input, select, textarea, button")) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const page = opened.page + (event.key === "ArrowRight" ? 1 : -1);
  if (page >= 1 && page <= opened.book.pageCount) goToPage(page);
});

let noteTarget;
el("page-note-open").addEventListener("click", async () => {
  const { book, page } = opened;
  const target = noteTarget = { path: "/books/" + book.id + "/notes/" + page };
  const field = noteForm.elements.text;
  const submit = noteForm.querySelector("[type=submit]");
  el("page-note-heading").textContent = "Page " + page + " note";
  field.value = "";
  field.disabled = submit.disabled = true;
  setFeedback(el("note-feedback"), "Loading note…");
  noteDialog.showModal();
  try {
    const note = await api(target.path);
    if (noteTarget !== target) return;
    field.value = note.text;
    field.disabled = submit.disabled = false;
    setFeedback(el("note-feedback"), "");
    field.focus();
  } catch (error) {
    if (noteTarget === target) setFeedback(el("note-feedback"), error.message);
  }
});
el("page-note-close").addEventListener("click", () => noteDialog.close());
noteDialog.addEventListener("close", () => { noteTarget = undefined; });
noteForm.addEventListener("submit", event => {
  event.preventDefault();
  const target = noteTarget;
  if (!target) return;
  const text = noteForm.elements.text.value;
  busy(event.submitter, "Saving…", async () => {
    await api(target.path, "PUT", { text });
    if (noteTarget === target) setFeedback(el("note-feedback"), "Note saved.");
  }, el("note-feedback"));
});

el("book-question-open").addEventListener("click", () => {
  if (!opened) return;
  const { book, page } = opened;
  questionForm.reset();
  questionResult.hidden = true;
  questionResult.replaceChildren();
  setFeedback(questionFeedback, "");
  for (const name of ["start", "end"]) questionForm.elements[name].max = book.pageCount;
  questionForm.elements.start.value = page;
  questionForm.elements.end.value = Math.min(page + 2, book.pageCount);
  questionDialog.showModal();
  questionForm.elements.question.focus();
});

questionDialog.addEventListener("close", () => {
  if (!questionDialog.open) opened?.questionRequest?.abort();
});

function modelFeedback(status) {
  switch (status) {
    case "unavailable": return "Could not reach Ollama. Start Ollama and try again.";
    case "model-missing": return "Ollama is running, but the selected model is missing.";
    case "timeout": return "The local model ran out of time.";
    case "busy": return "The local model is busy. Try again shortly.";
    case "invalid-response": return "The local model returned an incomplete result.";
    case "unverified-source": return "The local model's citations could not be verified.";
    default: return "The local model could not return a result.";
  }
}

questionForm.addEventListener("submit", event => {
  event.preventDefault();
  const state = opened;
  if (!state) return;
  const { start, end, question } = questionForm.elements;
  const payload = { start: start.valueAsNumber, end: end.valueAsNumber, question: question.value.trim() };
  state.questionRequest?.abort();
  const request = state.questionRequest = new AbortController();
  questionResult.hidden = true;
  questionResult.replaceChildren();
  void busy(event.submitter ?? questionForm.querySelector("[type=submit]"), "Preparing answer…", async () => {
    try {
      const result = await api("/books/" + state.book.id + "/questions", "POST", payload, false, request.signal);
      if (opened !== state || state.questionRequest !== request || !questionDialog.open) return;
      if (result.status !== "answered") {
        const message = result.status === "no-text" ? "The selected pages have no readable text. This PDF may be a scan."
          : result.status === "insufficient-source"
            ? "The selected pages do not provide enough information to answer." + (result.missing ? " " + result.missing : "")
            : modelFeedback(result.status);
        setFeedback(questionFeedback, message);
        return;
      }

      const list = document.createElement("ul");
      for (const source of result.sources) {
        const item = document.createElement("li");
        item.append(sourcePage(source.page, questionDialog), reviewText("blockquote", source.text));
        list.append(item);
      }
      questionResult.append(reviewText("h3", "Answer"), reviewText("p", result.answer),
        reviewText("h3", "Explanation"), reviewText("p", result.explanation), reviewText("h3", "Sources"), list);
      questionResult.hidden = false;
      setFeedback(questionFeedback, result.sources.length + " source pages found.");
    } catch (error) {
      if (!request.signal.aborted && opened === state && state.questionRequest === request) throw error;
    } finally {
      if (state.questionRequest === request) state.questionRequest = undefined;
    }
  }, questionFeedback);
});

function renderAudio(error = "") {
  el("uploaded-sound").textContent = isVideoOnlyPage()
    ? (activeYouTube ? "Go to YouTube player" : "Open YouTube player")
    : (soundOn ? "Pause" : "Play");
  el("uploaded-stop").disabled = !soundOn && !playing && !activeYouTube;
  let status = "Stopped";
  if (soundOn) status = playing ? (player.paused ? "Loading track…" : "Music playing") : "Waiting for a track on this page";
  else if (playing) status = "Paused";
  if (activeYouTube) status = "Use the YouTube player to control playback and volume.";
  else if (!playing && !el("scene-links").hidden) status = "This page has a YouTube video.";
  el("uploaded-sound-status").textContent = error || status;
  const track = playing ?? lastTrack;
  const details = el("uploaded-track");
  details.hidden = !track;
  if (!track) return;
  el("uploaded-track-label").textContent = playing && soundOn ? "Now playing" : "Last played";
  el("uploaded-track-title").textContent = track.title;
  el("uploaded-track-credit").textContent = track.artist + (track.editor ? " · Playlist by " + track.editor : "");
  el("uploaded-track-reason").textContent = track.reason;
  el("uploaded-track-source").href = track.sourceUrl;
  el("uploaded-track-license").href = track.licenseUrl;
  el("uploaded-track-license").textContent = track.license;
}

function stopAudio() {
  ++playbackVersion;
  pendingTracks = [];
  pausedOnPage = undefined;
  player.pause();
  if (player.hasAttribute("src")) {
    player.removeAttribute("src");
    player.load();
  }
  playing = undefined;
  el("uploaded-track").open = false;
  renderAudio();
}

function pageAudioCues() {
  if (!opened) return [];
  const list = opened.lists.find(item => item.id === opened.book.activePlaylist);
  const exact = opened.mentions.get(opened.page) ?? [];
  const exactIds = new Set(exact.map(cue => cue.trackId));
  const pageCues = list?.tracks.filter(cue => cue.page === opened.page && cue.trackId && !exactIds.has(cue.trackId)) ?? [];
  return [
    ...exact.map(cue => ({ ...cue, editor: null })),
    ...pageCues.map(cue => ({ ...cue, editor: list?.author }))
  ];
}

function playPage() {
  if (!soundOn || !opened) return;
  const cues = pageAudioCues();
  if (!cues.length) {
    renderAudio();
    return;
  }
  stopAudio();
  pendingTracks = cues.map(cue => ({
    ...opened.tracks.get(cue.trackId), reason: cue.reason, editor: cue.editor
  })).filter(track => track.audioUrl);
  playNext();
}

function playNext() {
  const track = pendingTracks.shift();
  if (!track || !soundOn) {
    playing = undefined;
    renderAudio();
    return;
  }
  el("uploaded-track").open = false;
  playing = track;
  player.src = track.audioUrl;
  startPlayback();
}

function startPlayback() {
  const track = playing;
  const version = ++playbackVersion;
  renderAudio();
  player.play().then(() => {
    if (version !== playbackVersion) return;
    lastTrack = track;
    storeSetting("recent-tracks", JSON.stringify([track.id, ...recentTracks().filter(id => id !== track.id)].slice(0, 8)));
    renderAudio();
  }).catch(() => {
    if (version !== playbackVersion) return;
    playing = undefined;
    if (pendingTracks.length) playNext();
    else renderAudio("Could not play the track.");
  });
}

player.addEventListener("ended", () => { if (soundOn) playNext(); });
player.addEventListener("error", () => {
  if (!soundOn || !playing || !player.error) return;
  ++playbackVersion;
  playing = undefined;
  if (pendingTracks.length) playNext();
  else renderAudio("The audio connection was lost.");
});
el("uploaded-sound").addEventListener("click", () => {
  if (!opened) return;
  if (isVideoOnlyPage()) {
    if (activeYouTube) el("youtube-player-title").focus();
    else el("scene-links").firstElementChild?.click();
    return;
  }
  if (activeYouTube) closeYouTubePlayer();
  soundOn = !soundOn;
  if (!soundOn) {
    ++playbackVersion;
    pausedOnPage = opened.page;
    player.pause();
    renderAudio();
    return;
  }
  const resume = pausedOnPage === opened.page && playing;
  pausedOnPage = undefined;
  if (resume) startPlayback();
  else playPage();
});
el("uploaded-stop").addEventListener("click", () => {
  soundOn = false;
  closeYouTubePlayer();
  stopAudio();
});

const volume = el("uploaded-volume");
const savedVolume = readSetting("volume");
if (savedVolume !== null && /^\d{1,3}$/.test(savedVolume)) volume.value = savedVolume;
function updateVolume() {
  player.volume = volume.valueAsNumber / 100;
  previewPlayer.volume = Math.min(player.volume, 0.45);
  el("uploaded-volume-value").value = volume.value + "%";
}
updateVolume();
volume.addEventListener("input", () => {
  updateVolume();
  storeSetting("volume", volume.value);
});

async function refreshLists(state) {
  const lists = await api("/books/" + state.book.id + "/playlists");
  if (opened !== state) return;
  state.lists = lists;
  renderLists();
}

function renderLists() {
  const state = opened;
  const container = el("saved-playlists");
  const community = state.tab === "community";
  renderYouTubeLinks();
  el("book-recommended").setAttribute("aria-pressed", String(!community));
  el("book-community").setAttribute("aria-pressed", String(community));
  const lists = state.lists.filter(list => !community || list.shared);
  container.replaceChildren();
  if (!lists.length) {
    const empty = document.createElement("p");
    empty.className = "library-status";
    empty.textContent = community ? "There are no shared playlists for this PDF." : "Create a playlist or analyze this chapter.";
    container.append(empty);
  }

  for (const list of lists) {
    const row = document.createElement("div");
    row.className = "saved-list-row";
    const button = el("playlist-template").content.firstElementChild.cloneNode(true);
    const art = button.querySelector(".playlist-art");
    art.dataset.art = list.origin === "manual" ? "paper" : "strings";
    art.firstElementChild.textContent = "♫";
    if (list.coverVersion != null) {
      const cover = document.createElement("img");
      cover.alt = "";
      cover.addEventListener("error", () => cover.remove(), { once: true });
      cover.src = playlistCoverUrl(state, list);
      art.append(cover);
    }
    button.querySelector("strong").textContent = list.name;
    button.querySelector(".playlist-text > span").textContent = list.author + " · " + (origins[list.origin] ?? "");
    button.setAttribute("aria-pressed", String(list.id === state.book.activePlaylist));
    button.addEventListener("click", async () => {
      button.disabled = true;
      el("playlist-feedback").textContent = "";
      try {
        await selectList(state, list.id);
      } catch (error) {
        el("playlist-feedback").textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
    row.append(button);
    if (list.owned) {
      row.append(actionMenu(list.name, [
        ["Edit", button => {
          button.closest("details").open = false;
          openPlaylistEditor(list);
        }],
        [list.shared ? "Stop sharing" : "Share", button => busy(button, "Please wait…", async () => {
          await api("/playlists/" + list.id + "/sharing", "PUT", { shared: !list.shared });
          await refreshLists(state);
          if (opened === state) el("playlist-feedback").textContent = list.shared ? "Your playlist is now private." : "The playlist is now shared with readers who have the same PDF.";
        }, el("playlist-feedback"))],
        ["Delete", button => busy(button, "Please wait…", async () => {
          await api("/playlists/" + list.id, "DELETE");
          if (opened !== state) return;
          if (state.book.activePlaylist === list.id) {
            state.book.activePlaylist = null;
            stopAudio();
          }
          await refreshLists(state);
          if (opened === state) el("playlist-feedback").textContent = "Playlist deleted.";
        }, el("playlist-feedback"))]
      ]));
    }
    container.append(row);
  }
}

function pageVideos() {
  if (!opened) return [];
  const list = opened.lists.find(item => item.id === opened.book.activePlaylist);
  return (list?.tracks ?? []).filter(cue => cue.page === opened.page && /^[A-Za-z0-9_-]{11}$/.test(cue.youTubeVideoId ?? ""));
}

function isVideoOnlyPage() {
  return !playing && pageVideos().length > 0 && pageAudioCues().length === 0;
}

function watchUrl(cue, withTime = true) {
  const url = new URL("https://www.youtube.com/watch");
  url.searchParams.set("v", cue.youTubeVideoId);
  if (withTime && cue.startSeconds) url.searchParams.set("t", cue.startSeconds + "s");
  return url.href;
}

async function lookupVideoTitle(url) {
  if (!videoTitleRequests.has(url)) {
    if (videoTitleRequests.size >= 80) videoTitleRequests.delete(videoTitleRequests.keys().next().value);
    const request = api("/youtube/title", "POST", { url }).catch(() => null);
    videoTitleRequests.set(url, request);
  }
  const request = videoTitleRequests.get(url);
  const metadata = await request;
  if (!metadata?.title && videoTitleRequests.get(url) === request) videoTitleRequests.delete(url);
  return metadata;
}

function videoKey(cue) {
  return [opened.book.id, opened.book.activePlaylist, cue.page, cue.youTubeVideoId, cue.startSeconds ?? 0].join(":");
}

function renderYouTubeLinks() {
  const container = el("scene-links");
  const links = pageVideos();
  if (activeYouTube && !links.some(cue => videoKey(cue) === activeYouTube.key)) closeYouTubePlayer();
  container.hidden = !links.length;
  container.replaceChildren();
  for (const [index, cue] of links.entries()) {
    const fallback = cue.youTubeLabel || (links.length === 1 ? "YouTube video" : "YouTube video " + (index + 1));
    const button = reviewText("button", fallback, "page-button youtube-cue-button");
    button.type = "button";
    button.setAttribute("aria-label", fallback + " · Open YouTube player");
    button.addEventListener("click", () => openYouTubePlayer(cue, button));
    container.append(button);
    lookupVideoTitle(watchUrl(cue, false)).then(metadata => {
      if (!button.isConnected || !metadata?.title) return;
      button.textContent = metadata.title;
      button.setAttribute("aria-label", metadata.title + " · Open YouTube player");
    });
  }
  renderAudio();
}

const youtubePanel = el("youtube-player-panel");
const youtubeHost = el("youtube-player-frame");
const videoObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (activeYouTube?.frame !== entry.target) continue;
    if (entry.isIntersecting) activeYouTube.wasVisible = true;
    else if (activeYouTube.wasVisible) closeYouTubePlayer();
  }
}) : null;

async function openYouTubePlayer(cue, trigger) {
  const key = videoKey(cue);
  if (document.fullscreenElement === reader) await document.exitFullscreen().catch(() => {});
  else if (isFullscreen()) leaveFullscreen();
  if (!opened || isFullscreen() || !pageVideos().some(item => videoKey(item) === key)) return;

  closeYouTubePlayer();
  const title = trigger.textContent || "YouTube video";
  const frame = document.createElement("iframe");
  frame.title = title + " · YouTube";
  frame.allow = "encrypted-media; picture-in-picture; fullscreen";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";

  const embed = new URL("https://www.youtube-nocookie.com/embed/" + cue.youTubeVideoId);
  embed.searchParams.set("autoplay", "0");
  embed.searchParams.set("playsinline", "1");
  if (cue.startSeconds) embed.searchParams.set("start", cue.startSeconds);
  frame.src = embed.href;

  activeYouTube = { key, trigger, frame, wasVisible: false };
  soundOn = false;
  stopAudio();
  el("youtube-player-title").textContent = title;
  el("youtube-player-external").href = watchUrl(cue);
  youtubeHost.replaceChildren(frame);
  youtubePanel.hidden = false;
  youtubePanel.scrollIntoView({ block: "nearest" });
  el("youtube-player-title").focus({ preventScroll: true });
  videoObserver?.observe(frame);
}

function closeYouTubePlayer(restoreFocus = false) {
  if (!activeYouTube) return;
  const { frame, trigger } = activeYouTube;
  activeYouTube = undefined;
  videoObserver?.unobserve(frame);
  youtubeHost.replaceChildren();
  youtubePanel.hidden = true;
  renderAudio();
  if (restoreFocus) (trigger.isConnected ? trigger : el("page-number")).focus();
}

el("youtube-player-close").addEventListener("click", () => closeYouTubePlayer(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) closeYouTubePlayer(); });

async function selectList(state, id) {
  if (state.book.activePlaylist === id) return;
  await api("/books/" + state.book.id + "/active-playlist", "PUT", { playlistId: id });
  if (opened !== state) return;
  state.book.activePlaylist = id;
  renderLists();
  stopAudio();
  playPage();
}

for (const tab of ["recommended", "community"]) {
  el("book-" + tab).addEventListener("click", () => {
    opened.tab = tab;
    renderLists();
  });
}

function stopTrackPreview() {
  if (!trackPreview) return;
  const { timer, button, track, feedback } = trackPreview;
  trackPreview = undefined;
  clearTimeout(timer);
  previewPlayer.pause();
  if (previewPlayer.hasAttribute("src")) {
    previewPlayer.removeAttribute("src");
    previewPlayer.load();
  }
  player.muted = false;
  feedback.textContent = "";
  button.textContent = "▶";
  button.setAttribute("aria-label", track.title + " preview: play");
}

function previewTrack(track, button, feedback, hover = false) {
  const stop = !hover && trackPreview?.button === button && trackPreview.playing;
  stopTrackPreview();
  feedback.textContent = "";
  if (stop) return;

  const request = trackPreview = { track, button, feedback, hover };
  function start() {
    previewPlayer.src = track.audioUrl;
    if (!hover) feedback.textContent = "Loading preview…";
    request.timer = setTimeout(() => failPreview(request, "The audio source did not respond. Try again."), 10000);
    previewPlayer.play().then(() => {
      if (trackPreview !== request) return;
      clearTimeout(request.timer);
      feedback.textContent = "";
      request.playing = true;
      player.muted = true;
      if (activeYouTube) closeYouTubePlayer();
      button.textContent = "■";
      button.setAttribute("aria-label", track.title + " preview: stop");
      request.timer = setTimeout(stopTrackPreview, 8000);
    }).catch(error => {
      failPreview(request, error.name === "NotAllowedError"
        ? "Press ▶ next to the track to listen."
        : "Could not play this preview.");
    });
  }
  if (hover) request.timer = setTimeout(start, 220);
  else start();
}

function failPreview(request, message) {
  if (trackPreview !== request) return;
  stopTrackPreview();
  request.feedback.textContent = message;
}

function closeTrackPicker() {
  if (!openTrackPicker) return;
  openTrackPicker.open = false;
  openTrackPicker = undefined;
  stopTrackPreview();
}

previewPlayer.addEventListener("ended", stopTrackPreview);
previewPlayer.addEventListener("error", () => {
  if (!trackPreview || !previewPlayer.error) return;
  failPreview(trackPreview, "Could not reach the audio source.");
});
document.addEventListener("click", event => {
  if (openTrackPicker && !openTrackPicker.contains(event.target)) closeTrackPicker();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  closeTrackPicker();
  stopTrackPreview();
});

function trackPreviewButton(track, hoverTarget, feedback, className) {
  const preview = reviewText("button", "▶", className);
  preview.type = "button";
  preview.setAttribute("aria-label", track.title + " preview: play");
  preview.addEventListener("click", () => previewTrack(track, preview, feedback));
  hoverTarget.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") previewTrack(track, preview, feedback, true);
  });
  hoverTarget.addEventListener("pointerleave", () => {
    if (trackPreview?.button === preview && trackPreview.hover) stopTrackPreview();
  });
  return preview;
}

function trackPicker(tracks, trackId) {
  const field = reviewText("div", "Track", "track-picker-field");
  const picker = document.createElement("details");
  picker.className = "track-picker";
  const summary = document.createElement("summary");
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "track";
  const options = document.createElement("ul");
  options.className = "track-picker-options";
  options.setAttribute("aria-label", "Catalog tracks");
  const feedback = reviewText("p", "", "library-status");
  feedback.setAttribute("role", "status");
  const choices = new Map();
  let selected;

  function select(track) {
    choices.get(selected)?.removeAttribute("aria-current");
    choices.get(track.id).setAttribute("aria-current", "true");
    selected = input.value = track.id;
    summary.textContent = track.title;
    summary.setAttribute("aria-label", "Track: " + track.title);
  }

  for (const track of tracks.values()) {
    const option = document.createElement("li");
    const choice = reviewText("button", track.title, "track-picker-choice");
    choice.type = "button";
    choice.addEventListener("click", () => {
      select(track);
      closeTrackPicker();
      summary.focus();
    });
    choices.set(track.id, choice);
    option.append(choice, trackPreviewButton(track, option, feedback, "track-picker-preview"));
    options.append(option);
  }
  select(tracks.get(trackId) ?? tracks.values().next().value);
  picker.addEventListener("toggle", () => {
    if (picker.open) {
      if (openTrackPicker !== picker) closeTrackPicker();
      openTrackPicker = picker;
      feedback.textContent = "";
      options.scrollTop = choices.get(selected).parentElement.offsetTop;
    } else if (openTrackPicker === picker) closeTrackPicker();
  });
  picker.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !picker.open) return;
    event.preventDefault();
    closeTrackPicker();
    summary.focus();
  });
  picker.append(summary, options, feedback);
  field.append(picker, input);
  return field;
}

function addCueRow(cue = {}, form = listForm) {
  const rows = form.querySelector("[data-cue-rows]");
  const youtube = cue.youTubeUrl !== undefined;
  if (rows.childElementCount >= 24 || (!youtube && !opened.tracks.size)) return false;
  const row = document.createElement("div");
  row.className = youtube ? "cue-row youtube-cue" : "cue-row";
  const pageLabel = document.createElement("label");
  pageLabel.append("Page");
  const input = document.createElement("input");
  input.name = "page";
  input.type = "number";
  input.min = 1;
  input.max = opened.book.pageCount;
  input.value = cue.page ?? opened.page;
  input.required = true;
  pageLabel.append(input);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "text-button";
  remove.textContent = "Remove";
  remove.addEventListener("click", () => {
    if (openTrackPicker && row.contains(openTrackPicker)) closeTrackPicker();
    row.remove();
    if (form === listForm) updateDraftButton();
  });
  if (youtube) {
    const timeLabel = document.createElement("label");
    timeLabel.append("Start time in seconds (optional)");
    const timestamp = document.createElement("input");
    timestamp.type = "number";
    timestamp.name = "seconds";
    timestamp.min = 0;
    timestamp.max = 86400;
    timestamp.value = cue.startSeconds ?? "";
    timeLabel.append(timestamp);
    row.append(pageLabel, videoEditor(cue), timeLabel, remove);
  } else {
    row.append(pageLabel, trackPicker(opened.tracks, cue.trackId), remove);
  }
  rows.append(row);
  if (form === listForm) updateDraftButton();
  return true;
}

function videoEditor(cue) {
  const section = document.createElement("div");
  section.className = "youtube-editor";
  const title = reviewText("strong", cue.youTubeLabel || "YouTube video", "youtube-editor-title");
  const details = document.createElement("details");
  const summary = reviewText("summary", cue.youTubeUrl ? "Edit link" : "Add link");
  details.open = !cue.youTubeUrl;
  const url = document.createElement("input");
  url.type = "url";
  url.name = "youtube";
  url.value = cue.youTubeUrl;
  url.maxLength = 1000;
  url.required = true;
  const urlLabel = reviewText("label", "YouTube link");
  urlLabel.append(url);
  const label = document.createElement("input");
  label.name = "youtube-label";
  label.maxLength = 180;
  label.value = cue.youTubeLabel ?? "";
  const labelField = reviewText("label", "Display name if the title is unavailable");
  labelField.append(label);
  const lookup = reviewText("button", "Fetch title", "text-button");
  lookup.type = "button";
  const status = reviewText("p", "", "library-status");
  status.setAttribute("role", "status");
  let resolvedTitle;
  let lookupVersion = 0;
  let titleTimer;

  function displayTitle() {
    title.textContent = resolvedTitle || label.value.trim() || "YouTube video";
  }

  async function resolveTitle(closeOnSuccess = false) {
    clearTimeout(titleTimer);
    const value = url.value.trim();
    const version = ++lookupVersion;
    resolvedTitle = undefined;
    displayTitle();
    status.textContent = "";
    if (!value || !url.checkValidity()) return;
    status.textContent = "Fetching video title…";
    const result = await lookupVideoTitle(value);
    if (version !== lookupVersion || url.value.trim() !== value || !section.isConnected) return;
    resolvedTitle = result?.title;
    displayTitle();
    status.textContent = resolvedTitle ? "" : "Could not fetch the title. You can enter a name for this video.";
    if (resolvedTitle) {
      summary.textContent = "Edit link";
      if (closeOnSuccess || !details.contains(document.activeElement)) {
        details.open = false;
        if (closeOnSuccess) summary.focus();
      }
    }
  }

  url.addEventListener("input", () => {
    clearTimeout(titleTimer);
    ++lookupVersion;
    resolvedTitle = undefined;
    status.textContent = "";
    displayTitle();
    if (url.value && url.validity.valid) titleTimer = setTimeout(() => resolveTitle(), 350);
  });
  url.addEventListener("change", () => resolveTitle());
  label.addEventListener("input", displayTitle);
  lookup.addEventListener("click", () => resolveTitle(true));
  details.append(summary, urlLabel, lookup, labelField, status);
  section.append(title, details);
  if (cue.youTubeUrl) queueMicrotask(() => resolveTitle());
  return section;
}

function updateDraftButton() {
  const count = el("cue-rows").childElementCount;
  el("analysis-draft-link").hidden = count === 0;
  el("analysis-draft-link").textContent = "Open draft (" + count + ")";
}

function cuePayload(row) {
  const page = row.querySelector("[name=page]").valueAsNumber;
  const track = row.querySelector("[name=track]");
  if (track) return { page, trackId: track.value };
  const seconds = row.querySelector("[name=seconds]");
  return {
    page,
    youTubeUrl: row.querySelector("[name=youtube]").value.trim(),
    startSeconds: seconds.value ? seconds.valueAsNumber : null,
    youTubeLabel: row.querySelector("[name=youtube-label]").value.trim() || null
  };
}

function addManualCue(cue) {
  if (!addCueRow(cue)) setFeedback(el("draft-feedback"), "A playlist can have up to 24 entries.");
  else setFeedback(el("draft-feedback"), "");
}

function playlistCoverUrl(state, list) {
  return "/api/books/" + state.book.id + "/playlists/" + list.id + "/cover?v=" + list.coverVersion;
}

function showCoverPreview(form) {
  const preview = form.querySelector("[data-cover-preview]");
  if (preview.src.startsWith("blob:")) URL.revokeObjectURL(preview.src);
  const file = form.elements.cover.files[0];
  const saved = form.elements.removeCover?.checked ? "" : form.dataset.savedCover;
  const src = file ? URL.createObjectURL(file) : saved;
  preview.hidden = !src;
  if (src) preview.src = src;
  else preview.removeAttribute("src");
}

for (const form of [listForm, editForm]) {
  form.elements.cover.addEventListener("change", () => {
    if (form.elements.removeCover && form.elements.cover.files.length) form.elements.removeCover.checked = false;
    showCoverPreview(form);
  });
}
editForm.elements.removeCover.addEventListener("change", () => {
  if (editForm.elements.removeCover.checked) editForm.elements.cover.value = "";
  showCoverPreview(editForm);
});

async function encodePlaylistCover(form) {
  const file = form.elements.cover.files[0];
  if (!file) return form.elements.removeCover?.checked ? "" : undefined;
  if (file.size > 12 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a JPG, PNG, or WebP image up to 12 MB.");
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Could not open this image. Choose a different file."); });
  try {
    if (bitmap.width * bitmap.height > 40000000) throw new Error("The cover image resolution is too high.");
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(512, side);
    const context = canvas.getContext("2d");
    context.fillStyle = "#292435";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .78).split(",", 2)[1];
  } finally {
    bitmap.close();
  }
}

el("new-cue").addEventListener("click", () => addManualCue({}));
el("new-youtube-cue").addEventListener("click", () => addManualCue({ youTubeUrl: "" }));

function openPlaylistEditor(list) {
  editingPlaylist = { state: opened, id: list.id };
  editForm.reset();
  editForm.dataset.savedCover = list.coverVersion == null ? "" : playlistCoverUrl(opened, list);
  el("edit-remove-cover").hidden = !editForm.dataset.savedCover;
  showCoverPreview(editForm);
  editForm.elements.name.value = list.name;
  editForm.querySelector("[data-cue-rows]").replaceChildren();
  setFeedback(el("playlist-edit-feedback"), "");
  for (const cue of list.tracks) {
    const entry = cue.youTubeVideoId
      ? { page: cue.page, youTubeUrl: watchUrl(cue, false), startSeconds: cue.startSeconds, youTubeLabel: cue.youTubeLabel }
      : cue;
    addCueRow(entry, editForm);
  }
  editDialog.showModal();
  editForm.elements.name.focus();
}

el("edit-new-cue").addEventListener("click", () => {
  if (!addCueRow({}, editForm)) setFeedback(el("playlist-edit-feedback"), "A playlist can have up to 24 entries.");
});
el("edit-new-youtube").addEventListener("click", () => {
  if (!addCueRow({ youTubeUrl: "" }, editForm)) setFeedback(el("playlist-edit-feedback"), "A playlist can have up to 24 entries.");
});
editDialog.addEventListener("close", () => {
  if (openTrackPicker && editDialog.contains(openTrackPicker)) closeTrackPicker();
  editForm.reset();
  delete editForm.dataset.savedCover;
  showCoverPreview(editForm);
  editingPlaylist = undefined;
});
el("create-book-playlist").addEventListener("toggle", event => {
  if (!event.currentTarget.open && openTrackPicker && listForm.contains(openTrackPicker)) closeTrackPicker();
});
editForm.addEventListener("submit", event => {
  event.preventDefault();
  const target = editingPlaylist;
  if (!target || target.state !== opened) return;
  const payload = playlistPayload(editForm);
  if (!payload.tracks.length) {
    setFeedback(el("playlist-edit-feedback"), "Add at least one entry to the playlist.");
    return;
  }
  busy(event.submitter, "Saving…", async () => {
    payload.cover = await encodePlaylistCover(editForm);
    if (editingPlaylist !== target || opened !== target.state) return;
    await api("/books/" + target.state.book.id + "/playlists/" + target.id, "PUT", payload);
    await refreshLists(target.state);
    if (target.state !== opened) return;
    if (opened.book.activePlaylist === target.id && soundOn) {
      stopAudio();
      playPage();
    }
    if (editingPlaylist === target) editDialog.close();
    setFeedback(el("playlist-feedback"), "Playlist updated.");
  }, el("playlist-edit-feedback"));
});

function playlistPayload(form) {
  return { name: form.elements.name.value, tracks: [...form.querySelector("[data-cue-rows]").children].map(cuePayload) };
}

listForm.addEventListener("submit", event => {
  event.preventDefault();
  const state = opened;
  const payload = playlistPayload(listForm);
  if (!payload.tracks.length) {
    setFeedback(el("draft-feedback"), "Add a catalog track or a YouTube link first.");
    return;
  }
  busy(event.submitter, "Saving…", async () => {
    payload.cover = await encodePlaylistCover(listForm);
    if (opened !== state) return;
    const { id } = await api("/books/" + state.book.id + "/playlists", "POST", payload);
    await refreshLists(state);
    await selectList(state, id);
    if (opened !== state) return;
    listForm.reset();
    showCoverPreview(listForm);
    el("cue-rows").replaceChildren();
    updateDraftButton();
    setFeedback(el("analysis-draft-status"), "");
    setFeedback(el("playlist-feedback"), "Playlist saved and selected.");
    el("create-book-playlist").open = false;
  }, el("draft-feedback"));
});

function recentTracks() {
  try {
    const value = JSON.parse(readSetting("recent-tracks") ?? "[]");
    return Array.isArray(value) ? value.filter(id => typeof id === "string").slice(0, 8) : [];
  } catch { return []; }
}

analysisForm.addEventListener("submit", event => {
  event.preventDefault();
  const state = opened;
  if (!state) return;
  const button = event.submitter ?? el("analysis-quick");
  const detailed = button.id === "analysis-deep";
  const data = new FormData(analysisForm);
  const payload = { start: Number(data.get("start")), end: Number(data.get("end")), style: data.get("style"), recentTracks: recentTracks() };
  state.analysisRequest?.abort();
  const request = state.analysisRequest = new AbortController();
  const path = "/books/" + state.book.id + "/analysis";
  const reviewStatus = el("analysis-review-status");
  const isCurrent = () => opened === state && state.analysisRequest === request;
  setFeedback(reviewStatus, "");
  busy(button, detailed ? "Local AI is working…" : "Analyzing…", async () => {
    try {
      const { result } = await api(path + "/quick", "POST", payload, false, request.signal);
      if (!isCurrent()) return;
      state.analysisResult = result;
      showAnalysis(result);
      if (!document.querySelector("dialog[open]") && !isFullscreen()) analysisReview.showModal();
      if (!detailed || result.engine === "no-text") return;

      setFeedback(reviewStatus, "Quick analysis is ready. Local AI is preparing more details…");
      const reading = await api(path, "POST", payload, false, request.signal);
      if (!isCurrent()) return;
      state.analysisResult = reading.result;
      showAnalysis(reading.result);
      setFeedback(reviewStatus, reading.result.engine === "rules"
        ? modelFeedback(reading.result.modelStatus) + " Showing quick analysis."
        : "Local AI details are ready.");
    } catch (error) {
      if (!request.signal.aborted && isCurrent()) {
        setFeedback(reviewStatus, detailed ? error.message : "");
        throw error;
      }
    } finally {
      if (state.analysisRequest === request) state.analysisRequest = undefined;
    }
  }, el("analysis-feedback"));
});

el("analysis-review-open").addEventListener("click", () => analysisReview.showModal());
analysisReview.addEventListener("close", () => {
  if (trackPreview && analysisReview.contains(trackPreview.button)) stopTrackPreview();
});
el("analysis-draft-link").addEventListener("click", () => {
  analysisReview.close();
  const form = el("create-book-playlist");
  form.open = true;
  listForm.elements.name.focus();
});

function stageSceneCue(cue) {
  const feedback = el("analysis-draft-status");
  const exists = [...el("cue-rows").children].map(cuePayload)
    .some(item => item.page === cue.page && item.trackId === cue.trackId &&
      item.youTubeUrl === cue.youTubeUrl && (item.startSeconds ?? null) === (cue.startSeconds ?? null));
  if (exists) {
    setFeedback(feedback, "This entry is already in the draft.");
    return;
  }
  if (!addCueRow(cue)) {
    setFeedback(feedback, "A draft can have up to 24 entries.");
    return;
  }
  if (!listForm.elements.name.value.trim()) listForm.elements.name.value = "Scene playlist";
  setFeedback(feedback, "Page " + cue.page + " added to the draft.");
}

function reviewText(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

function sourcePage(page, dialog = analysisReview) {
  const button = reviewText("button", "Page " + page, "text-button");
  button.type = "button";
  button.addEventListener("click", () => {
    dialog.close();
    goToPage(page);
    el("page-number").focus();
  });
  return button;
}

function sceneCard(scene) {
  const card = document.createElement("article");
  card.className = "scene-card";
  const range = scene.start === scene.end ? "Page " + scene.start : "Page " + scene.start + "–" + scene.end;
  const source = scene.inferredByRules ? "Rule-based scene" : scene.evidence ? "Local AI interpretation" : "";
  card.append(reviewText("p", [range, scene.mood, scene.energy, source].filter(Boolean).join(" · "), "scene-meta"),
    reviewText("h4", scene.title));
  if (scene.description !== scene.evidence) card.append(reviewText("p", scene.description));
  const cueLabel = reviewText("p", "Music starts on ", "scene-cue-page");
  cueLabel.append(sourcePage(scene.cuePage));
  card.append(cueLabel);
  if (scene.cueReason) card.append(reviewText("p", scene.cueReason));
  if (scene.evidence) card.append(reviewText("blockquote", scene.evidence, "scene-evidence"));

  const options = document.createElement("ul");
  options.className = "scene-options";
  for (const [index, option] of scene.options.entries()) {
    const track = opened.tracks.get(option.trackId);
    if (!track) continue;
    const row = document.createElement("li");
    const credit = document.createElement("div");
    credit.append(reviewText("strong", track.title),
      reviewText("p", track.artist + " · " + option.reason, "scene-meta"));
    const source = reviewText("a", "Source", "pdf-link");
    source.href = track.sourceUrl;
    const license = reviewText("a", track.license, "pdf-link");
    license.href = track.licenseUrl;
    for (const link of [source, license]) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    const attributions = document.createElement("div");
    attributions.className = "scene-credits";
    attributions.append(source, license);
    const feedback = reviewText("p", "", "library-status");
    feedback.setAttribute("role", "status");
    credit.append(attributions, feedback);
    const add = reviewText("button", "Add to draft", "page-button");
    add.type = "button";
    add.setAttribute("aria-label", track.title + ": add to draft");
    add.addEventListener("click", () => stageSceneCue({ page: option.page, trackId: option.trackId }));
    if (option.exact) {
      const mention = reviewText("p", "Mentioned in the text ", "scene-exact");
      mention.append(sourcePage(option.page));
      credit.prepend(mention);
    } else if (index === 0) credit.prepend(reviewText("p", "Top suggestion", "scene-exact"));
    const actions = document.createElement("div");
    actions.className = "scene-option-actions";
    actions.append(trackPreviewButton(track, row, feedback, "page-button scene-preview"), add);
    row.append(credit, actions);
    options.append(row);
  }
  card.append(options, sceneYouTubeForm(scene.cuePage));
  return card;
}

function sceneYouTubeForm(page) {
  const details = document.createElement("details");
  details.className = "scene-video";
  const form = document.createElement("form");
  form.className = "library-form";
  const url = document.createElement("input");
  url.name = "youtube";
  url.type = "url";
  url.required = true;
  url.maxLength = 1000;
  url.placeholder = "https://youtu.be/…";
  const urlLabel = reviewText("label", "YouTube link");
  urlLabel.append(url);
  const seconds = document.createElement("input");
  seconds.type = "number";
  seconds.min = 0;
  seconds.max = 86400;
  const timeLabel = reviewText("label", "Start time in seconds (optional)");
  timeLabel.append(seconds);
  const add = reviewText("button", "Add link to draft", "page-button");
  add.type = "submit";
  form.append(urlLabel, timeLabel, add);
  form.addEventListener("submit", event => {
    event.preventDefault();
    stageSceneCue({ page, youTubeUrl: url.value.trim(), startSeconds: seconds.value ? seconds.valueAsNumber : null });
  });
  details.append(reviewText("summary", "Add YouTube link"), form);
  return details;
}

function showAnalysis(result) {
  const container = el("analysis-result");
  if (trackPreview && container.contains(trackPreview.button)) stopTrackPreview();
  container.replaceChildren();
  const range = result.startPage == null ? "" : "Page " + result.startPage +
    (result.endPage === result.startPage ? "" : "–" + result.endPage) + " · ";
  container.append(reviewText("p", range + [result.mood, origins[result.engine]].filter(Boolean).join(" · "), "scene-meta"),
    reviewText("h3", "Chapter summary"));
  if (result.summaryFromModel || !result.sourcePassages?.length) {
    container.append(reviewText("p", result.summary, "scene-summary"));
  }
  if (result.sourcePassages?.length) {
    const passages = document.createElement("ul");
    passages.className = "analysis-passages";
    for (const passage of result.sourcePassages) {
      const item = document.createElement("li");
      item.append(sourcePage(passage.page), reviewText("p", passage.text));
      passages.append(item);
    }
    if (result.summaryFromModel) {
      const details = document.createElement("details");
      details.className = "analysis-sources";
      details.append(reviewText("summary", "Source pages"), passages);
      container.append(details);
    } else container.append(reviewText("p", "Summary excerpts from the selected pages", "scene-meta"), passages);
  }
  if (result.highlights?.length) {
    const highlights = document.createElement("ol");
    highlights.className = "scene-highlights";
    for (const highlight of result.highlights) {
      const item = document.createElement("li");
      item.append(sourcePage(highlight.page), reviewText("p", highlight.detail));
      if (highlight.evidence) item.append(reviewText("blockquote", highlight.evidence));
      highlights.append(item);
    }
    container.append(reviewText("h3", "Highlights"), highlights);
  }
  if (result.scenes?.length) {
    const scenes = document.createElement("div");
    scenes.className = "scene-grid";
    for (const scene of result.scenes) scenes.append(sceneCard(scene));
    container.append(reviewText("h3", "Scenes and music"), scenes);
  }
  if (result.questions?.length) {
    const questions = document.createElement("ul");
    for (const question of result.questions) {
      const item = document.createElement("li");
      item.textContent = question;
      questions.append(item);
    }
    container.append(reviewText("h3", "Review questions"), questions);
  }
  if (result.missing?.length) {
    const missing = document.createElement("ul");
    for (const mention of result.missing) {
      const item = document.createElement("li");
      item.append(sourcePage(mention.page), document.createTextNode(" · " + mention.title));
      missing.append(item);
    }
    container.append(reviewText("h3", "Track mentions outside the catalog"), missing);
  }
  el("analysis-review-open").hidden = false;
}

const readingRoom = createRoomController({ api, busy, openLibrary, openReader: () => navigate("/"), openBook, goToPage,
  currentBook: () => opened });
showScreen();
