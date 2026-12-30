const letters = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const solfege = ["Do", "Do♯", "Ré", "Ré♯", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "La♯", "Si"];
const isBlack = pitch => letters[pitch % 12].includes("♯");
const octave = pitch => Math.floor(pitch / 12) - 1;
const keys = document.querySelector("#keys");
const lane = document.querySelector("#notes");
const effects = document.querySelector("#effects");
const guides = document.querySelector("#guides");
const fingers = document.querySelector("#fingers");
const positions = new Map();
let names, keyboardRange, compact, guided;

function label(pitch) {
  if (names === "none") return "";
  return (names === "sol" ? solfege : letters)[pitch % 12];
}

// Keep two octaves still for beginners. For wider imports, move the window
// only when a new target would be unreachable. Never cut a chord in half.
function rangeFor(pending) {
  const pitches = pending.map(n => n.pitch);
  if (!pitches.length || pitches.every(p => positions.has(p))) return keyboardRange;
  const low = Math.min(...pitches);
  const high = Math.max(...pitches);
  const span = compact ? 14 : 24;
  let start = Math.max(0, Math.min(127 - span, low - 4, Math.floor((high + low - span) / 2)));
  if (isBlack(start)) start--;
  let end = Math.min(127, Math.max(high, start + span));
  if (isBlack(end)) end++;
  return [start, end];
}

function buildKeys(range) {
  keyboardRange = range;
  positions.clear();
  keys.replaceChildren();
  let whites = 0;
  for (let pitch = range[0]; pitch <= range[1]; pitch++) {
    const black = isBlack(pitch);
    const key = document.createElement("button");
    key.className = black ? "key black" : "key";
    key.dataset.pitch = pitch;
    key.setAttribute("aria-label", letters[pitch % 12] + octave(pitch));
    if (!black) key.textContent = label(pitch);
    positions.set(pitch, {key, x: black ? whites : whites + .5});
    keys.append(key);
    if (!black) whites++;
  }
  keys.parentElement.style.setProperty("--key-width", 100 / whites + "%");
  for (const [pitch, pos] of positions) {
    const half = isBlack(pitch) ? .295 : .5;
    pos.key.style.left = (pos.x - half) * 100 / whites + "%";
    pos.center = pos.x / whites;
    if (whites > 22) pos.key.style.fontSize = "min(12px, " + (63 / whites) + "vw)";
    else if (compact && whites > 14) pos.key.style.fontSize = "min(15px, " + (54 / whites) + "vw)";
  }
}

function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

const fingerNames = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
const tips = [[21,104], [74,36], [116,21], [157,44], [194,84]];
let hideHands = false;
let lastStep;

export function showHands() {
  hideHands = false;
}

function makeGuide(hand, refresh) {
  const button = document.querySelector("#hand-guide").content.firstElementChild.cloneNode(true);
  button.dataset.handSide = hand;
  for (const [i, [x, y]] of tips.entries()) {
    const tip = svg("g", {class: "tip", transform: "translate(" + (hand === "left" ? 226 - x : x) + " " + y + ")"});
    const number = svg("text", {y: 8});
    number.textContent = i + 1;
    tip.append(svg("circle", {r: 17}), number);
    button.querySelector("svg").append(tip);
  }
  button.onclick = () => {
    hideHands = true;
    refresh();
  };
  guides.append(button);
}

function drawGuides({steps, index}, pending) {
  guides.hidden = !guided;
  if (!guided) return;
  // The left hand often rests for several melody notes before moving.
  function previousKeys(note) {
    for (let i = index - 1; i >= 0; i--) {
      const previous = steps[i].find(n => n.hand === note.hand);
      if (previous) return previous.keys;
    }
  }
  // The hand can change shape for a black key without moving the thumb.
  const changed = note => note.keys && previousKeys(note)?.some((p, i) => p !== note.keys[i]);
  if (steps[index] !== lastStep && pending.some(changed)) showHands();
  lastStep = steps[index];
  document.querySelector("#reveal").hidden = !hideHands || !pending.length;
  for (const button of guides.querySelectorAll(".guide")) {
    const hand = button.dataset.handSide;
    const notes = pending.filter(n => n.hand === hand && n.keys);
    button.hidden = hideHands || !notes.length;
    if (button.hidden) continue;
    const note = notes[0];
    const active = notes.map(n => n.keys.indexOf(n.pitch));
    button.querySelectorAll(".tip").forEach((tip, i) => tip.classList.toggle("using", active.includes(i)));
    const cue = active.map(i => fingerNames[i]).join(" + ");
    const previous = previousKeys(note);
    const shift = previous ? note.keys[0] - previous[0] : 0;
    const arrow = shift > 0 ? "→ " : shift < 0 ? "← " : "";
    const caption = arrow + cue + (names === "none" || active.length > 1 ? "" : " on " + label(note.pitch));
    button.querySelector("span").textContent = caption;
    button.setAttribute("aria-label", hand + " hand, " + caption + ". Tap to hide hands.");
  }
}

function drawNote(group, note, x, bottom, width, height, target) {
  const left = note.hand === "left";
  const fill = left ? "#ffaccb" : "#71f0cc";
  const shade = left ? "#e16b99" : "#22bfa0";
  const radius = Math.min(15, height * .28, width * .35);
  const box = {x: x - width / 2, y: bottom - height, width, height, rx: radius};
  if (target) {
    group.append(svg("rect", {...box, fill, opacity: .24, stroke: fill, "stroke-width": 14}));
  }
  group.append(
    svg("rect", {...box, fill: shade, stroke: "#1d2043", "stroke-width": 2.5}),
    svg("rect", {...box, height: height - 5, fill}),
    svg("rect", {...box, y: box.y + 2, x: box.x + 2, width: width - 4, height: height - 9,
      rx: radius - 2, stroke: "#ffffff65", "stroke-width": 2}),
  );
  const text = svg("text", {
    x, y: bottom - height / 2 - 1, fill: "#212745",
    "text-anchor": "middle", "dominant-baseline": "central", "font-family": "Fredoka",
    "font-weight": 600, "font-size": Math.min(28, height * .48, width * (names === "sol" ? .42 : .59)),
  });
  text.textContent = guided && target && note.keys ? note.keys.indexOf(note.pitch) + 1 : label(note.pitch);
  group.append(text);
}

// Both MIDI channels stay active for a unison. Show the melody finger once
// since Practice lists right-hand notes first and one press clears both.
function distinctPitches(notes) {
  if (notes.length < 2) return notes;
  const seen = new Set();
  return notes.filter(({pitch}) => {
    if (seen.has(pitch)) return false;
    seen.add(pitch);
    return true;
  });
}

export function paint(practice, noteNames, duration = 0) {
  const {index, steps} = practice;
  const pending = distinctPitches(practice.pending);
  const narrow = lane.clientWidth < 570;
  const enabled = !fingers.hidden && fingers.getAttribute("aria-pressed") === "true";
  if (names !== noteNames || compact !== narrow || enabled !== guided || (index === 0 && practice.state === "ready")) {
    compact = narrow;
    names = noteNames;
    guided = enabled;
    // Fit a lower bass part without scrolling between the hands. On wide
    // screens the guides need space between the parts and above the melody.
    const lowBass = steps.some(step => step.some(n => n.hand === "left" && n.pitch < 48))
      && steps.every(step => step.every(n => n.pitch >= 41 && n.pitch <= 67));
    const highMelody = steps.some(step => step.some(n => n.hand === "right" && n.pitch > 72))
      && steps.every(step => step.every(n => n.pitch >= 48 && n.pitch <= 76));
    // The usual hand illustrations occupy the lanes between C3 and G3,
    // and above A4. Move them to the edges if a note needs that space.
    const edgeGuides = guided && !lowBass && !highMelody && steps.some(step =>
      step.some(n => (n.pitch > 48 && n.pitch < 55) || n.pitch > 69));
    guides.classList.toggle("low-bass", lowBass);
    guides.classList.toggle("high-melody", highMelody);
    guides.classList.toggle("edge-guides", edgeGuides);
    if (lowBass) {
      buildKeys([41, guided && !compact ? 72 : 67]);
    } else if (highMelody) {
      const trebleOnly = steps.every(step => step.every(n => n.pitch >= 60));
      buildKeys([compact && trebleOnly ? 60 : 48, guided && !compact ? 81 : 76]);
    } else if (guided) {
      const left = steps.some(step => step.some(n => n.hand === "left"));
      if (edgeGuides) {
        buildKeys([left ? 43 : 52, compact ? 72 : 77]);
      } else buildKeys(compact ? [left ? 48 : 55, 69] : [48, 76]);
    } else buildKeys(compact ? [55, 69] : [48, 72]);
  }
  const range = rangeFor(pending);
  if (range !== keyboardRange) buildKeys(range);
  drawGuides(practice, pending);

  for (const [pitch, {key}] of positions) {
    const target = practice.timer === null && pending.find(note => note.pitch === pitch);
    key.classList.toggle("right", target?.hand === "right");
    key.classList.toggle("left-hand", target?.hand === "left");
    const guide = guided && !hideHands && (target || pending.find(n => n.keys?.includes(pitch)));
    if (guide?.keys) {
      key.dataset.finger = guide.keys.indexOf(pitch) + 1;
      key.dataset.side = guide.hand;
    } else {
      delete key.dataset.finger;
      delete key.dataset.side;
    }
    // On short black keys the finger marker takes the place of the name.
    if (isBlack(pitch)) key.textContent = target && !guide?.keys ? label(pitch) : "";
  }

  const width = lane.clientWidth, height = lane.clientHeight - 8;
  const spacing = height / Math.max(height < 170 ? 3 : 4, Math.round(height / (compact ? 72 : 95)));
  const keyWidth = keys.firstChild.getBoundingClientRect().width;
  const h = Math.min(74, spacing * .77, keyWidth * 1.4);
  const group = svg("g", {});
  for (let i = 0; i * spacing < height; i++) {
    const notes = i === 0 ? pending : distinctPitches(steps[index + i] ?? []);
    if (!notes.length || notes.some(n => !positions.has(n.pitch))) break;
    for (const note of notes) {
      const center = positions.get(note.pitch).center;
      let w = Math.min(keyWidth * .82, 88);
      for (const other of notes) {
        if (other.pitch !== note.pitch) {
          w = Math.min(w, Math.abs(center - positions.get(other.pitch).center) * width - 3);
        }
      }
      drawNote(group, note, center * width, height - i * spacing - 2, Math.max(7, w), h, i === 0);
    }
  }
  lane.replaceChildren(group);
  if (duration && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    group.animate([{transform: "translateY(-" + spacing + "px)"}, {transform: "translateY(0)"}],
      {duration, easing: "ease-out"});
  }
  document.querySelector("#hint").textContent = pending.length
    ? "Play " + pending.map(n => letters[n.pitch % 12] + octave(n.pitch) +
      (guided && n.keys ? ", " + n.hand + " " + fingerNames[n.keys.indexOf(n.pitch)] : "")).join(" and ") : "";
}

export function feedback(pitch, correct) {
  if (!correct) showHands();
  const position = positions.get(pitch);
  if (!position) {
    // An off-screen miss must not move the learner's target.
    const hint = document.createElement("span");
    hint.className = "miss";
    hint.style[pitch < keyboardRange[0] ? "left" : "right"] = "8px";
    hint.textContent = label(pitch) || "♪";
    effects.append(hint);
    setTimeout(() => hint.remove(), 550);
    return;
  }
  const {key, center} = position;
  const type = correct ? "success" : "wrong";
  key.classList.add(type);
  setTimeout(() => key.classList.remove(type), 300);
  if (!correct) return;

  for (let i = 0; i < 10; i++) {
    const size = 12 + Math.random() * 18;
    const star = svg("svg", {viewBox: "0 0 36 36"});
    star.append(svg("use", {href: "#star", fill: ["#ffe477", "#ff98bc", "#96fbda"][i % 3]}));
    Object.assign(star.style, {
      left: center * 100 + "%", top: lane.clientHeight + "px", width: size + "px", height: size + "px",
    });
    effects.append(star);
    const dx = (Math.random() - .5) * 230, dy = Math.random() * 145 + 50;
    const animation = star.animate([
      {transform: "scale(.4)"},
      {opacity: 1, offset: .6},
      {transform: "translate(" + dx + "px,-" + dy + "px) rotate(140deg)", opacity: 0},
    ], {duration: 500 + Math.random() * 400, easing: "ease-out"});
    animation.onfinish = () => star.remove();
  }
}

let audio;
function sound(pitch) {
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume();
  const t = audio.currentTime;
  const wave = audio.createOscillator(), envelope = audio.createGain();
  wave.type = "triangle";
  wave.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
  envelope.gain.setValueAtTime(0, t);
  envelope.gain.linearRampToValueAtTime(.17, t + .008);
  envelope.gain.exponentialRampToValueAtTime(.0001, t + 1.1);
  wave.connect(envelope).connect(audio.destination);
  wave.start();
  wave.stop(t + 1.1);
}

export function setupPiano(press, refresh) {
  makeGuide("left", refresh);
  makeGuide("right", refresh);
  document.querySelector("#reveal").onclick = () => {
    showHands();
    refresh();
  };
  function play(event) {
    const key = event.target.closest(".key");
    if (!key) return;
    const pitch = Number(key.dataset.pitch);
    press(pitch);
    if (document.querySelector("#sound").getAttribute("aria-pressed") === "true") sound(pitch);
  }
  keys.addEventListener("pointerdown", event => {
    if (event.button === 0) play(event);
  });
  // Avoid a synthetic click landing on the finish dialog after a long touch.
  keys.addEventListener("touchend", event => event.preventDefault(), {passive: false});
  keys.addEventListener("click", event => {
    if (event.detail === 0) play(event); // Keyboard or screen reader activation
  });
  new ResizeObserver(refresh).observe(lane);
}
