const RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

function changed(data: unknown): boolean {
  if (typeof data !== "string") return false;
  try {
    const frame: unknown = JSON.parse(data);
    return typeof frame === "object" && frame !== null && Object.keys(frame).length === 2
      && "type" in frame && frame.type === "desk.live-work.changed"
      && "version" in frame && frame.version === 1;
  } catch {
    return false;
  }
}

export function subscribeLiveWork(refresh: () => void) {
  let current: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = RETRY_MS;

  function disconnect() {
    const socket = current;
    if (!socket) return;
    current = undefined;
    socket.onopen = socket.onclose = socket.onerror = socket.onmessage = null;
    socket.close();
  }

  function reconnect() {
    disconnect();
    retry = setTimeout(connect, delay);
    delay = Math.min(delay * 2, MAX_RETRY_MS);
  }

  function connect() {
    let socket: WebSocket;
    try {
      const url = new URL("/ws/desk/live-work", window.location.origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      socket = new window.WebSocket(url.toString());
    } catch {
      reconnect();
      return;
    }
    current = socket;
    socket.onopen = () => {
      delay = RETRY_MS;
      refresh();
    };
    socket.onmessage = event => {
      if (changed(event.data)) refresh();
    };
    socket.onclose = socket.onerror = reconnect;
  }

  connect();
  return () => {
    clearTimeout(retry);
    disconnect();
  };
}
