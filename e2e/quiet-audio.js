// Silent-but-testable audio for test browsers (any engine). Audio code runs for real, nothing is audible.
// Why: --mute-audio silences Web Audio/media/WebRTC only. speechSynthesis goes straight to the macOS voice
// and ignores the flag; Playwright WebKit has no mute flag at all.
//
// Playwright:   await context.addInitScript({ path: '<this file>' })   // every context, before newPage()
// browser_exec: cdp('Page.enable'); cdp('Page.addScriptToEvaluateOnNewDocument', source=open('<this file>').read())
//               before goto_url()
// Assert with:  __audio.speech  -> [{ text, lang, voice, rate, volume, queued, start, end, error }] (ms)
//               __audio.peak()  -> current Web Audio output level 0..1, as it would reach the speakers
//               __audio.media   -> [{ src, volume, at }] for every <audio>/<video> play()
(() => {
  if (window.__audio) return;
  const meters = [];
  const log = (window.__audio = {
    speech: [],
    media: [],
    peak: () => Math.max(0, ...meters.map((m) => {
      const buf = new Float32Array(m.fftSize);
      m.getFloatTimeDomainData(buf);
      return buf.reduce((top, v) => Math.max(top, Math.abs(v)), 0);
    })),
  });

  // Speech: the real engine still speaks (real voice, timing, events), at volume 0.
  if (window.SpeechSynthesis) {
    const speak = SpeechSynthesis.prototype.speak;
    SpeechSynthesis.prototype.speak = function (u) {
      const e = { text: u.text, lang: u.lang, voice: u.voice?.name ?? null, rate: u.rate, volume: u.volume, queued: performance.now() };
      log.speech.push(e);
      u.addEventListener('start', () => { e.start = performance.now(); });
      u.addEventListener('end', () => { e.end = performance.now(); });
      u.addEventListener('error', (x) => { e.error = x.error; });
      u.volume = 0;
      return speak.call(this, u);
    };
  }

  // Web Audio: whatever targets the speakers goes meter -> gain 0 -> speakers.
  if (window.AudioNode) {
    const { connect, disconnect } = AudioNode.prototype;
    const taps = new WeakMap();
    const isSpeakers = (n) => n instanceof AudioDestinationNode && !(n.context instanceof OfflineAudioContext);
    const tapOf = (speakers) => {
      const ctx = speakers.context;
      if (!taps.has(ctx)) {
        const meter = ctx.createAnalyser();
        const mute = ctx.createGain();
        mute.gain.value = 0;
        connect.call(meter, mute);
        connect.call(mute, speakers);
        // Chrome swaps the speakers for a makeshift clock after 30 s of pure zeros, and on a busy Mac sound time then ran
        // at a third of real time: sheets "closed while being read" that no player ever sees. A constant at -140 dBFS
        // (0 Hz, far below hearing) keeps the real clock.
        const awake = ctx.createConstantSource();
        awake.offset.value = 1e-7;
        connect.call(awake, speakers);
        awake.start();
        taps.set(ctx, meter);
        meters.push(meter);
      }
      return taps.get(ctx);
    };
    AudioNode.prototype.connect = function (dst, ...rest) {
      if (!isSpeakers(dst)) return connect.call(this, dst, ...rest);
      connect.call(this, tapOf(dst), ...rest);
      return dst;
    };
    AudioNode.prototype.disconnect = function (dst, ...rest) {
      if (dst === undefined) return disconnect.call(this);
      return disconnect.call(this, isSpeakers(dst) ? tapOf(dst) : dst, ...rest);
    };
  }

  // <audio>/<video> (voice chat, files): the page reads back the volume it set, the real one stays 0.
  const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const wanted = new WeakMap();
  Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
    configurable: true,
    enumerable: true,
    get() { return wanted.get(this) ?? 1; },
    set(v) { native.set.call(this, v); wanted.set(this, native.get.call(this)); native.set.call(this, 0); },
  });
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    native.set.call(this, 0);
    log.media.push({ src: this.srcObject ? 'stream' : this.currentSrc || this.src, volume: this.volume, at: performance.now() });
    return play.call(this);
  };
})();
