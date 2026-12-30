import {createMidiSession} from "./midi-session.js";

const $ = selector => document.querySelector(selector);
const drawer = $("#hardware");
const status = $("#midi-status");
const connect = $("#connect");
const accessButton = $("#access");
const ports = {input: $("#input"), output: $("#output")};
const preferred = {input: "auto", output: "auto"};

function updatePort(type, available) {
  const select = ports[type];
  const options = [...(available?.values() ?? [])].filter(p => p.state !== "disconnected");
  const auto = options.find(p => /casio|lk/i.test(p.name));
  select.replaceChildren(new Option("Auto" + (auto ? " · " + auto.name : " · Casio / LK"), "auto"),
    ...options.map(p => new Option(p.name, p.id)), new Option("Off", "off"));
  if (!options.some(p => p.id === preferred[type]) && preferred[type] !== "off") {
    preferred[type] = "auto";
  }
  select.value = preferred[type];
  return select.value === "auto" ? auto : options.find(p => p.id === select.value);
}

export function setupHardware(practice, save) {
  const {lights} = practice;

  function open() {
    if (drawer.open) return;
    practice.pause();
    drawer.showModal();
  }

  function receive({data}) {
    if (document.hidden || $("dialog[open]")) return;
    const [status, pitch, velocity] = data;
    if ((status & 0xf0) === 0x90 && velocity > 0) practice.press(pitch);
  }

  function report({access, busy, linked, manual, error}) {
    accessButton.disabled = connect.disabled = busy;
    ports.input.disabled = ports.output.disabled = busy || !access;
    const action = access ? "Reconnect MIDI" : "Connect MIDI";
    accessButton.querySelector("span").textContent = busy ? "Connecting…" : action;
    connect.classList.toggle("linked", Boolean(linked));
    connect.querySelector("span").textContent = busy ? "Connecting…" : linked ? "MIDI connected" : action;
    if (busy) {
      status.textContent = "Looking for the keyboard…";
    } else if (error) {
      // Android can run out of MIDI listeners even with permission granted.
      if (access) {
        status.textContent = "Couldn’t open a MIDI port. Check the keyboard and selected ports, then tap Reconnect MIDI.";
      } else if (error.name === "InvalidStateError") {
        status.textContent = "MIDI couldn’t start. Save your tabs and restart Chrome. On Android, use Settings → Apps → Chrome → Force stop, then reopen LK Trainer.";
      } else if (error.name === "NotAllowedError" || error.name === "SecurityError") {
        status.textContent = "Allow MIDI in Chrome’s site settings, then reconnect.";
      } else {
        status.textContent = "Couldn’t open MIDI. Check the USB cable and keyboard power, then reconnect.";
      }
    } else if (linked) {
      status.textContent = practice.state === "paused"
        ? "Connected. Close this panel and tap Resume to keep playing."
        : "Connected. Choose when keys light up in Wait Mode.";
    } else {
      status.textContent = "Plug in the keyboard or select its MIDI ports below. You can also play on screen.";
    }
    if (manual && !linked) open();
  }

  const session = createMidiSession(practice, {
    request: () => navigator.requestMIDIAccess({sysex: false}),
    select: access => ({
      input: updatePort("input", access.inputs),
      output: updatePort("output", access.outputs),
    }),
    receive, report,
  });

  function connectMidi() {
    if (!window.isSecureContext || !navigator.requestMIDIAccess) {
      status.textContent = !window.isSecureContext
        ? "Web MIDI needs trusted HTTPS or localhost. See the README for tablet setup."
        : "Web MIDI is unavailable here. Try Chrome, or play on screen.";
      open();
      return;
    }
    session.connect();
  }

  for (const [type, select] of Object.entries(ports)) {
    updatePort(type);
    select.disabled = true;
    select.onchange = () => {
      preferred[type] = select.value;
      session.refresh();
    };
  }
  for (const hand of ["right", "left"]) {
    const select = $("#" + hand + "-channel");
    for (let i = 0; i < 16; i++) select.add(new Option(String(i + 1).padStart(2, "0"), i));
    select.value = lights.channels[hand];
    select.onchange = () => {
      practice.pause();
      lights.channels[hand] = Number(select.value);
      save();
    };
  }
  const guideSound = $("#guide-sound");
  guideSound.checked = lights.guideSound;
  guideSound.onchange = () => {
    practice.pause();
    lights.guideSound = guideSound.checked;
    save();
  };
  $("#setup").onclick = open;
  $("#panic").onclick = () => practice.pause();
  // Wait for a tap even if permission was granted on a previous visit.
  connect.onclick = () => connect.classList.contains("linked") ? open() : connectMidi();
  accessButton.onclick = connectMidi;
  window.addEventListener("pagehide", session.suspend);
  window.addEventListener("pageshow", session.restore);
}
