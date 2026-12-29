// The recorded narrator as a test hears it: __clips = [{ src, at, until, stopped }] (audio clock seconds) for every
// line booked, and __fetched = every /voice/ file asked for. Load beside quiet-audio.js:
// context.addInitScript({ path: 'e2e/clip-log.js' }). The page itself is not changed.
(() => {
  if (window.__clips || !window.AudioBufferSourceNode) return;
  const clips = (window.__clips = []);
  const fetched = (window.__fetched = []);
  const sign = (bytes) => {
    const v = new Uint8Array(bytes);
    let h = 0;
    for (let i = 0; i < v.length; i += 7) h = (Math.imul(h, 31) + v[i]) | 0;
    return `${v.length}:${h}`;
  };
  const byBytes = new Map();
  const byBuffer = new WeakMap();
  const read = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () {
    const bytes = await read.call(this);
    const path = new URL(this.url, location.href).pathname;
    if (path.startsWith('/voice/')) {
      fetched.push(path);
      byBytes.set(sign(bytes), path);
    }
    return bytes;
  };
  const Base = window.BaseAudioContext ?? window.AudioContext;
  const decode = Base.prototype.decodeAudioData;
  Base.prototype.decodeAudioData = async function (bytes, ...rest) {
    const src = byBytes.get(sign(bytes));
    const buffer = await decode.call(this, bytes, ...rest);
    if (src) byBuffer.set(buffer, src);
    return buffer;
  };
  const { start, stop } = AudioBufferSourceNode.prototype;
  const live = new WeakMap();
  AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
    const src = this.buffer && byBuffer.get(this.buffer);
    if (src) {
      const context = this.context;
      window.__audioNow = () => context.currentTime;
      const at = Math.max(when, context.currentTime);
      const entry = { src, at, until: at + this.buffer.duration, stopped: null };
      clips.push(entry);
      live.set(this, entry);
    }
    return start.call(this, when, ...rest);
  };
  AudioBufferSourceNode.prototype.stop = function (...args) {
    const entry = live.get(this);
    if (entry) entry.stopped = this.context.currentTime;
    return stop.apply(this, args);
  };
})();
