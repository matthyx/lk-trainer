import test from "node:test";
import assert from "node:assert/strict";
import {readdir, readFile} from "node:fs/promises";
import {setTimeout as wait} from "node:timers/promises";
import {parseMidi, midiSteps} from "../static/midi-parser.js";
import {jsonSteps} from "../static/songs.js";
import {Practice, Lights} from "../static/practice.js";
import {createScreenLock} from "../static/wake-lock.js";

// Synthetic events at 480 ticks per beat. Every track ends with the standard meta event.
function smf(format, ...tracks) {
  const bytes = [...Buffer.from("MThd"), 0, 0, 0, 6, 0, format, 0, tracks.length, 1, 224];
  for (const track of tracks) {
    bytes.push(...Buffer.from("MTrk"), 0, 0, 0, track.length + 4, ...track, 0, 255, 47, 0);
  }
  return Uint8Array.from(bytes).buffer;
}

test("format 0 handles running status, Note Off, zero velocity and variable-length deltas", () => {
  const midi = parseMidi(smf(0, [
    0, 0xc0, 3, 0, 0xd0, 1, 0, 0xf0, 2, 1, 0xf7,
    0, 0x90, 60, 90, 10, 64, 80, 10, 67, 80,
    0x81, 0x00, 60, 0, 10, 0x80, 64, 50, 0, 67, 0,
  ]));
  assert.deepEqual(midi.parts[0].notes.map(n => n.end), [148, 158, 158]);
  assert.deepEqual(midiSteps(midi), jsonSteps([[60, 64], 67]));
});

test("format 1 uses absolute ticks across tracks and lets a learner reassign parts", () => {
  const midi = parseMidi(smf(1,
    [0, 0xff, 0x51, 3, 7, 0xa1, 0x20],
    [0, 0x91, 48, 80, 120, 0x81, 48, 0],
    [9, 0x90, 72, 90, 41, 69, 90],
    [0, 0x99, 40, 100],
  ));
  assert.deepEqual(midi.parts.map(p => p.hand), ["left", "right", "off"]);
  assert.deepEqual(midiSteps(midi), jsonSteps([{right: 72, left: 48}, 69]));
  midi.parts[0].hand = "off";
  assert.deepEqual(midiSteps(midi), jsonSteps([72, 69]));
});

test("split a single channel for chords spanning C4, keep a solo melody together", () => {
  assert.deepEqual(midiSteps(parseMidi(smf(0, [0, 144, 48, 70, 0, 60, 90]))),
    jsonSteps([{left: 48, right: 60}]));
  assert.deepEqual(midiSteps(parseMidi(smf(0, [0, 144, 48, 70, 90, 60, 90]))),
    jsonSteps([48, 60]));
});

test("every starter song has complete finger guides in all three hand modes", async () => {
  const folder = new URL("../static/songs/", import.meta.url);
  const files = await readdir(folder);
  for (const file of files.filter(name => name.endsWith(".json"))) {
    const steps = jsonSteps(JSON.parse(await readFile(new URL(file, folder), "utf8")));
    for (const mode of ["right", "left", "both"]) {
      const engine = new Practice(new Lights({right: 3, left: 2}), () => {}, () => {});
      engine.delay = 0;
      engine.reset(steps, mode);
      for (const notes of engine.steps) {
        for (const {hand, pitch, keys} of notes) {
          const context = file + ", " + mode + " step " + (engine.index + 1) + ", " + hand + " hand";
          assert.ok(keys?.includes(pitch), context);
          assert.equal(keys.length, 5, context);
          assert.ok(keys.every(p => p >= 36 && p <= 96), context);
        }
        // A shared note takes only one press, even when both hands have a guide.
        for (const pitch of new Set(notes.map(note => note.pitch))) engine.press(pitch);
      }
      assert.equal(engine.state, "done", file + ", " + mode);
    }
  }
});

test("Frère Jacques has a playable finger for each note in all three hand modes", async () => {
  const file = new URL("../static/songs/Frère Jacques.json", import.meta.url);
  const steps = jsonSteps(JSON.parse(await readFile(file, "utf8")));
  const melody = [1,2,3,1, 1,2,3,1, 3,4,5, 3,4,5, 4,5,4,3,2,1, 4,5,4,3,2,4, 4,1,4, 4,1,4];
  const bass = [5,5,5,5,1,5,1,5,5,5];
  for (const mode of ["right", "left", "both"]) {
    const engine = new Practice(new Lights({right: 3, left: 2}), () => {}, () => {});
    engine.delay = 0;
    engine.reset(steps, mode);
    const fingers = {right: [], left: []};
    for (const notes of engine.steps) {
      for (const {hand, pitch, keys} of notes) {
        fingers[hand].push(keys.indexOf(pitch) + 1);
        engine.press(pitch);
      }
    }
    assert.equal(engine.state, "done");
    assert.deepEqual(fingers.right, mode === "left" ? [] : melody);
    assert.deepEqual(fingers.left, mode === "right" ? [] : bass);
  }
});

for (const [title, melody, bass] of [["Petit Papa Noël", 58, 17], ["Happy Birthday", 25, 9]]) {
  test(title + " has white-key fingering for the melody and optional bass", async () => {
    const file = new URL("../static/songs/" + title + ".json", import.meta.url);
    const steps = jsonSteps(JSON.parse(await readFile(file, "utf8")));
    assert.equal(steps.length, melody);
    assert.equal(steps.filter(s => s.left.length).length, bass);
    for (const {right, left, rightKeys, leftKeys} of steps) {
      assert.equal(right.length, 1);
      assert.ok(rightKeys.includes(right[0]));
      if (left.length) {
        assert.equal(left.length, 1);
        assert.ok(leftKeys.includes(left[0]));
        assert.ok(leftKeys[0] < rightKeys[0]);
      }
    }
  });
}

test("Mario Bros repeats the same fingering and keeps the bass hand in one position", async () => {
  const file = new URL("../static/songs/Mario Bros (Easy).json", import.meta.url);
  const steps = jsonSteps(JSON.parse(await readFile(file, "utf8")));
  const bass = steps.filter(s => s.left.length);
  assert.equal(steps.length, 74);
  assert.equal(bass.length, 14);
  assert.equal(new Set(bass.flatMap(s => s.left)).size, 3);
  for (const step of bass) {
    assert.deepEqual(step.leftKeys, bass[0].leftKeys);
    assert.ok(step.leftKeys[0] < step.rightKeys[0]);
  }
  // The repeated four-bar phrase and the short chromatic runs.
  assert.deepEqual(steps.slice(7, 24), steps.slice(24, 41));
  assert.deepEqual(steps.slice(41, 46), steps.slice(52, 57));
  assert.deepEqual(steps.slice(41, 46), steps.slice(60, 65));
});

test("The Entertainer guides the pickup, the sixth and both hands through the ending", async () => {
  const file = new URL("../static/songs/The Entertainer (Easy).json", import.meta.url);
  const steps = jsonSteps(JSON.parse(await readFile(file, "utf8")));
  assert.deepEqual(steps.slice(0, 8).map(s => s.right[0]), [62, 63, 64, 72, 64, 72, 64, 72]);
  assert.deepEqual(steps.slice(0, 8).map(s => s.rightKeys.indexOf(s.right[0]) + 1), [1, 2, 1, 5, 1, 5, 1, 5]);
  assert.deepEqual(steps.at(-1).right, [72]);
  assert.deepEqual(steps.at(-1).left, [48]);
  for (const mode of ["right", "left", "both"]) {
    const engine = new Practice(new Lights({right: 3, left: 2}), () => {}, () => {});
    engine.delay = 0;
    engine.reset(steps, mode);
    assert.equal(engine.steps.length, mode === "left" ? 12 : 78);
    for (const notes of engine.steps) {
      assert.equal(new Set(notes.map(n => n.hand)).size, notes.length);
      for (const {hand, pitch, keys} of notes) {
        assert.ok(keys.includes(pitch));
        if (hand === "left") assert.ok(pitch === 48 || pitch === 55);
        engine.press(pitch);
      }
    }
    assert.equal(engine.state, "done");
  }
});

test("explicit finger positions run from thumb to pinky until the next marker", () => {
  const steps = jsonSteps([
    {left: 55, leftKeys: [55, 53, 51, 50, 48]}, {left: 51}, {left: 52, leftThumb: 55},
  ]);
  assert.deepEqual(steps[1].leftKeys, [55, 53, 51, 50, 48]);
  assert.deepEqual(steps[2].leftKeys, [55, 53, 52, 50, 48]);
  for (const rightKeys of [[60], [60, 60, 62, 64, 65], [60, 62, 64, 65, 128], [67, 65, 64, 62, 60]]) {
    assert.throws(() => jsonSteps([{right: 60, rightKeys}]), /thumb to pinky/);
  }
});

test("thumb positions persist by hand and omit unsupported fingering", () => {
  const steps = jsonSteps([
    {right: [60, 64], rightThumb: 60, left: 48, leftThumb: 55},
    {right: 69, left: 55}, {right: 69, rightThumb: 62}, {right: 60, rightThumb: 61},
  ]);
  assert.deepEqual(steps[0].rightKeys, [60, 62, 64, 65, 67]);
  assert.deepEqual(steps[1].leftKeys, [55, 53, 52, 50, 48]);
  assert.equal(steps[1].rightKeys, undefined);
  assert.deepEqual(steps[2].rightKeys, [62, 64, 65, 67, 69]);
  assert.equal(steps[3].rightKeys, undefined);
});

test("reject malformed files, empty steps and invalid pitches", () => {
  assert.throws(() => parseMidi(smf(2, [])));
  assert.throws(() => parseMidi(smf(1, [0, 60, 100])));
  assert.throws(() => parseMidi(smf(0, [0, 144, 60, 70]).slice(0, -1)));
  assert.throws(() => parseMidi(smf(0, [128, 128, 128, 128, 0])));
  for (const invalid of [[], [128], [-1], [{}], [null], [{left: [3.2]}]]) {
    assert.throws(() => jsonSteps(invalid));
  }
});

function setup(mode = "both", guideSound = false, level = "beginner") {
  const sent = [], feedback = [];
  const lights = new Lights({right: 3, left: 2});
  lights.guideSound = guideSound;
  const engine = new Practice(lights, () => {}, (...args) => feedback.push(args));
  engine.setLevel(level);
  engine.reset(jsonSteps([{right: [60, 64], left: 48}, 67]), mode);
  engine.delay = 0;
  lights.output = {send: bytes => sent.push(bytes)};
  engine.start();
  return {engine, sent, feedback};
}

test("advanced hints light only unfinished notes after a miss and reset each step", () => {
  const {engine, sent, feedback} = setup("both", false, "advanced");
  assert.deepEqual(sent, []);
  engine.press(60);
  assert.deepEqual(sent, []);
  engine.press(65);
  assert.deepEqual(feedback, [[60, true], [65, false]]);
  assert.equal(engine.index, 0);
  assert.deepEqual(sent.splice(0), [
    [0xb3, 11, 0], [0x93, 64, 100], [0xb2, 11, 0], [0x92, 48, 100],
  ]);
  engine.press(65);
  assert.deepEqual(sent, []);
  engine.press(48);
  engine.press(64);
  assert.equal(engine.index, 1);
  assert.deepEqual(sent.splice(0), [[0x82, 48, 0], [0x83, 64, 0]]);
  engine.press(67);
  assert.equal(engine.state, "done");
  assert.ok(sent.every(([status]) => (status & 0xf0) === 0xb0));
});

test("advanced remembers hints on resume but clears them on a new song", () => {
  const {engine, sent} = setup("left", false, "advanced");
  engine.pause();
  sent.length = 0;
  engine.start();
  assert.deepEqual(sent, []);
  engine.press(51);
  engine.pause();
  assert.deepEqual(sent.splice(0, 3), [[0xb2, 11, 0], [0x92, 48, 100], [0x82, 48, 0]]);
  sent.length = 0;
  engine.start();
  assert.deepEqual(sent, [[0xb2, 11, 0], [0x92, 48, 100]]);
  engine.reset(jsonSteps([60, 62]), "right");
  sent.length = 0;
  engine.press(60); // A key press can also start a song.
  assert.deepEqual(sent, []);
  engine.press(61);
  assert.deepEqual(sent, [[0xb3, 11, 0], [0x93, 62, 100]]);
});

test("switching levels changes the lights without losing chord progress", () => {
  const {engine, sent} = setup("right");
  engine.press(60);
  sent.length = 0;
  engine.setLevel("advanced");
  assert.deepEqual(sent.splice(0), [[0x83, 64, 0]]);
  engine.setLevel("beginner");
  assert.deepEqual(sent.splice(0), [[0x93, 64, 100]]);
  engine.press(64);
  assert.equal(engine.index, 1);
});

test("wait indefinitely for missing pitches and resume only the unfinished chord", async () => {
  const {engine, sent, feedback} = setup();
  assert.deepEqual(sent.splice(0), [
    [179, 11, 0], [147, 60, 100], [147, 64, 100],
    [178, 11, 0], [146, 48, 100],
  ]);
  engine.press(65);
  assert.deepEqual(feedback, [[65, false]]);
  assert.deepEqual(sent, []);
  engine.press(60);
  await wait(5);
  assert.equal(engine.index, 0);
  assert.deepEqual(sent.splice(0), [[131, 60, 0]]);
  engine.pause();
  assert.deepEqual(sent.splice(0), [
    [131, 64, 0], [130, 48, 0], [176, 123, 0], [178, 123, 0], [179, 123, 0],
    [179, 120, 0], [179, 11, 127], [178, 120, 0], [178, 11, 127],
  ]);
  engine.press(64);
  engine.start();
  assert.deepEqual(sent.splice(0), [[179, 11, 0], [147, 64, 100], [178, 11, 0], [146, 48, 100]]);
  engine.press(64);
  engine.press(48);
  await wait(5);
  assert.deepEqual(sent.splice(0), [[131, 64, 0], [130, 48, 0], [147, 67, 100]]);
  engine.press(67);
  await wait(5);
  assert.equal(engine.state, "done");
  assert.equal(engine.lights.lit.size, 0);
  assert.deepEqual(sent.slice(-4), [[179, 120, 0], [179, 11, 127], [178, 120, 0], [178, 11, 127]]);
});

test("changing songs cancels pending steps and panic covers custom channels", async () => {
  const {engine, sent} = setup("right");
  engine.delay = 1;
  engine.press(60);
  engine.press(64);
  engine.reset(jsonSteps([{left: 50}, 65]), "left");
  engine.lights.channels.left = 7;
  sent.length = 0;
  engine.start();
  await wait(5);
  assert.equal(engine.steps.length, 1);
  assert.deepEqual(sent, [[183, 11, 0], [151, 50, 100]]);
  engine.pause();
  assert.deepEqual(sent.slice(2), [
    [135, 50, 0], [176, 123, 0], [178, 123, 0], [179, 123, 0], [183, 123, 0],
    [183, 120, 0], [183, 11, 127],
  ]);
});

test("the inter-step pause ignores extra input and can be interrupted", async () => {
  const {engine, sent} = setup("right");
  engine.delay = 10;
  engine.press(60);
  engine.press(64);
  engine.press(67);
  assert.equal(engine.index, 1);
  engine.pause();
  sent.length = 0;
  await wait(20);
  assert.deepEqual(sent, []);
  engine.start();
  assert.deepEqual(sent, [[0xb3, 11, 0], [0x93, 67, 100]]);
});

test("one physical press turns off a unison on both channels", () => {
  const {engine, sent} = setup("both", true);
  engine.reset(jsonSteps([{left: 55, right: 55}]), "both");
  sent.length = 0;
  engine.start();
  engine.press(55);
  assert.deepEqual(sent.slice(0, 4), [[147, 55, 100], [146, 55, 100], [131, 55, 0], [130, 55, 0]]);
  assert.equal(engine.state, "done");
});

test("silent guides are the default, one mute per channel until cleanup", () => {
  const lights = new Lights({right: 8, left: 8});
  const sent = [];
  lights.output = {send: bytes => sent.push(bytes)};
  const notes = [{hand: "right", pitch: 60}, {hand: "left", pitch: 48}];
  lights.show(notes);
  lights.show(notes);
  assert.deepEqual(sent, [[0xb8, 11, 0], [0x98, 60, 100], [0x98, 48, 100]]);
  lights.panic();
  assert.deepEqual(sent.slice(-2), [[0xb8, 120, 0], [0xb8, 11, 127]]);
  sent.length = 0;
  lights.guideSound = true;
  lights.show(notes);
  assert.deepEqual(sent, [[0x98, 60, 100], [0x98, 48, 100]]);
  lights.panic();
  assert.equal(sent.some(m => (m[0] & 0xf0) === 0xb0 && m[1] === 11), false);
});

class ScreenLock extends EventTarget {
  released = false;
  async release() {
    this.released = true;
    this.dispatchEvent(new Event("release"));
  }
}

test("hold one screen lock across notes, release on pause and reacquire on resume", async () => {
  const requests = [], locks = [], statuses = [];
  const update = createScreenLock({request(type) {
    requests.push(type);
    const lock = new ScreenLock();
    locks.push(lock);
    return lock;
  }}, status => statuses.push(status));
  await update(false);
  assert.deepEqual(requests, []);
  await Promise.all([update(true), update(true)]);
  await update(true);
  assert.deepEqual(requests, ["screen"]);
  assert.equal(locks[0].released, false);
  await update(false);
  assert.equal(locks[0].released, true);
  await update(true);
  await locks[1].release(); // System revocation.
  assert.deepEqual(statuses, ["Active", "", "Active", "Unavailable"]);
});

test("a late screen lock cannot outlive its song or overwrite a new lock", async () => {
  const old = new ScreenLock(), current = new ScreenLock();
  let resolveFirst;
  const first = new Promise(resolve => resolveFirst = resolve);
  const requests = [first, current];
  const statuses = [];
  const update = createScreenLock({request: () => requests.shift()}, status => statuses.push(status));
  const pending = update(true);
  await update(false);
  await update(true);
  resolveFirst(old);
  await pending;
  assert.equal(old.released, true);
  assert.equal(current.released, false);
  assert.deepEqual(statuses, ["", "Active"]);
  await update(false);
  assert.equal(current.released, true);
});

test("unsupported or denied screen locks allow practice without retrying every note", async () => {
  for (const api of [undefined, {request: async () => { throw new Error("Denied"); }}]) {
    const statuses = [];
    const update = createScreenLock(api, status => statuses.push(status));
    await update(true);
    await update(true);
    assert.deepEqual(statuses, ["Unavailable"]);
    await update(false);
  }
});
