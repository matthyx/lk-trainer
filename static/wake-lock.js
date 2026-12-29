// Request once per play session, even when the browser refuses the lock.
export function createScreenLock(api, report) {
  if (!api) {
    report("Unavailable");
    return () => {};
  }

  let session;
  return async function keepAwake(active) {
    if (active === Boolean(session)) return;
    if (!active) {
      const {lock} = session;
      session = null;
      report("");
      await lock?.release().catch(() => {});
      return;
    }

    const current = {};
    session = current;
    const unavailable = () => {
      if (session === current) report("Unavailable");
    };
    try {
      const lock = await api.request("screen");
      // The song may have stopped or restarted while the request was pending.
      if (session !== current) {
        await lock.release();
        return;
      }
      current.lock = lock;
      lock.addEventListener("release", unavailable, {once: true});
      report(lock.released ? "Unavailable" : "Active");
    } catch {
      unavailable();
    }
  };
}
