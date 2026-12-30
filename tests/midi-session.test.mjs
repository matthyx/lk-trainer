import test from "node:test";
import assert from "node:assert/strict";
import {createMidiSession} from "../static/midi-session.js";
import {Lights, Practice} from "../static/practice.js";

function fixture() {
  const events = [], reports = [];
  const lights = new Lights({right: 3, left: 2});
  const practice = new Practice(lights, () => {}, () => {});
  practice.reset([{right: [60, 64], left: []}], "right");
  const access = {};
  function port(name) {
    return {
      async open() {
        events.push("open " + name);
        access.onstatechange?.();
      },
      async close() {
        events.push("close " + name);
        access.onstatechange?.();
      },
      send(data) { events.push(data); },
    };
  }
  access.input = port("input");
  access.output = port("output");
  const api = {
    request: async () => { events.push("request"); return access; },
    select: ({input, output}) => ({input, output}),
    receive: pitch => practice.press(pitch),
    report: state => reports.push(state),
  };
  return {api, practice, access, events, reports, port};
}

test("MIDI is opt-in and reconnects share one access request even during a double tap", async () => {
  const f = fixture();
  const midi = createMidiSession(f.practice, f.api);
  midi.restore();
  midi.refresh();
  assert.deepEqual(f.events, []);
  await Promise.all([midi.connect(), midi.connect()]);
  assert.deepEqual(f.events, ["request", "open input", "open output"]);
  f.practice.start();
  f.access.input.onmidimessage(60);
  await f.access.onstatechange();
  assert.equal(f.practice.state, "playing");
  for (let i = 0; i < 20; i++) await midi.connect();
  assert.equal(f.events.filter(e => e === "request").length, 1);
  assert.equal(f.events.filter(e => e === "open input").length, 21);
  assert.equal(f.events.filter(e => e === "open output").length, 21);
  assert.equal(f.practice.state, "paused");
  const off = f.events.findIndex(e => e[0] === 0x83 && e[1] === 64);
  assert.ok(off >= 0 && off < f.events.indexOf("close output"));
  f.practice.start();
  f.access.input.onmidimessage(64);
  assert.equal(f.practice.state, "done");
});

test("leaving removes handlers and closes both ports, restoring reuses access", async () => {
  const f = fixture();
  const midi = createMidiSession(f.practice, f.api);
  await midi.connect();
  f.practice.start();
  await midi.suspend();
  assert.equal(f.access.onstatechange, null);
  assert.equal(f.access.input.onmidimessage, null);
  assert.equal(f.practice.lights.output, null);
  assert.deepEqual(f.events.slice(-2), ["close input", "close output"]);
  await midi.restore();
  assert.equal(f.access.input.onmidimessage, f.api.receive);
  assert.equal(f.practice.lights.output, f.access.output);
  assert.equal(f.practice.state, "paused");
  assert.equal(f.events.filter(e => e === "request").length, 1);
});

test("a late permission response cannot reopen ports after leaving", async () => {
  const f = fixture();
  let grant;
  const midi = createMidiSession(f.practice, {...f.api, request: () => new Promise(resolve => grant = resolve)});
  const pending = midi.connect();
  midi.suspend();
  grant(f.access);
  await pending;
  assert.equal(f.access.onstatechange, undefined);
  assert.deepEqual(f.events, []);
  await midi.restore();
  assert.equal(f.access.input.onmidimessage, f.api.receive);
});

test("unplug and replacement rebind both ports despite a failed close", async () => {
  const f = fixture();
  const midi = createMidiSession(f.practice, f.api);
  await midi.connect();
  const old = f.access.input;
  old.close = async () => { throw Error("unplugged"); };
  f.access.input = f.access.output = undefined;
  await f.access.onstatechange();
  assert.equal(old.onmidimessage, null);
  assert.equal(f.reports.at(-1).linked, false);
  assert.ok(f.events.includes("close output"));
  f.access.input = f.port("new input");
  f.access.output = f.port("new output");
  await f.access.onstatechange();
  assert.equal(f.access.input.onmidimessage, f.api.receive);
  assert.equal(f.practice.lights.output, f.access.output);
  assert.equal(f.events.filter(e => e === "request").length, 1);
});

test("failed open waits for a retry without a new access request or a statechange loop", async () => {
  const f = fixture();
  const midi = createMidiSession(f.practice, f.api);
  const open = f.access.output.open;
  f.access.output.open = async () => { throw Error("port busy"); };
  await midi.connect();
  assert.match(f.reports.at(-1).error.message, /busy/);
  assert.equal(f.practice.lights.output, null);
  assert.equal(f.access.input.onmidimessage, null);
  f.access.output.open = open;
  await f.access.onstatechange();
  assert.equal(f.reports.at(-1).linked, false);
  await midi.connect();
  assert.equal(f.reports.at(-1).linked, true);
  assert.equal(f.events.filter(e => e === "request").length, 1);
});
