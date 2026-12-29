import {parseMidi, midiSteps} from "./midi-parser.js";

async function fetchFile(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error("Couldn’t open the song. Check the song folder and try again.");
  return response;
}

export async function listSongs() {
  return (await fetchFile("/api/songs")).json();
}

function notes(value) {
  const pitches = Array.isArray(value) ? value : [value];
  if (pitches.some(n => !Number.isInteger(n) || n < 0 || n > 127)) {
    throw Error("Use MIDI notes from 0 to 127.");
  }
  return [...new Set(pitches)];
}

// A thumb marker starts a five-white-key position lasting until the next marker.
// Keys run from thumb to pinky, in opposite directions for the two hands.
function placement(thumb, hand) {
  const white = [0, 2, 4, 5, 7, 9, 11];
  if (!Number.isInteger(thumb) || !white.includes(thumb % 12) || thumb < 0 || thumb > 127) return;
  const keys = [thumb];
  const direction = hand === "right" ? 1 : -1;
  for (let pitch = thumb + direction; keys.length < 5; pitch += direction) {
    if (pitch < 0 || pitch > 127) return;
    if (white.includes(pitch % 12)) keys.push(pitch);
  }
  return keys;
}

export function jsonSteps(data) {
  const steps = data?.steps ?? data;
  if (!Array.isArray(steps) || !steps.length) throw Error("This song needs an array of steps.");
  const positions = {};
  return steps.map((step, index) => {
    if (typeof step === "number" || Array.isArray(step)) step = {right: step};
    const right = notes(step?.right ?? []), left = notes(step?.left ?? []);
    if (!right.length && !left.length) throw Error("No notes in step " + (index + 1) + ".");
    const result = {right, left};
    for (const hand of ["right", "left"]) {
      const thumb = step[hand + "Thumb"];
      if (thumb !== undefined) positions[hand] = placement(thumb, hand);
      if (result[hand].length && result[hand].every(p => positions[hand]?.includes(p))) {
        result[hand + "Keys"] = positions[hand];
      }
    }
    return result;
  });
}

export async function loadSong(entry) {
  const source = entry.file || await fetchFile(entry.url);
  if (/\.json$/i.test(entry.file?.name || entry.url)) {
    let data;
    try {
      data = JSON.parse(await source.text());
    } catch {
      throw Error("This song isn’t valid JSON.");
    }
    return {...entry, steps: jsonSteps(data)};
  }
  const midi = parseMidi(await source.arrayBuffer());
  return {...entry, midi, steps: midiSteps(midi)};
}
