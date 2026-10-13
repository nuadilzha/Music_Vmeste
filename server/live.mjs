export function createLive() {
  const listeners = new Map();
  let count = 0;
  function emit(userId, type = 'messages') {
    if (userId === '*') {
      for (const id of listeners.keys()) emit(id, type);
      return;
    }
    for (const res of listeners.get(userId) || [])
      if (!res.destroyed && !res.writableNeedDrain)
        res.write(`event: update\ndata: ${JSON.stringify({ type })}\n\n`);
  }
  function connect(req, res, user) {
    if (count >= 200 || (listeners.get(user.id)?.size || 0) >= 3) {
      res.writeHead(503, { 'Retry-After': '30' });
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 10000\n\n');
    const set = listeners.get(user.id) || new Set();
    set.add(res);
    listeners.set(user.id, set);
    count++;
    const timer = setInterval(() => {
      if (res.writableNeedDrain) res.end();
      else res.write(': heartbeat\n\n');
    }, 25000);
    // Re-authenticate periodically through a fresh connection, including after session expiry.
    const expiry = setTimeout(() => res.end(), 5 * 60 * 1000);
    res.on('close', () => {
      clearInterval(timer);
      clearTimeout(expiry);
      set.delete(res);
      count--;
      if (!set.size) listeners.delete(user.id);
    });
  }
  function close() {
    for (const set of listeners.values()) for (const res of set) res.end();
  }
  return { emit, connect, close };
}
