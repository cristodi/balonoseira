(() => {
  "use strict";

  // Frère Jacques, traditional French melody (public domain).
  // The arrangement and its recording are synthesized locally.
  const melody = [
    [0, 1], [2, 1], [4, 1], [0, 1], [0, 1], [2, 1], [4, 1], [0, 1],
    [4, 1], [5, 1], [7, 2], [4, 1], [5, 1], [7, 2],
    [7, .5], [9, .5], [7, .5], [5, .5], [4, 1], [0, 1],
    [7, .5], [9, .5], [7, .5], [5, .5], [4, 1], [0, 1],
    [0, 1], [-5, 1], [0, 2], [0, 1], [-5, 1], [0, 2],
  ];
  const bass = [0, 0, 0, 0, 5, 5, 0, 0, 7, 7, 0, 0, 0, 7, 0, 0];

  function makeMusic(context) {
    const rate = 22050;
    const beat = .5;
    const buffer = context.createBuffer(1, 32 * beat * rate, rate);
    const samples = buffer.getChannelData(0);
    function pluck(pitch, start, length, volume, harmonics) {
      const from = Math.round(start * beat * rate);
      const count = Math.min(samples.length - from, Math.round(length * beat * rate));
      const step = 2 * Math.PI * 261.626 * (2 ** (pitch / 12)) / rate;
      for (let i = 0; i < count; i++) {
        const time = i / rate;
        const amp = volume * Math.min(time / .008, 1) * Math.exp(-time * 6) *
          Math.min((count - i) / (rate * .05), 1);
        samples[from + i] += amp * (Math.sin(i * step) + harmonics * Math.sin(i * step * 2));
      }
    }
    let cursor = 0;
    for (const [pitch, duration] of melody) {
      pluck(pitch + 12, cursor, duration * .92, .24, .28);
      cursor += duration;
    }
    bass.forEach((pitch, i) => {
      pluck(pitch - 24, i * 2, 1.3, .15, .1);
      pluck(pitch - 5, i * 2 + 1.5, .45, .06, .15);
    });
    return buffer;
  }

  function createPlayer() {
    let context, loop, musicBuffer;

    function stopMusic() {
      if (!loop) return;
      loop.stop();
      loop.disconnect();
      loop = null;
    }

    function sync(effects, music) {
      try {
        const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!music) stopMusic();
        if (!Audio || (!effects && !music)) return;
        context ??= new Audio();
        if (context.state !== "running") context.resume().catch(() => {});
        if (!music || loop) return;

        musicBuffer ??= makeMusic(context);
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = musicBuffer;
        source.loop = true;
        gain.gain.value = .17;
        source.connect(gain);
        gain.connect(context.destination);
        source.onended = () => gain.disconnect();
        source.start();
        loop = source;
      } catch {
        // Browser audio is optional. Play can continue silently.
      }
    }

    function effect(bonus, marble) {
      if (context?.state !== "running") return;
      const now = context.currentTime;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = marble ? "triangle" : "sine";
      oscillator.frequency.setValueAtTime(marble ? 1000 : bonus ? 670 : 382, now);
      oscillator.frequency.exponentialRampToValueAtTime(marble ? (bonus ? 1490 : 530) :
        (bonus ? 940 : 142), now + .105);
      gain.gain.setValueAtTime(marble ? .10 : .16, now);
      gain.gain.exponentialRampToValueAtTime(.001, now + .13);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now);
      oscillator.stop(now + .14);
    }

    return { sync, stopMusic, effect };
  }

  globalThis.BalonoAudio = { createPlayer };
})();
