import { createPlayer, tracks } from "./sound.js?v=2";
import { stopPageTurn, turnPage } from "./page-turn.js";

const books = {
  manga: {
    type: "Sample manga",
    title: "Left to the Night",
    chapter: "The City Awoke",
    description: "Tracks play when you reach their scenes.",
    pages: [
      "A manga page showing a city in the rain and a courier on a rooftop.",
      "A close-up of the courier with hair blowing in the wind.",
      "The courier looks at a distant clock tower from the roof."
    ],
    lists: [
      { id: "midnight", name: "Midnight Edit", author: "Sayfa Sesi", art: "rain", featured: true, cues: { 2: "rain" } },
      { id: "rooftop", name: "Between Rooftops", author: "mira.reads", art: "roof", featured: true, community: true, cues: { 3: "roof" } },
      { id: "city", name: "Rhythm of the Rain", author: "berk.okur", art: "paper", community: true, cues: { 2: "roof", 3: "rain" } }
    ]
  },
  novel: {
    type: "Sample novel",
    title: "The House on the Shore",
    chapter: "The Return",
    description: "Your playlist plays throughout the chapter.",
    pages: [
      "It was already dark by the time the train reached the coast. Defne stopped outside the station to listen to the sea. She remembered the sound of the waves, but had forgotten how the wind here could leave a person speechless.\n\nA light was on in the kitchen of the house at the top of the hill. She looked at the key in her hand. The house should have been empty for ten years.",
      "The flowerpot by the door had filled with rain. When Defne turned the key, she heard a faint piano melody from inside. She recognized it at once. Her father used to play those same four notes while putting the kettle on in the morning.\n\nShe went inside. The living room was dark. The piano lid was shut.",
      "Someone had left an envelope on the kitchen table. Her name was on it in the slanted handwriting she knew from her father's shopping lists. She pulled out a chair and sat down.\n\nBefore opening the envelope, she cracked the window. The sound of the waves filled the house and the piano fell silent."
    ],
    lists: [
      { id: "piano-list", name: "Night Piano", author: "Sayfa Sesi", art: "piano", featured: true, tracks: ["piano", "strings"] },
      { id: "strings-list", name: "Gothic Strings", author: "mira.reads", art: "strings", featured: true, community: true, tracks: ["strings", "piano"] },
      { id: "letter-list", name: "The Last Letter", author: "berk.okur", art: "paper", community: true, tracks: ["piano"] }
    ]
  }
};

const byId = id => document.getElementById(id);
const modeButtons = [...document.querySelectorAll("[data-mode][aria-pressed]")];
const tabButtons = [...document.querySelectorAll("[role=tab]")];
const pageDots = byId("page-dots");
const player = createPlayer();
const storageKey = "sayfa-sesi-playlists";

let mode = "manga";
let tab = "recommended";
let soundEnabled = false;
let currentTrack;
let lastTrack;
const pageNumbers = { manga: 1, novel: 1 };
const activeLists = { manga: "midnight", novel: "piano-list" };
const personalLists = readPersonalLists();

function readPersonalLists() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(list =>
      typeof list?.id === "string" && typeof list.name === "string" &&
      Array.isArray(list.tracks) && list.tracks.length > 0 &&
      list.tracks.every(track => Object.hasOwn(tracks, track))
    );
  } catch {
    return [];
  }
}

function listsForMode() {
  return mode === "novel" ? [...books.novel.lists, ...personalLists] : books.manga.lists;
}

function selectedList() {
  return listsForMode().find(list => list.id === activeLists[mode]);
}

function renderPage() {
  const book = books[mode];
  const page = pageNumbers[mode];
  const stage = byId("reader-stage");
  const manga = byId("manga-page");
  stage.dataset.mode = mode;
  manga.hidden = mode !== "manga";
  byId("novel-page").hidden = mode !== "novel";

  if (mode === "manga") {
    manga.dataset.page = page;
    const illustration = manga.querySelector("img");
    illustration.alt = book.pages[page - 1];
  } else {
    byId("novel-heading").textContent = book.chapter;
    byId("novel-text").textContent = book.pages[page - 1];
  }

  byId("page-status").textContent = "Page " + page + " / " + book.pages.length;
  byId("previous-page").disabled = page === 1;
  byId("next-page").disabled = page === book.pages.length;

  const progress = byId("reading-progress");
  progress.max = book.pages.length;
  progress.value = page;

  if (pageDots.childElementCount !== book.pages.length) {
    pageDots.replaceChildren();
    book.pages.forEach((_, index) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.setAttribute("aria-label", "Page " + (index + 1));
      dot.addEventListener("click", () => goToPage(index + 1));
      pageDots.append(dot);
    });
  }
  [...pageDots.children].forEach((dot, index) => {
    if (index + 1 === page) dot.setAttribute("aria-current", "page");
    else dot.removeAttribute("aria-current");
  });
}

function goToPage(page) {
  if (page < 1 || page > books[mode].pages.length || page === pageNumbers[mode]) return;
  const stage = byId("reader-stage");
  const direction = page - pageNumbers[mode];
  if (Math.abs(direction) === 1) turnPage(stage, byId(mode === "manga" ? "manga-page" : "novel-page"), direction);
  else stopPageTurn(stage);
  pageNumbers[mode] = page;
  renderPage();
  if (mode === "manga") playReadingMusic();
}

function renderSound() {
  byId("toggle-sound").setAttribute("aria-checked", String(soundEnabled));
  let status = "Sound off";
  if (soundEnabled) {
    status = currentTrack ? "Music playing" : "Sound on";
  }
  byId("sound-status").textContent = status;

  const track = currentTrack ?? lastTrack;
  byId("track-disclosure").hidden = !track;
  byId("track-button").textContent = currentTrack ? "Now playing" : "Last played";
  byId("track-title").textContent = track?.title ?? "";
  byId("track-credit").textContent = track ? "Demo audio · Arranged by " + track.author : "";
}

function closeTrackDetails() {
  byId("track-button").setAttribute("aria-expanded", "false");
  byId("track-details").hidden = true;
}

function stopMusic() {
  player.stop();
  currentTrack = undefined;
  closeTrackDetails();
  renderSound();
}

function playTrack(trackId, list, onEnd) {
  const track = tracks[trackId];
  currentTrack = { title: track.title, author: list.author };
  lastTrack = currentTrack;
  closeTrackDetails();
  renderSound();
  player.play(track, () => {
    currentTrack = undefined;
    renderSound();
    onEnd?.();
  });
}

function playReadingMusic(trackIndex = 0) {
  if (!soundEnabled) return;
  const list = selectedList();

  if (mode === "manga") {
    const track = list.cues[pageNumbers.manga];
    if (track) playTrack(track, list);
    return;
  }

  if (trackIndex < list.tracks.length) {
    playTrack(list.tracks[trackIndex], list, () => playReadingMusic(trackIndex + 1));
  }
}

function playlistCard(list) {
  const card = byId("playlist-template").content.firstElementChild.cloneNode(true);
  card.dataset.list = list.id;
  const art = card.querySelector(".playlist-art");
  art.dataset.art = list.art;
  if (list.art !== "rain" && list.art !== "roof") art.firstElementChild.textContent = "♫";
  card.querySelector("strong").textContent = list.name;
  card.querySelector(".playlist-text > span").textContent = list.author;
  card.addEventListener("click", () => selectList(list));
  return card;
}

function updatePlaylistSelection() {
  for (const card of document.querySelectorAll("[data-list]")) {
    card.setAttribute("aria-pressed", String(card.dataset.list === activeLists[mode]));
  }
}

function renderLists() {
  const selectedTab = tabButtons.find(button => button.dataset.tab === tab);
  for (const button of tabButtons) {
    const selected = button === selectedTab;
    button.tabIndex = selected ? 0 : -1;
    button.setAttribute("aria-selected", String(selected));
  }
  byId("playlist-panel").setAttribute("aria-labelledby", selectedTab.id);

  const visibleLists = books[mode].lists.filter(list => tab === "community" ? list.community : list.featured);
  byId("playlists").replaceChildren(...visibleLists.map(playlistCard));
  const myLists = byId("my-lists");
  myLists.hidden = personalLists.length === 0;
  myLists.replaceChildren(...personalLists.map(playlistCard));
  updatePlaylistSelection();
}

function selectList(list) {
  if (list.id === activeLists[mode]) return;
  activeLists[mode] = list.id;
  updatePlaylistSelection();
  byId("playlist-status").textContent = list.name + " selected.";
  stopMusic();
  playReadingMusic();
}

function renderBook() {
  const book = books[mode];
  const meta = byId("book-meta");
  meta.firstChild.textContent = book.type + " ";
  byId("book-title").textContent = book.title;
  byId("chapter-title").textContent = book.chapter;
  byId("sound-description").textContent = book.description;
  byId("personal-playlists").hidden = mode !== "novel";
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  renderPage();
  renderLists();
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    if (mode === button.dataset.mode) return;
    mode = button.dataset.mode;
    lastTrack = undefined;
    stopMusic();
    renderBook();
    playReadingMusic();
  });
}

for (const [index, button] of tabButtons.entries()) {
  button.addEventListener("click", () => {
    tab = button.dataset.tab;
    renderLists();
  });
  button.addEventListener("keydown", event => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const next = tabButtons[(index + direction + tabButtons.length) % tabButtons.length];
    next.click();
    next.focus();
  });
}

byId("previous-page").addEventListener("click", () => goToPage(pageNumbers[mode] - 1));
byId("next-page").addEventListener("click", () => goToPage(pageNumbers[mode] + 1));

byId("toggle-sound").addEventListener("click", async event => {
  const control = event.currentTarget;
  if (soundEnabled) {
    soundEnabled = false;
    stopMusic();
    return;
  }

  control.disabled = true;
  try {
    soundEnabled = await player.enable();
    renderSound();
    if (soundEnabled) playReadingMusic();
    else byId("sound-status").textContent = "Could not start audio";
  } catch {
    soundEnabled = false;
    stopMusic();
    byId("sound-status").textContent = "Could not start audio";
  } finally {
    control.disabled = false;
  }
});

byId("track-button").addEventListener("click", event => {
  const details = byId("track-details");
  details.hidden = !details.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!details.hidden));
});

const form = byId("playlist-form");
const nameInput = byId("playlist-name");
byId("new-list").addEventListener("click", event => {
  form.hidden = !form.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!form.hidden));
  if (!form.hidden) nameInput.focus();
});

const trackInputs = [...form.querySelectorAll("[name=track]")];
form.addEventListener("input", () => {
  nameInput.setCustomValidity("");
  trackInputs[0].setCustomValidity("");
});
form.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(form);
  const name = nameInput.value.trim();
  const trackIds = data.getAll("track");

  if (!name) {
    nameInput.setCustomValidity("Give the playlist a name.");
    nameInput.reportValidity();
    return;
  }
  if (!trackIds.length) {
    trackInputs[0].setCustomValidity("Select at least one track.");
    trackInputs[0].reportValidity();
    return;
  }

  const list = { id: "mine-" + crypto.randomUUID(), name, author: "Personal playlist", art: "piano", tracks: trackIds };
  personalLists.push(list);
  let saved = true;
  try {
    localStorage.setItem(storageKey, JSON.stringify(personalLists));
  } catch {
    saved = false;
  }
  form.reset();
  form.hidden = true;
  byId("new-list").setAttribute("aria-expanded", "false");
  renderLists();
  selectList(list);
  byId("my-lists").lastElementChild.focus();
  if (!saved) byId("playlist-status").textContent = "Playlist created for this session.";
});

renderBook();

document.addEventListener("library:open", () => {
  stopPageTurn(byId("reader-stage"));
  soundEnabled = false;
  stopMusic();
});
