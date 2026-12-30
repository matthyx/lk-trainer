// One MIDIAccess per page. Reopening its ports is cheaper than asking Chrome
// to initialize the Android MIDI manager again.
export function createMidiSession(practice, {request, select, receive, report}) {
  let access, input, output, selection;
  let busy = false, suspended = false, changed = false;
  let closing;

  function release() {
    // Panic while the output is still usable, before detaching either port.
    practice.pause();
    if (input) input.onmidimessage = null;
    const ports = [input, output].filter(Boolean);
    input = output = undefined;
    practice.lights.output = null;
    // Unplugged ports may reject close(). Still release the other one.
    if (ports.length) closing = Promise.allSettled(ports.map(async port => port.close()));
    return closing;
  }

  function refresh() {
    if (suspended || !access) return;
    if (busy) {
      changed = true;
      return;
    }
    // Opening and closing a port also fires statechange. Only a different
    // selection should interrupt a lesson or retry a failed port.
    const next = select(access);
    if (next.input !== selection?.input || next.output !== selection?.output) return connect(false);
  }

  async function connect(manual = true) {
    if (busy || suspended) return;
    busy = true;
    report({access, busy});
    let error;
    try {
      if (!access) access = await request();
      if (suspended) return;
      access.onstatechange = refresh;
      if (input || output) release();
      await closing;
      if (suspended) return;

      // Read the latest port list after closing. A USB power cycle can
      // replace both port objects, even when their names stay the same.
      changed = false;
      selection = select(access);
      ({input, output} = selection);
      await Promise.all([input?.open(), output?.open()]);
      if (suspended || (!input && !output)) return;
      if (input) input.onmidimessage = receive;
      practice.lights.output = output;
      practice.updateLights();
    } catch (reason) {
      error = reason;
      await release();
    } finally {
      busy = false;
      if (!suspended) {
        report({access, busy, linked: Boolean(input && output), manual, error});
        if (changed) refresh();
      }
    }
  }

  function suspend() {
    suspended = true;
    selection = undefined;
    if (access) access.onstatechange = null;
    return release();
  }

  function restore() {
    if (!suspended) return;
    suspended = false;
    if (access) access.onstatechange = refresh;
    if (busy) changed = true;
    else if (access) return connect(false);
    else report({busy});
  }

  return {connect, refresh, suspend, restore};
}
