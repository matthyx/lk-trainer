import {listSongs, loadSong} from "./songs.js";
import {midiSteps} from "./midi-parser.js";
import {Practice, Lights} from "./practice.js";
import {paint, feedback, setupPiano, showHands} from "./piano.js";
import {setupHardware} from "./hardware.js";
import {createScreenLock} from "./wake-lock.js";

const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
const library = $("#library");
const finish = $("#finish");
const start = $("#start");
const progress = $(".progress");
const localSongs = [];
let song, mode = "right", loadID = 0, messageTimer;
let settings;
try { settings = JSON.parse(localStorage.getItem("lk-trainer")); } catch {}
const channels = {right: 3, left: 2};
for (const hand of Object.keys(channels)) {
  const ch = settings?.channels?.[hand];
  if (Number.isInteger(ch) && ch >= 0 && ch < 16) channels[hand] = ch;
}
let names = ["abc", "sol", "none"].includes(settings?.names) ? settings.names : "abc";
let sound = settings?.sound !== false;
const lights = new Lights(channels);
lights.guideSound = settings?.guideSound === true;
const practice = new Practice(lights, render, feedback);
const fingers = $("#fingers");
fingers.setAttribute("aria-pressed", settings?.fingers === true);
fingers.onclick = () => {
  fingers.setAttribute("aria-pressed", fingers.getAttribute("aria-pressed") !== "true");
  showHands();
  paint(practice, names);
  save();
};
if (settings?.level === "advanced") practice.setLevel("advanced");
const delay = $("#delay");
delay.value = settings?.delay ?? 200;
practice.delay = Number(delay.value);
const keepAwake = $("#keep-awake");
keepAwake.checked = settings?.keepAwake !== false;
keepAwake.disabled = !navigator.wakeLock;
const screenLock = createScreenLock(navigator.wakeLock, status => $("#wake-status").textContent = status);

function updateScreenLock() {
  screenLock(keepAwake.checked && practice.state === "playing" && !document.hidden);
}

keepAwake.onchange = () => {
  updateScreenLock();
  save();
};

function save() {
  try {
    localStorage.setItem("lk-trainer", JSON.stringify({
      channels, names, sound, guideSound: lights.guideSound, delay: practice.delay, level: practice.level,
      keepAwake: keepAwake.checked, fingers: fingers.getAttribute("aria-pressed") === "true",
    }));
  } catch { notify("Settings will last until this tab closes."); }
}

function notify(message) {
  const notice = $("#notice");
  clearTimeout(messageTimer);
  notice.textContent = message;
  notice.hidden = false;
  messageTimer = setTimeout(() => notice.hidden = true, 5000);
}

function render(duration) {
  const {index, steps, state} = practice;
  const total = steps.length;
  const playing = state === "playing";
  updateScreenLock();
  start.disabled = !total;
  start.querySelector("span").textContent = {ready: "Start", playing: "Pause", paused: "Resume", done: "Replay"}[state];
  start.querySelector("use").setAttribute("href", playing ? "#pause" : "#play");
  progress.setAttribute("aria-valuemax", total);
  progress.setAttribute("aria-valuenow", index);
  $("#count").textContent = index + " / " + total;
  $("#fill").style.width = (index / total || 0) * 100 + "%";
  all(".track svg").forEach((star, i) => star.classList.toggle("earned", total && index * 3 >= (i + 1) * total));
  paint(practice, names, duration);
  if (state === "done") {
    // Let the last star burst play before showing buttons over the piano.
    setTimeout(() => {
      if (practice.state !== "done" || $("dialog[open]")) return;
      finish.querySelector("p").textContent = song.title + " · " + total + " steps";
      finish.showModal();
    }, 350);
  }
}

function reset(hand = mode) {
  if (!song) return;
  const available = side => song.steps.some(step => step[side].length);
  mode = hand;
  if (mode !== "both" && !available(mode)) mode = available("right") ? "right" : "left";
  for (const button of all("[data-hand]")) {
    const side = button.dataset.hand;
    button.disabled = side !== "both" && !available(side);
    button.setAttribute("aria-pressed", side === mode);
  }
  fingers.hidden = !song.steps.some(step =>
    (mode !== "left" && step.rightKeys) || (mode !== "right" && step.leftKeys));
  showHands();
  practice.reset(song.steps, mode);
}

function playPause() {
  if (practice.state === "playing") return practice.pause();
  if (practice.state === "done") reset();
  practice.start();
}

start.onclick = playPause;
$("#restart").onclick = () => reset();
$("#again").onclick = () => {
  finish.close();
  reset();
  practice.start();
};
$("#another").onclick = () => {
  finish.close();
  reset();
  chooseSong();
};
for (const button of all("[data-hand]")) {
  button.onclick = () => {
    if (mode !== button.dataset.hand) reset(button.dataset.hand);
  };
}

// Files picked on this device stay in memory and never leave the browser.
async function selectSong(entry) {
  const id = ++loadID;
  library.close();
  practice.pause();
  try {
    const next = await loadSong(entry);
    if (id !== loadID) return;
    if (entry.file && !localSongs.includes(entry)) localSongs.push(entry);
    song = next;
    $("#title").textContent = song.title;
    $("#choose-song").title = "Choose a song · " + song.title;
    $("#parts").hidden = !song.midi;
    reset();
  } catch (error) {
    if (id === loadID) notify(error.message);
  }
}

async function chooseSong() {
  practice.pause();
  const list = $("#song-list");
  list.textContent = "Loading songs…";
  library.showModal();
  let server = [];
  try {
    server = await listSongs();
    list.replaceChildren();
  } catch {
    list.textContent = "Couldn’t load the song folder.";
  }
  for (const [label, entries] of [
    ["Starter songs", server.filter(s => s.builtin)],
    ["Song folder", server.filter(s => !s.builtin)],
    ["This session", localSongs],
  ]) {
    if (!entries.length) continue;
    const heading = document.createElement("h3");
    heading.textContent = label;
    list.append(heading);
    for (const entry of entries) {
      const button = document.createElement("button");
      button.textContent = entry.title;
      button.setAttribute("aria-current", entry.file ? entry.file === song?.file : entry.url === song?.url);
      button.onclick = () => selectSong(entry);
      list.append(button);
    }
  }
}

$("#choose-song").onclick = chooseSong;
function importFile(file) {
  if (!file) return;
  if (!/\.(midi?|json)$/i.test(file.name)) {
    library.close();
    notify("Choose a .mid or .json song file.");
    return;
  }
  for (const dialog of all("dialog[open]")) dialog.close();
  selectSong({file, title: file.name.replace(/\.[^.]+$/, "")});
}
for (const button of all(".import")) button.onclick = () => $("#file").click();
$("#file").onchange = event => {
  importFile(event.target.files[0]);
  event.target.value = "";
};
document.ondragover = event => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  $("#drop").hidden = false;
};
document.ondragleave = event => {
  if (!event.relatedTarget) $("#drop").hidden = true;
};
document.ondrop = event => {
  event.preventDefault();
  $("#drop").hidden = true;
  importFile(event.dataTransfer.files[0]);
};

// The suggested hands are editable for multitrack and single-channel files.
$("#parts").onclick = () => {
  practice.pause();
  const list = $("#track-list");
  list.replaceChildren();
  for (const part of song.midi.parts) {
    const label = document.createElement("label");
    label.textContent = part.name;
    const select = document.createElement("select");
    for (const [value, name] of Object.entries({right: "Right hand", left: "Left hand", split: "Split at C4", off: "Skip"})) {
      select.add(new Option(name, value));
    }
    select.value = part.hand;
    label.append(select);
    list.append(label);
  }
  $("#tracks").showModal();
};
$("#assign").onsubmit = event => {
  event.preventDefault();
  const selects = [...all("#track-list select")];
  const parts = song.midi.parts.map((part, i) => ({...part, hand: selects[i].value}));
  if (parts.every(p => p.hand === "off")) {
    selects[0].setCustomValidity("Choose at least one track.");
    selects[0].reportValidity();
    selects[0].setCustomValidity("");
    return;
  }
  song.midi.parts = parts;
  song.steps = midiSteps(song.midi);
  $("#tracks").close();
  reset();
};

// Small popovers don't interrupt practice.
function closeMenus() {
  for (const popup of all(".popup")) {
    popup.querySelector(".menu").hidden = true;
    popup.querySelector("button").setAttribute("aria-expanded", false);
  }
}
for (const popup of all(".popup")) {
  const button = popup.querySelector("button"), menu = popup.querySelector(".menu");
  button.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    button.setAttribute("aria-expanded", show);
    menu.hidden = !show;
  };
}
document.addEventListener("pointerdown", event => {
  if (!event.target.closest(".popup")) closeMenus();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMenus();
  if (event.code === "Space" && event.target === document.body && !event.repeat && !$("dialog[open]")) {
    event.preventDefault();
    playPause();
  }
});
for (const dialog of all("dialog")) {
  dialog.querySelector(".close")?.addEventListener("click", () => dialog.close());
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const {left, top, right, bottom} = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  };
}

function showSettings() {
  $("#labels span").textContent = {abc: "ABC", sol: "Do Ré", none: "Off"}[names];
  for (const button of all("[data-names]")) button.setAttribute("aria-pressed", button.dataset.names === names);
  $("#sound").setAttribute("aria-pressed", sound);
  $("#sound use").setAttribute("href", sound ? "#speaker" : "#mute");
  const advanced = practice.level === "advanced";
  $("#wait-mode small").hidden = !advanced;
  for (const button of all("[data-level]")) button.setAttribute("aria-pressed", button.dataset.level === practice.level);
  $("#level-help").textContent = advanced
    ? "Follow the screen. If you miss, the keys you still need light up."
    : "The keyboard lights up every note for you. Take your time!";
  $("output").textContent = practice.delay + " ms";
}
for (const button of all("[data-level]")) {
  button.onclick = () => {
    practice.setLevel(button.dataset.level);
    showSettings();
    save();
  };
}
for (const button of all("[data-names]")) {
  button.onclick = () => {
    names = button.dataset.names;
    closeMenus();
    showSettings();
    paint(practice, names);
    save();
  };
}
$("#sound").onclick = () => {
  sound = !sound;
  showSettings();
  save();
};
delay.oninput = () => {
  practice.delay = Number(delay.value);
  showSettings();
  save();
};

setupHardware(practice, save);
setupPiano(pitch => practice.press(pitch), () => paint(practice, names));
showSettings();
document.addEventListener("visibilitychange", () => {
  if (document.hidden && practice.state === "playing") practice.pause();
});
window.addEventListener("pagehide", () => practice.pause());
window.addEventListener("beforeunload", () => practice.pause());

listSongs().then(entries => {
  if (!loadID) return selectSong(entries.find(entry => entry.builtin && entry.title === "Frère Jacques") ?? entries[0]);
}).catch(() => notify("Couldn’t load starter songs. Tap Import MIDI to open a file."));
