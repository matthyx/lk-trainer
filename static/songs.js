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

export function jsonSteps(data) {
  const steps = data?.steps ?? data;
  if (!Array.isArray(steps) || !steps.length) throw Error("This song needs an array of steps.");
  return steps.map((step, index) => {
    if (typeof step === "number" || Array.isArray(step)) step = {right: step};
    const right = notes(step?.right ?? []), left = notes(step?.left ?? []);
    if (!right.length && !left.length) throw Error("No notes in step " + (index + 1) + ".");
    return {right, left};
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
