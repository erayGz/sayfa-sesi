const el = id => document.getElementById(id);
const library = el("library-dialog");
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
const player = new Audio();
player.preload = "none";
const previewPlayer = new Audio();
previewPlayer.preload = "none";
const kinds = { novel: "Roman", manga: "Manga", technical: "Teknik kitap" };
const origins = { manual: "Okur listesi", ollama: "Yerel AI", mixed: "Yerel AI ve kurallı analiz", rules: "Kurallı öneri", "no-text": "Metin bulunamadı" };

let register = false;
let pdfModule;
let opened;
let editingPlaylist;
let activeYouTube;
const videoTitleRequests = new Map();
let showingTrash = false;
const progressWrites = new Map();
let soundOn = false;
let pausedOnPage;
let openTrackPicker;
let trackPreview;
let playing;
let lastTrack;
let pendingTracks = [];
let playbackVersion = 0;

async function api(path, method = "GET", body, keepalive = false) {
  const headers = {};
  if (method !== "GET") headers["X-Sayfa-Request"] = "1";
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch("/api" + path, { method, headers, body, keepalive });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  const messages = {
    401: "Giriş bilgilerini veya oturumunu kontrol et.",
    404: "Bu kayıt artık kullanılamıyor.",
    429: "Bir işlem zaten sürüyor ya da çok fazla deneme yapıldı. Biraz sonra tekrar dene."
  };
  throw new Error(data?.error ?? messages[response.status] ?? "İşlem tamamlanamadı.");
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
  trigger.setAttribute("aria-label", name + " seçenekleri");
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
  uploadForm.hidden = trash;
  shelf.replaceChildren();
  await Promise.allSettled(progressWrites.values());
  const items = await api(trash ? "/books/trash" : "/books");
  if (trash !== showingTrash) return;
  shelf.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("li");
    empty.className = "library-status";
    empty.textContent = trash ? "Çöp kutusu boş." : "Kitaplığın boş.";
    shelf.append(empty);
  }

  for (const book of items) {
    const item = document.createElement("li");
    item.className = "shelf-row";
    const entry = document.createElement(trash ? "div" : "button");
    entry.className = "shelf-entry";
    entry.textContent = book.title;
    if (!trash) {
      entry.type = "button";
      entry.addEventListener("click", () => openBook(book));
    }
    const metadata = document.createElement("span");
    metadata.textContent = kinds[book.kind] + " · " + book.lastPage + " / " + book.pageCount;
    entry.append(metadata);
    item.append(entry, actionMenu(book.title, [[trash ? "Geri yükle" : "Çöpe taşı", button => {
      busy(button, "Bekle…", async () => {
        await api("/books/" + book.id + "/trash", "PUT", { trashed: !trash });
        if (!trash && opened?.book.id === book.id) closeBook();
        await refreshShelf();
        setFeedback(el("library-status"), trash ? "Kitap geri yüklendi." : "Kitap çöp kutusuna taşındı.");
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

function openLibrary() {
  el("library-status").textContent = "";
  library.showModal();
  refreshLibrary().catch(error => { el("library-status").textContent = error.message; });
}

el("open-library").addEventListener("click", openLibrary);
function setAccountMode(createAccount) {
  register = createAccount;
  el("account-name-field").hidden = !register;
  accountForm.elements.name.required = register;
  accountForm.elements.password.autocomplete = register ? "new-password" : "current-password";
  el("account-submit").textContent = register ? "Hesap oluştur" : "Giriş yap";
  el("change-account-mode").textContent = register ? "Giriş ekranına dön" : "Hesap oluştur";
}

el("change-account-mode").addEventListener("click", () => setAccountMode(!register));

accountForm.addEventListener("submit", event => {
  event.preventDefault();
  busy(event.submitter, "Bekle…", async () => {
    await api(register ? "/register" : "/login", "POST", Object.fromEntries(new FormData(accountForm)));
    accountForm.reset();
    await refreshLibrary();
  }, el("library-status"));
});

el("log-out").addEventListener("click", event => {
  busy(event.currentTarget, "Bekle…", async () => {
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
  busy(event.submitter, "PDF ekleniyor…", async () => {
    const book = await api("/books", "POST", new FormData(uploadForm));
    uploadForm.reset();
    await openBook(book, true);
  }, el("library-status"));
});

async function openBook(book, showAnalysisPanel = false) {
  closeBook(false);
  const state = { book, page: book.lastPage, lists: [], tracks: new Map(), mentions: new Map(), tab: "recommended" };
  opened = state;
  library.close();
  document.dispatchEvent(new Event("library:open"));
  el("demo-workspace").hidden = true;
  el("demo-mode-switch").hidden = true;
  el("book-workspace").hidden = false;
  el("uploaded-title").textContent = book.title;
  el("uploaded-title").title = book.title;
  el("uploaded-title").focus();
  el("uploaded-kind").textContent = kinds[book.kind];
  el("original-pdf").href = "/api/books/" + book.id + "/pdf";
  el("pdf-canvas").hidden = true;
  el("pdf-message").textContent = "PDF açılıyor…";
  setFeedback(el("pdf-feedback"), "");
  el("playlist-feedback").textContent = "";
  el("analysis-result").replaceChildren();
  el("analysis-review-open").hidden = true;
  setFeedback(el("analysis-feedback"), "");
  setFeedback(el("draft-feedback"), "");
  setFeedback(el("analysis-draft-status"), "");
  el("analysis-draft-link").hidden = true;
  el("book-analysis").open = showAnalysisPanel;
  el("create-book-playlist").open = false;
  el("saved-playlists").replaceChildren();
  listForm.reset();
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
  if (latest) showAnalysis(latest.result);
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
    if (opened === state) el("pdf-message").textContent = "Sayfa çizilemedi. PDF’yi ayrı sekmede açabilirsin.";
  }
}

function closeBook(showDemo = true) {
  closeTrackPicker();
  const previous = opened;
  opened = undefined;
  previous?.renderTask?.cancel();
  previous?.loading?.destroy().catch(() => {});
  closeYouTubePlayer();
  if (editDialog.open) editDialog.close();
  if (noteDialog.open) noteDialog.close();
  if (analysisReview.open) analysisReview.close();
  leaveFullscreen();
  soundOn = false;
  lastTrack = undefined;
  stopAudio();
  if (showDemo) {
    el("book-workspace").hidden = true;
    el("demo-workspace").hidden = false;
    el("demo-mode-switch").hidden = false;
  }
}

el("back-demo").addEventListener("click", () => closeBook());

function renderPage() {
  const { page, book } = opened;
  el("uploaded-page-status").textContent = "Sayfa " + page + " / " + book.pageCount;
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
  const canvas = el("pdf-canvas");
  const message = el("pdf-message");
  const drawing = state.drawing = (state.drawing ?? 0) + 1;
  canvas.hidden = true;
  message.textContent = "Sayfa açılıyor…";
  try {
    const page = await state.pdf.getPage(number);
    if (opened !== state || state.drawing !== drawing) return;
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(2.4, 1750 / Math.max(original.width, original.height));
    const viewport = page.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    stage.style.setProperty("--paper-ratio", String(viewport.width / viewport.height));
    state.renderTask = page.render({ canvas, viewport });
    await state.renderTask.promise;
    if (opened !== state || state.drawing !== drawing) return;
    canvas.hidden = false;
    message.textContent = "";
  } catch (error) {
    if (opened === state && state.drawing === drawing && error.name !== "RenderingCancelledException") {
      message.textContent = "Bu sayfa çizilemedi. PDF’yi ayrı sekmede açabilirsin.";
      canvas.hidden = true;
    }
  }
}

function saveProgress(state, page) {
  const id = state.book.id;
  const previous = progressWrites.get(id) ?? Promise.resolve();
  const request = previous.then(() => api("/books/" + id + "/progress", "PUT", { page }, true))
    .catch(() => {
      if (opened === state && state.page === page) {
        setFeedback(el("pdf-feedback"), "Okuma konumu kaydedilemedi. Sayfa numarasını yeniden onaylayabilirsin.");
      }
    }).finally(() => {
      if (progressWrites.get(id) === request) progressWrites.delete(id);
    });
  progressWrites.set(id, request);
}

function goToPage(page) {
  const state = opened;
  if (!state) return;
  const jump = el("page-number");
  if (!Number.isInteger(page) || page < 1 || page > state.book.pageCount) {
    setFeedback(el("pdf-feedback"), "1 ile " + state.book.pageCount + " arasında bir sayfa gir.");
    jump.focus();
    return;
  }
  setFeedback(el("pdf-feedback"), "");
  saveProgress(state, page);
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
  el("pdf-fullscreen").textContent = expanded ? "Tam ekrandan çık" : "Tam ekran";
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
  if (event.defaultPrevented || !opened || noteDialog.open || library.open) return;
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
  el("page-note-heading").textContent = "Sayfa " + page + " notu";
  field.value = "";
  field.disabled = submit.disabled = true;
  setFeedback(el("note-feedback"), "Not açılıyor…");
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
  busy(event.submitter, "Kaydediliyor…", async () => {
    await api(target.path, "PUT", { text });
    if (noteTarget === target) setFeedback(el("note-feedback"), "Not kaydedildi.");
  }, el("note-feedback"));
});

function renderAudio(error = "") {
  el("uploaded-sound").textContent = isVideoOnlyPage()
    ? (activeYouTube ? "YouTube oynatıcısına git" : "YouTube oynatıcısını aç")
    : (soundOn ? "Duraklat" : "Oynat");
  el("uploaded-stop").disabled = !soundOn && !playing && !activeYouTube;
  let status = "Durduruldu";
  if (soundOn) status = playing ? (player.paused ? "Parça yükleniyor…" : "Müzik çalıyor") : "Sayfaya bağlı müzik bekleniyor";
  else if (playing) status = "Duraklatıldı";
  if (activeYouTube) status = "YouTube oynatıcısından oynat ve sesi ayarla.";
  else if (!playing && !el("scene-links").hidden) status = "Bu sayfada bir YouTube videosu var.";
  el("uploaded-sound-status").textContent = error || status;
  const track = playing ?? lastTrack;
  const details = el("uploaded-track");
  details.hidden = !track;
  if (!track) return;
  el("uploaded-track-label").textContent = playing && soundOn ? "Ne çalıyor?" : "Son çalan";
  el("uploaded-track-title").textContent = track.title;
  el("uploaded-track-credit").textContent = track.artist + (track.editor ? " · Listeyi hazırlayan " + track.editor : "");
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
    else renderAudio("Parça oynatılamadı.");
  });
}

player.addEventListener("ended", () => { if (soundOn) playNext(); });
player.addEventListener("error", () => {
  if (!soundOn || !playing || !player.error) return;
  ++playbackVersion;
  playing = undefined;
  if (pendingTracks.length) playNext();
  else renderAudio("Müzik bağlantısı kesildi.");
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
  el("uploaded-volume-value").value = "%" + volume.value;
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
    empty.textContent = community ? "Bu PDF için paylaşılmış liste yok." : "Bir liste oluştur veya bölümünü analiz et.";
    container.append(empty);
  }

  for (const list of lists) {
    const row = document.createElement("div");
    row.className = "saved-list-row";
    const button = el("playlist-template").content.firstElementChild.cloneNode(true);
    button.querySelector(".playlist-art").remove();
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
        ["Düzenle", button => {
          button.closest("details").open = false;
          openPlaylistEditor(list);
        }],
        [list.shared ? "Paylaşımı kapat" : "Paylaş", button => busy(button, "Bekle…", async () => {
          await api("/playlists/" + list.id + "/sharing", "PUT", { shared: !list.shared });
          await refreshLists(state);
          if (opened === state) el("playlist-feedback").textContent = list.shared ? "Listeye yalnızca sen erişebilirsin." : "Liste aynı PDF’ye sahip okurlara açıldı.";
        }, el("playlist-feedback"))],
        ["Sil", button => busy(button, "Bekle…", async () => {
          await api("/playlists/" + list.id, "DELETE");
          if (opened !== state) return;
          if (state.book.activePlaylist === list.id) {
            state.book.activePlaylist = null;
            stopAudio();
          }
          await refreshLists(state);
          if (opened === state) el("playlist-feedback").textContent = "Liste silindi.";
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
    const fallback = cue.youTubeLabel || (links.length === 1 ? "YouTube videosu" : "YouTube videosu " + (index + 1));
    const button = reviewText("button", fallback, "page-button youtube-cue-button");
    button.type = "button";
    button.setAttribute("aria-label", fallback + " · YouTube oynatıcısını aç");
    button.addEventListener("click", () => openYouTubePlayer(cue, button));
    container.append(button);
    lookupVideoTitle(watchUrl(cue, false)).then(metadata => {
      if (!button.isConnected || !metadata?.title) return;
      button.textContent = metadata.title;
      button.setAttribute("aria-label", metadata.title + " · YouTube oynatıcısını aç");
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
  const title = trigger.textContent || "YouTube videosu";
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
  const { timer, button, track } = trackPreview;
  trackPreview = undefined;
  clearTimeout(timer);
  previewPlayer.pause();
  if (previewPlayer.hasAttribute("src")) {
    previewPlayer.removeAttribute("src");
    previewPlayer.load();
  }
  player.muted = false;
  button.textContent = "▶";
  button.setAttribute("aria-label", track.title + " önizlemesini oynat");
}

function previewTrack(track, button, feedback, hover = false) {
  const stop = !hover && trackPreview?.button === button && trackPreview.playing;
  stopTrackPreview();
  feedback.textContent = "";
  if (stop) return;

  const request = trackPreview = { track, button, hover };
  function start() {
    previewPlayer.src = track.audioUrl;
    previewPlayer.play().then(() => {
      if (trackPreview !== request) return;
      request.playing = true;
      player.muted = true;
      if (activeYouTube) closeYouTubePlayer();
      button.textContent = "■";
      button.setAttribute("aria-label", track.title + " önizlemesini durdur");
      request.timer = setTimeout(stopTrackPreview, 8000);
    }).catch(error => {
      if (trackPreview !== request) return;
      stopTrackPreview();
      feedback.textContent = error.name === "NotAllowedError"
        ? "Dinlemek için parçanın yanındaki ▶ düğmesine bas."
        : "Bu parçanın önizlemesi oynatılamadı.";
    });
  }
  if (hover) request.timer = setTimeout(start, 220);
  else start();
}

function closeTrackPicker() {
  if (!openTrackPicker) return;
  openTrackPicker.open = false;
  openTrackPicker = undefined;
  stopTrackPreview();
}

previewPlayer.addEventListener("ended", stopTrackPreview);
previewPlayer.addEventListener("error", () => {
  if (!trackPreview?.playing || !previewPlayer.error) return;
  stopTrackPreview();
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
  preview.setAttribute("aria-label", track.title + " önizlemesini oynat");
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
  const field = reviewText("div", "Parça", "track-picker-field");
  const picker = document.createElement("details");
  picker.className = "track-picker";
  const summary = document.createElement("summary");
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "track";
  const options = document.createElement("ul");
  options.className = "track-picker-options";
  options.setAttribute("aria-label", "Katalog parçaları");
  const feedback = reviewText("p", "", "library-status");
  feedback.setAttribute("role", "status");
  const choices = new Map();
  let selected;

  function select(track) {
    choices.get(selected)?.removeAttribute("aria-current");
    choices.get(track.id).setAttribute("aria-current", "true");
    selected = input.value = track.id;
    summary.textContent = track.title;
    summary.setAttribute("aria-label", "Parça: " + track.title);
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
  pageLabel.append("Sayfa");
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
  remove.textContent = "Kaldır";
  remove.addEventListener("click", () => {
    if (openTrackPicker && row.contains(openTrackPicker)) closeTrackPicker();
    row.remove();
    if (form === listForm) updateDraftButton();
  });
  if (youtube) {
    const timeLabel = document.createElement("label");
    timeLabel.append("Başlangıç saniyesi (isteğe bağlı)");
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
  const title = reviewText("strong", cue.youTubeLabel || "YouTube videosu", "youtube-editor-title");
  const details = document.createElement("details");
  const summary = reviewText("summary", cue.youTubeUrl ? "Bağlantıyı düzenle" : "Bağlantı ekle");
  details.open = !cue.youTubeUrl;
  const url = document.createElement("input");
  url.type = "url";
  url.name = "youtube";
  url.value = cue.youTubeUrl;
  url.maxLength = 1000;
  url.required = true;
  const urlLabel = reviewText("label", "YouTube linki");
  urlLabel.append(url);
  const label = document.createElement("input");
  label.name = "youtube-label";
  label.maxLength = 180;
  label.value = cue.youTubeLabel ?? "";
  const labelField = reviewText("label", "Başlık alınamazsa gösterilecek ad");
  labelField.append(label);
  const lookup = reviewText("button", "Başlığı getir", "text-button");
  lookup.type = "button";
  const status = reviewText("p", "", "library-status");
  status.setAttribute("role", "status");
  let resolvedTitle;
  let lookupVersion = 0;
  let titleTimer;

  function displayTitle() {
    title.textContent = resolvedTitle || label.value.trim() || "YouTube videosu";
  }

  async function resolveTitle(closeOnSuccess = false) {
    clearTimeout(titleTimer);
    const value = url.value.trim();
    const version = ++lookupVersion;
    resolvedTitle = undefined;
    displayTitle();
    status.textContent = "";
    if (!value || !url.checkValidity()) return;
    status.textContent = "Video başlığı alınıyor…";
    const result = await lookupVideoTitle(value);
    if (version !== lookupVersion || url.value.trim() !== value || !section.isConnected) return;
    resolvedTitle = result?.title;
    displayTitle();
    status.textContent = resolvedTitle ? "" : "Video başlığı alınamadı. Bu video için bir ad yazabilirsin.";
    if (resolvedTitle) {
      summary.textContent = "Bağlantıyı düzenle";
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
  el("analysis-draft-link").textContent = "Taslağı aç (" + count + ")";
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
  if (!addCueRow(cue)) setFeedback(el("draft-feedback"), "Listeye en fazla 24 seçim eklenebilir.");
  else setFeedback(el("draft-feedback"), "");
}

el("new-cue").addEventListener("click", () => addManualCue({}));
el("new-youtube-cue").addEventListener("click", () => addManualCue({ youTubeUrl: "" }));

function openPlaylistEditor(list) {
  editingPlaylist = { state: opened, id: list.id };
  editForm.reset();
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
  if (!addCueRow({}, editForm)) setFeedback(el("playlist-edit-feedback"), "Listeye en fazla 24 seçim eklenebilir.");
});
el("edit-new-youtube").addEventListener("click", () => {
  if (!addCueRow({ youTubeUrl: "" }, editForm)) setFeedback(el("playlist-edit-feedback"), "Listeye en fazla 24 seçim eklenebilir.");
});
editDialog.addEventListener("close", () => {
  if (openTrackPicker && editDialog.contains(openTrackPicker)) closeTrackPicker();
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
    setFeedback(el("playlist-edit-feedback"), "Listede en az bir seçim bulunmalı.");
    return;
  }
  busy(event.submitter, "Kaydediliyor…", async () => {
    await api("/books/" + target.state.book.id + "/playlists/" + target.id, "PUT", payload);
    await refreshLists(target.state);
    if (target.state !== opened) return;
    if (opened.book.activePlaylist === target.id && soundOn) {
      stopAudio();
      playPage();
    }
    if (editingPlaylist === target) editDialog.close();
    setFeedback(el("playlist-feedback"), "Liste güncellendi.");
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
    setFeedback(el("draft-feedback"), "Önce katalogdan bir parça veya YouTube linki ekle.");
    return;
  }
  busy(event.submitter, "Kaydediliyor…", async () => {
    const { id } = await api("/books/" + state.book.id + "/playlists", "POST", payload);
    await refreshLists(state);
    await selectList(state, id);
    if (opened !== state) return;
    listForm.reset();
    el("cue-rows").replaceChildren();
    updateDraftButton();
    setFeedback(el("analysis-draft-status"), "");
    setFeedback(el("playlist-feedback"), "Liste kaydedildi ve seçildi.");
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
  const data = new FormData(analysisForm);
  const payload = { start: Number(data.get("start")), end: Number(data.get("end")), style: data.get("style"), recentTracks: recentTracks() };
  busy(event.submitter, "Yerelde analiz ediliyor…", async () => {
    const reading = await api("/books/" + state.book.id + "/analysis", "POST", payload);
    if (opened !== state) return;
    showAnalysis(reading.result);
    if (!analysisReview.open && !library.open && !noteDialog.open && !isFullscreen()) analysisReview.showModal();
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
    setFeedback(feedback, "Bu seçim zaten taslakta.");
    return;
  }
  if (!addCueRow(cue)) {
    setFeedback(feedback, "Taslağa en fazla 24 seçim eklenebilir.");
    return;
  }
  if (!listForm.elements.name.value.trim()) listForm.elements.name.value = "Sahne listesi";
  setFeedback(feedback, "Sayfa " + cue.page + " taslağa eklendi.");
}

function reviewText(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

function sourcePage(page) {
  const button = reviewText("button", "Sayfa " + page, "text-button");
  button.type = "button";
  button.addEventListener("click", () => {
    analysisReview.close();
    goToPage(page);
    el("page-number").focus();
  });
  return button;
}

function sceneCard(scene) {
  const card = document.createElement("article");
  card.className = "scene-card";
  const range = scene.start === scene.end ? "Sayfa " + scene.start : "Sayfa " + scene.start + "–" + scene.end;
  const source = scene.inferredByRules ? "Kurallı sahne" : scene.evidence ? "Yerel AI yorumu" : "";
  card.append(reviewText("p", [range, scene.mood, scene.energy, source].filter(Boolean).join(" · "), "scene-meta"),
    reviewText("h4", scene.title));
  if (scene.description !== scene.evidence) card.append(reviewText("p", scene.description));
  const cueLabel = reviewText("p", "Müzik başlangıcı ", "scene-cue-page");
  cueLabel.append(sourcePage(scene.cuePage));
  card.append(cueLabel);
  if (scene.cueReason) card.append(reviewText("p", scene.cueReason));
  if (scene.evidence) card.append(reviewText("blockquote", scene.evidence, "scene-evidence"));

  const options = document.createElement("ul");
  options.className = "scene-options";
  const feedback = reviewText("p", "", "library-status");
  feedback.setAttribute("role", "status");
  for (const [index, option] of scene.options.entries()) {
    const track = opened.tracks.get(option.trackId);
    if (!track) continue;
    const row = document.createElement("li");
    const credit = document.createElement("div");
    credit.append(reviewText("strong", track.title),
      reviewText("p", track.artist + " · " + option.reason, "scene-meta"));
    const source = reviewText("a", "Kaynak", "pdf-link");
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
    credit.append(attributions);
    const add = reviewText("button", "Taslağa ekle", "page-button");
    add.type = "button";
    add.setAttribute("aria-label", track.title + " parçasını taslağa ekle");
    add.addEventListener("click", () => stageSceneCue({ page: option.page, trackId: option.trackId }));
    if (option.exact) {
      const mention = reviewText("p", "Metinde geçiyor ", "scene-exact");
      mention.append(sourcePage(option.page));
      credit.prepend(mention);
    } else if (index === 0) credit.prepend(reviewText("p", "İlk öneri", "scene-exact"));
    const actions = document.createElement("div");
    actions.className = "scene-option-actions";
    actions.append(trackPreviewButton(track, row, feedback, "page-button scene-preview"), add);
    row.append(credit, actions);
    options.append(row);
  }
  card.append(options, feedback, sceneYouTubeForm(scene.cuePage));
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
  const urlLabel = reviewText("label", "YouTube linki");
  urlLabel.append(url);
  const seconds = document.createElement("input");
  seconds.type = "number";
  seconds.min = 0;
  seconds.max = 86400;
  const timeLabel = reviewText("label", "Başlangıç saniyesi (isteğe bağlı)");
  timeLabel.append(seconds);
  const add = reviewText("button", "Linki taslağa ekle", "page-button");
  add.type = "submit";
  form.append(urlLabel, timeLabel, add);
  form.addEventListener("submit", event => {
    event.preventDefault();
    stageSceneCue({ page, youTubeUrl: url.value.trim(), startSeconds: seconds.value ? seconds.valueAsNumber : null });
  });
  details.append(reviewText("summary", "YouTube linki ekle"), form);
  return details;
}

function showAnalysis(result) {
  const container = el("analysis-result");
  if (trackPreview && container.contains(trackPreview.button)) stopTrackPreview();
  container.replaceChildren();
  const range = result.startPage == null ? "" : "Sayfa " + result.startPage +
    (result.endPage === result.startPage ? "" : "–" + result.endPage) + " · ";
  container.append(reviewText("p", range + [result.mood, origins[result.engine]].filter(Boolean).join(" · "), "scene-meta"),
    reviewText("h3", "Bölüm özeti"));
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
      details.append(reviewText("summary", "Kaynak sayfalar"), passages);
      container.append(details);
    } else container.append(reviewText("p", "Sayfa metinlerinden derlenen özet", "scene-meta"), passages);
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
    container.append(reviewText("h3", "Önemli anlar"), highlights);
  }
  if (result.scenes?.length) {
    const scenes = document.createElement("div");
    scenes.className = "scene-grid";
    for (const scene of result.scenes) scenes.append(sceneCard(scene));
    container.append(reviewText("h3", "Sahneler ve müzik"), scenes);
  }
  if (result.questions?.length) {
    const questions = document.createElement("ul");
    for (const question of result.questions) {
      const item = document.createElement("li");
      item.textContent = question;
      questions.append(item);
    }
    container.append(reviewText("h3", "Tekrar soruları"), questions);
  }
  if (result.missing?.length) {
    const missing = document.createElement("ul");
    for (const mention of result.missing) {
      const item = document.createElement("li");
      item.append(sourcePage(mention.page), document.createTextNode(" · " + mention.title));
      missing.append(item);
    }
    container.append(reviewText("h3", "Katalogda bulunmayan atıflar"), missing);
  }
  el("analysis-review-open").hidden = false;
}
