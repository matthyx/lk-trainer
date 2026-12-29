export class Lights {
  output = null;
  lit = new Map();
  guideSound = false;
  mutedChannels = new Set();

  constructor(channels) {
    this.channels = channels;
  }

  send(bytes) {
    // A disconnected port may throw before Web MIDI delivers its statechange.
    if (!this.output || this.output.state === "disconnected") return;
    try {
      this.output.send(bytes);
    } catch (error) {
      console.warn("MIDI output unavailable", error);
    }
  }

  show(notes) {
    if (!this.output) return;
    for (const {hand, pitch} of notes) {
      const channel = this.channels[hand];
      const id = channel * 128 + pitch;
      if (this.lit.has(id)) continue;
      // The Casio's incoming MIDI parts have their own expression (CC11).
      // Keep Note On at full guide velocity so the key still lights.
      if (!this.guideSound && !this.mutedChannels.has(channel)) {
        this.send([0xb0 | channel, 11, 0]);
        this.mutedChannels.add(channel);
      }
      this.send([0x90 | channel, pitch, 100]);
      this.lit.set(id, {channel, pitch});
    }
  }

  off(key) {
    for (const [id, {channel, pitch}] of this.lit) {
      if (key !== undefined && key !== pitch) continue;
      this.send([0x80 | channel, pitch, 0]);
      this.lit.delete(id);
    }
  }

  panic() {
    this.off();
    for (const channel of new Set([0, 2, 3, this.channels.left, this.channels.right])) {
      this.send([0xb0 | channel, 123, 0]);
    }
    for (const channel of this.mutedChannels) {
      // Stop any lingering release or sustain before restoring expression.
      this.send([0xb0 | channel, 120, 0]);
      this.send([0xb0 | channel, 11, 127]);
    }
    this.mutedChannels.clear();
  }
}

export class Practice {
  state = "ready";
  level = "beginner";
  missed = false;
  steps = [];
  index = 0;
  pending = [];
  delay = 200;
  timer = null;

  constructor(lights, render, feedback) {
    this.lights = lights;
    this.render = render;
    this.feedback = feedback;
  }

  reset(steps, mode) {
    this.stop();
    this.steps = steps.map(step => ["right", "left"]
      .filter(hand => mode === "both" || hand === mode)
      .flatMap(hand => step[hand].map(pitch => ({hand, pitch, keys: step[hand + "Keys"]})))
    ).filter(notes => notes.length);
    this.index = 0;
    this.missed = false;
    this.pending = this.steps[0] ?? [];
    this.state = "ready";
    this.render();
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.lights.panic();
  }

  pause() {
    this.stop();
    if (this.state !== "playing") return;
    this.state = "paused";
    this.render();
  }

  start() {
    if (!this.pending.length) return;
    this.state = "playing";
    this.updateLights();
    this.render();
  }

  setLevel(level) {
    if (level === this.level) return;
    this.level = level;
    this.missed = false;
    this.updateLights();
  }

  // Only the Casio hints depend on difficulty. The screen always shows pending notes.
  updateLights() {
    if (this.state !== "playing" || this.timer !== null) return;
    if (this.level === "advanced" && !this.missed) this.lights.off();
    else this.lights.show(this.pending);
  }

  press(pitch) {
    if (this.state === "ready") this.start();
    if (this.state !== "playing" || this.timer !== null) return;
    if (!this.pending.some(note => note.pitch === pitch)) {
      this.missed = true;
      this.updateLights();
      this.feedback(pitch, false);
      this.render();
      return;
    }

    this.lights.off(pitch);
    this.feedback(pitch, true);
    this.pending = this.pending.filter(note => note.pitch !== pitch);
    if (this.pending.length) {
      this.render();
      return;
    }

    // Commit the completed step now. Pausing mid-transition resumes at the next one.
    this.index++;
    this.missed = false;
    this.pending = this.steps[this.index] ?? [];
    if (!this.pending.length) {
      this.state = "done";
      this.lights.panic();
      this.render();
      return;
    }

    const advance = () => {
      this.timer = null;
      this.updateLights();
      this.render();
    };
    if (!this.delay) return advance();
    this.timer = setTimeout(advance, this.delay);
    this.render(this.delay);
  }
}
