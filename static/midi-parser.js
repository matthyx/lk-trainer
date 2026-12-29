// Standard MIDI Files, formats 0 and 1. Wait Mode uses ticks, not wall time.
class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
  }

  take(length) {
    if (this.pos + length > this.bytes.length) throw Error("Incomplete MIDI file.");
    const start = this.pos;
    this.pos += length;
    return this.bytes.subarray(start, this.pos);
  }

  byte() {
    if (this.pos >= this.bytes.length) throw Error("Incomplete MIDI event.");
    return this.bytes[this.pos++];
  }

  uint16() {
    return this.byte() * 256 + this.byte();
  }

  variable() {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      n = n * 128 + (b & 127);
      if (b < 128) return n;
    }
    throw Error("Invalid MIDI event length.");
  }

  chunk(tag) {
    if (String.fromCharCode(...this.take(4)) !== tag) throw Error("Expected MIDI chunk " + tag + ".");
    return new Reader(this.take(this.uint16() * 65536 + this.uint16()));
  }
}

function readTrack(reader, index) {
  const channels = new Map();
  const sounding = new Map();
  let tick = 0, running = 0, name = "";
  while (reader.pos < reader.bytes.length) {
    tick += reader.variable();
    let status = reader.byte();
    if (status === 0xff || status === 0xf0 || status === 0xf7) {
      running = 0;
      const meta = status === 0xff ? reader.byte() : -1;
      const bytes = reader.take(reader.variable());
      if (meta === 3) name = new TextDecoder().decode(bytes.subarray(0, 100)).trim();
      if (meta === 0x2f) break;
      continue;
    }
    if (status < 128) {
      if (!running) throw Error("Missing MIDI running status.");
      status = running;
      reader.pos--;
    } else {
      if (status >= 0xf0) throw Error("Unsupported MIDI status.");
      running = status;
    }
    const kind = status >> 4, channel = status & 15;
    const pitch = reader.byte();
    const velocity = kind === 12 || kind === 13 ? 0 : reader.byte();
    if (pitch >= 128 || velocity >= 128) throw Error("Invalid MIDI data byte.");
    if (kind !== 9 && kind !== 8) continue;

    const id = channel * 128 + pitch;
    if (kind === 9 && velocity > 0) {
      if (!channels.has(channel)) channels.set(channel, []);
      const note = {tick, pitch, end: null};
      channels.get(channel).push(note);
      if (!sounding.has(id)) sounding.set(id, []);
      sounding.get(id).push(note);
    } else {
      // Note On with velocity zero is also Note Off.
      const note = sounding.get(id)?.shift();
      if (note) note.end = tick;
    }
  }

  return Array.from(channels, ([channel, notes]) => ({
    name: (name || "Track " + (index + 1)) + " · Ch " + (channel + 1),
    channel, notes,
  }));
}

export function parseMidi(buffer) {
  const file = new Reader(new Uint8Array(buffer));
  const header = file.chunk("MThd");
  const format = header.uint16(), count = header.uint16(), division = header.uint16();
  if (format > 1 || !count || (format === 0 && count !== 1)) {
    throw Error("Please choose a format 0 or 1 MIDI file.");
  }
  if (!division) throw Error("Invalid MIDI timing.");
  // Allow a slight spread within a chord (1/32 of a beat, or 16 ms for SMPTE).
  const tolerance = Math.floor(division & 0x8000
    ? (256 - (division >> 8)) * (division & 255) * 0.016
    : division / 32);
  const parts = [];
  for (let i = 0; i < count; i++) parts.push(...readTrack(file.chunk("MTrk"), i));
  if (!parts.length) throw Error("No notes found in this file.");

  // Ignore General MIDI percussion by default. Keep all parts available for editing.
  const pitched = parts.filter(part => part.channel !== 9);
  const voices = pitched.length ? pitched : parts;
  const mean = part => part.notes.reduce((sum, n) => sum + n.pitch, 0) / part.notes.length;
  const highest = voices.reduce((a, b) => mean(a) >= mean(b) ? a : b);
  for (const part of parts) {
    if (!voices.includes(part)) part.hand = "off";
    else if (/\b(lh|left|bass)\b/i.test(part.name)) part.hand = "left";
    else if (/\b(rh|right|melody)\b/i.test(part.name)) part.hand = "right";
    else if (voices.length > 1) part.hand = part === highest ? "right" : "left";
    else {
      // A single melody can dip below middle C. Only split on evidence of two voices.
      const together = part.notes.some((n, i, notes) => i &&
        n.tick - notes[i - 1].tick <= tolerance && (n.pitch < 60) !== (notes[i - 1].pitch < 60));
      part.hand = together ? "split" : "right";
    }
  }
  return {parts, tolerance};
}

export function midiSteps({parts, tolerance}) {
  const events = [];
  for (const {hand, notes} of parts) {
    if (hand === "off") continue;
    for (const {tick, pitch} of notes) {
      const side = hand === "split" ? (pitch < 60 ? "left" : "right") : hand;
      events.push({tick, pitch, side});
    }
  }
  events.sort((a, b) => a.tick - b.tick);
  const steps = [];
  let start = -Infinity;
  for (const {tick, pitch, side} of events) {
    // Anchor to the first note so a fast run cannot merge into one long chord.
    if (tick - start > tolerance) {
      start = tick;
      steps.push({left: [], right: []});
    }
    const pitches = steps.at(-1)[side];
    if (!pitches.includes(pitch)) pitches.push(pitch);
  }
  return steps;
}
