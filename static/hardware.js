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
  select.disabled = !available;
  if (!options.some(p => p.id === preferred[type]) && preferred[type] !== "off") {
    preferred[type] = "auto";
  }
  select.value = preferred[type];
  return select.value === "auto" ? auto : options.find(p => p.id === select.value);
}

export function setupHardware(practice, save) {
  let access, input;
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

  function refresh() {
    const next = updatePort("input", access?.inputs);
    const output = updatePort("output", access?.outputs);
    if (input !== next || lights.output !== output) {
      if (input || lights.output) practice.pause();
      if (input) input.onmidimessage = null;
      input = next;
      if (input) input.onmidimessage = receive;
      lights.output = output;
      practice.updateLights();
    }

    const linked = Boolean(input && output);
    connect.classList.toggle("linked", linked);
    connect.querySelector("span").textContent = linked ? "MIDI connected" : "Connect MIDI";
    if (access) {
      accessButton.hidden = true;
      status.textContent = linked
        ? "Connected. Choose when keys light up in Wait Mode."
        : "Connect the keyboard or select its MIDI ports below. You can also play on screen.";
    }
  }

  async function request(manual) {
    if (!window.isSecureContext || !navigator.requestMIDIAccess) {
      status.textContent = !window.isSecureContext
        ? "Web MIDI needs trusted HTTPS or localhost. See the README for tablet setup."
        : "Web MIDI is unavailable here. Try Chrome, or play on screen.";
      if (manual) open();
      return;
    }
    accessButton.disabled = connect.disabled = true;
    try {
      access = await navigator.requestMIDIAccess({sysex: false});
      access.onstatechange = refresh;
      refresh();
      if (manual && !(input && lights.output)) open();
    } catch (error) {
      // Android can run out of MIDI listeners even with permission granted.
      if (error.name === "InvalidStateError") {
        status.textContent = "MIDI couldn’t start. Save your tabs and restart Chrome. On Android, use Settings → Apps → Chrome → Force stop, then reopen LK Trainer.";
      } else if (error.name === "NotAllowedError" || error.name === "SecurityError") {
        status.textContent = "Allow MIDI in Chrome’s site settings, then reconnect.";
      } else {
        status.textContent = "Couldn’t open MIDI. Check the USB cable and keyboard power, then reconnect.";
      }
      if (manual) open();
    } finally {
      accessButton.disabled = connect.disabled = false;
    }
  }

  for (const [type, select] of Object.entries(ports)) {
    select.onchange = () => {
      preferred[type] = select.value;
      refresh();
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
  connect.onclick = () => access ? open() : request(true);
  accessButton.onclick = () => request(true);
  refresh();
  // Never cover the touch piano with an unsolicited permission prompt.
  navigator.permissions?.query({name: "midi", sysex: false}).then(permission => {
    if (permission.state === "granted" && !access && !connect.disabled) request(false);
  }).catch(() => {});
}
