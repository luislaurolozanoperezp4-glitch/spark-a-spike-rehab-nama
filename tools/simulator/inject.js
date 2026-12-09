// Loaded only by tools/simulator/serve.py, before the app starts: replaces the
// robot's WebSocket and HTTP API with the simulated robot in sim.js.
(() => {
  localStorage.setItem('transport', 'ws');
  window.WebSocket = class {
    constructor() {
      this.readyState = 0;
      import('/__sim/sim.js').then(({ SimRobot }) => {
        window.__sim = window.__sim || new SimRobot();
        const s = window.__sim.openSocket(); this._s = s;
        s.onopen = () => { this.readyState = 1; this.onopen?.(); };
        s.onmessage = (e) => this.onmessage?.(e);
        s.onclose = () => { this.readyState = 3; this.onclose?.(); };
      });
    }
    send(t) { this._s?.send(t); }
    close() { this._s?.close(); }
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, o) => {
    const u = String(url);
    if (u.includes('/api/')) {
      while (!window.__sim) await new Promise((r) => setTimeout(r, 50));
      const path = u.slice(u.indexOf('/api/'));
      const body = path.startsWith('/api/download') ? await window.__sim.httpText(path) : JSON.stringify(await window.__sim.httpJSON(path));
      return new Response(body, { status: 200 });
    }
    return realFetch(url, o);
  };
})();
