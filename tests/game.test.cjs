const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function boot(returnUrl = "", data = new Map()) {
  const dist = join(__dirname, "../dist");
  let now = 0, nextId = 0;
  const elements = new Map(), frames = new Map(), timers = new Map();
  const document = {
    activeElement: null,
    hidden: false,
    getElementById: (id) => elements.get(id),
    createElement: () => element(),
    querySelectorAll: () => [],
  };
  document.documentElement = element();
  const window = { ...events(), scrollTo() {} };

  function events() {
    const listeners = new Map();
    return {
      addEventListener(type, callback) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(callback);
      },
      emit(type, extra = {}) {
        for (const callback of listeners.get(type) ?? []) callback({ preventDefault() {}, ...extra });
        this["on" + type]?.();
      },
    };
  }

  function element() {
    const attrs = new Map();
    return {
      ...events(),
      children: [], hidden: false, isConnected: false, className: "", textContent: "",
      clientWidth: 298, clientHeight: 350,
      setAttribute: (key, value) => attrs.set(key, value),
      attribute: (key) => attrs.get(key),
      style: { setProperty() {} },
      classList: { toggle() {}, contains() { return false; } },
      append(...nodes) {
        for (const node of nodes) {
          node.parentElement = this;
          node.isConnected = true;
          this.children.push(node);
        }
      },
      replaceChildren(...nodes) {
        for (const node of [...this.children]) node.remove();
        this.append(...nodes);
      },
      remove() {
        this.isConnected = false;
        this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      },
      focus() { document.activeElement = this; },
    };
  }

  const docEvents = events();
  document.addEventListener = docEvents.addEventListener;
  document.emit = docEvents.emit;
  const markup = readFileSync(join(dist, "index.html"), "utf8");
  for (const m of markup.matchAll(/<[^<>]*\sid="([^"]+)"([^<>]*)>/g)) {
    const node = element();
    node.hidden = m[2].includes(" hidden");
    elements.set(m[1], node);
  }
  const $ = document.getElementById;
  element().append($("time"));
  const sandbox = vm.createContext({
    document, window, URL, location: { href: "https://games.example/balonoseira/" },
    performance: { now: () => now },
    localStorage: { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) },
    ResizeObserver: class { observe() {} },
    requestAnimationFrame: (callback) => { frames.set(++nextId, callback); return nextId; },
    cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout: (callback, wait) => { timers.set(++nextId, { callback, due: now + wait }); return nextId; },
    clearTimeout: (id) => timers.delete(id),
  });
  for (const file of ["config.js", "engine.js", "i18n.js", "audio.js", "game.js"]) {
    if (file === "game.js" && returnUrl) {
      sandbox.BALONO_CONFIG = { ...sandbox.BALONO_CONFIG, bazbarbazoReturnUrl: returnUrl };
    }
    vm.runInContext(readFileSync(join(dist, file), "utf8"), sandbox, { filename: file });
  }

  return {
    $, window, document, data,
    click(id) { $(id).emit("click"); },
    change(id, properties) { Object.assign($(id), properties); $(id).emit("change"); },
    advance(ms) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.due > now) continue;
        timers.delete(id);
        timer.callback();
      }
      for (const [id, callback] of [...frames]) {
        frames.delete(id);
        callback(now);
      }
    },
    balloons() { return [...$("targets").children]; },
    number(button) { return Number(button.children[0].children[0].textContent); },
    touch(button) { button.emit("pointerdown", { button: 0, isPrimary: true, pointerType: "touch" }); },
  };
}

test("Memory preserves its preview countdown across pause and clears hidden numbers", () => {
  const app = boot();
  app.click("memory");
  app.click("memory-desc");
  const sorted = app.balloons().sort((a, b) => app.number(b) - app.number(a));
  const transforms = sorted.map((button) => button.style.transform);
  assert.equal(sorted.length, 2);
  assert.ok(sorted.every((button) => button.disabled && app.number(button) > 0));
  app.touch(sorted[0]);
  assert.equal(app.$("points").textContent, 0);
  app.advance(1100);
  app.click("pause");
  app.advance(6000);
  assert.equal(app.$("time").textContent, "9,0″");
  assert.equal(app.$("panel-title").textContent, "Παύση");
  app.click("panel-primary");
  app.advance(1899);
  assert.ok(sorted.every((button) => button.disabled && app.number(button) > 0));
  app.advance(1);
  assert.ok(sorted.every((button) => !button.disabled && !app.number(button)));
  assert.ok(sorted.every((button) => !/\d/.test(button.attribute("aria-label"))));
  assert.deepEqual(sorted.map((button) => button.style.transform), transforms);
  app.touch(sorted[0]);
  assert.equal(app.number(sorted[1]), 0);
  app.touch(sorted[1]);
  app.advance(411);
  assert.equal(app.$("score").textContent, 3);
  assert.equal(app.data.get("balonoseira.v1.record.memory.desc"), "3");
});

test("Touch handlers, elapsed clock and movement survive a visibility pause in a full game", () => {
  const app = boot();
  app.click("classic");
  for (let level = 1; level <= 20; level++) {
    const sorted = app.balloons().sort((a, b) => app.number(a) - app.number(b));
    assert.equal(sorted.length, level + 1);
    if (level === 20) {
      app.advance(1000);
      app.document.hidden = true;
      app.document.emit("visibilitychange");
      const coords = sorted.map((button) => button.style.transform);
      const clock = app.$("time").textContent;
      app.advance(30000);
      assert.equal(app.$("time").textContent, clock);
      assert.deepEqual(sorted.map((button) => button.style.transform), coords);
      app.document.hidden = false;
      app.document.emit("visibilitychange");
      assert.equal(app.$("panel-title").textContent, "Παύση");
      app.click("panel-primary");
      app.advance(300);
      assert.notDeepEqual(sorted.map((button) => button.style.transform), coords);
      assert.notEqual(app.$("time").textContent, clock);
    }
    for (const button of sorted) app.touch(button);
    app.advance(411);
    if (level < 20) app.click("panel-primary");
  }
  assert.equal(app.$("panel-title").textContent, "Τα κατάφερες!");
  assert.equal(app.$("score").textContent, 440);
  assert.equal(app.$("lives").textContent, "♥ 3");
  assert.equal(app.data.get("balonoseira.v1.record.classic.asc"), "440");
  app.advance(5000);
  assert.equal(app.$("level").textContent, "20/20");
  assert.equal(app.$("panel-primary").textContent, "Νέα παρτίδα");
});

function popInOrder(app) {
  const sorted = app.balloons().sort((a, b) => app.number(a) - app.number(b));
  for (const button of sorted) app.touch(button);
}

test("Automatic and manual continuation change the round exactly once", () => {
  const app = boot();
  app.click("classic");
  popInOrder(app);
  app.advance(410);
  assert.equal(app.$("panel-countdown").textContent, "Αυτόματη έναρξη σε 2″");
  app.advance(1999);
  assert.equal(app.$("level").textContent, "1/20");
  app.advance(1);
  assert.equal(app.$("level").textContent, "2/20");
  app.click("panel-primary"); // A queued click from the completed round.
  assert.equal(app.$("level").textContent, "2/20");
  popInOrder(app);
  app.advance(410);
  app.advance(1000);
  app.click("panel-primary");
  assert.equal(app.$("level").textContent, "3/20");
  app.advance(2000);
  assert.equal(app.$("level").textContent, "3/20");
  popInOrder(app);
  app.advance(410);
  app.click("panel-menu");
  app.advance(5000);
  assert.equal(app.$("game").hidden, true);
  assert.equal(app.$("level").textContent, "3/20");
});

test("Leaving during or before the auto countdown requires explicit resume", () => {
  const app = boot();
  app.click("classic");
  popInOrder(app);
  app.advance(410);
  app.advance(750);
  app.document.hidden = true;
  app.document.emit("visibilitychange");
  app.advance(6000);
  assert.equal(app.$("panel-title").textContent, "Παύση");
  app.document.hidden = false;
  app.document.emit("visibilitychange");
  app.advance(5000);
  assert.equal(app.$("level").textContent, "1/20");
  app.click("panel-primary");
  app.advance(1249);
  assert.equal(app.$("level").textContent, "1/20");
  app.advance(1);
  assert.equal(app.$("level").textContent, "2/20");

  popInOrder(app);
  app.window.emit("blur"); // Before the success panel is displayed.
  app.advance(410);
  assert.equal(app.$("panel-title").textContent, "Παύση");
  app.click("panel-primary");
  assert.equal(app.$("panel-countdown").textContent, "Αυτόματη έναρξη σε 2″");
  app.advance(1999);
  assert.equal(app.$("level").textContent, "2/20");
  app.advance(1);
  assert.equal(app.$("level").textContent, "3/20");
});

test("Insufficient bonuses, retries, timeouts, game over, and configurable link", () => {
  const app = boot("https://bazbarbazo.example/games");
  assert.equal(app.$("baz-return").href, "https://bazbarbazo.example/games");
  assert.equal(app.$("baz-return").hidden, false);
  app.click("classic");
  const wrong = app.balloons().sort((a, b) => app.number(b) - app.number(a));
  for (const button of wrong) app.touch(button);
  app.advance(411);
  assert.equal(app.$("lives").textContent, "♥ 2");
  assert.equal(app.$("points").textContent, 2);
  assert.equal(app.$("score").textContent, 0);
  assert.match(app.$("panel-text").textContent, /μπόνους/);
  app.advance(2500);
  assert.equal(app.$("level").textContent, "1/20");
  assert.equal(app.$("panel-primary").textContent, "Δοκίμασε ξανά");
  app.click("panel-primary");
  for (let lives = 1; lives >= 0; lives--) {
    app.advance(9001);
    app.advance(1);
    assert.equal(app.$("lives").textContent, "♥ " + lives);
    assert.match(app.$("panel-text").textContent, /Έληξε ο χρόνος/);
    if (lives) app.click("panel-primary");
  }
  assert.equal(app.$("panel-title").textContent, "Τέλος παρτίδας");
});

test("Settings persist independently and localize the game and marble labels", () => {
  const app = boot();
  app.click("settings-toggle");
  assert.equal(app.$("settings").hidden, false);
  assert.equal(app.$("sound").checked, true);
  assert.equal(app.$("music").checked, false);
  app.change("language", { value: "en" });
  app.change("target-style", { value: "marble" });
  app.change("sound", { checked: false });
  app.change("music", { checked: true });
  const reopened = boot("", app.data);
  assert.equal(reopened.document.documentElement.lang, "en");
  assert.equal(reopened.$("hero-targets").textContent, "Collect the marbles!");
  assert.equal(reopened.$("sound").checked, false);
  assert.equal(reopened.$("music").checked, true);
  reopened.click("classic");
  assert.equal(reopened.$("game-title").textContent, "Classic order");
  assert.equal(reopened.$("direction").textContent, "Smallest → Largest");
  assert.equal(reopened.$("time").textContent, "9.0″");
  assert.ok(reopened.balloons().every((button) => /^Marble \d+$/.test(button.attribute("aria-label"))));
  popInOrder(reopened);
  reopened.advance(410);
  assert.equal(reopened.$("panel-primary").textContent, "Next level");
  assert.equal(reopened.$("panel-countdown").textContent, "Starts automatically in 2s");
});

test("Music loops and stops independently of the sound effects", () => {
  let loops = 0, stops = 0, effects = 0, track;
  const node = { connect() {}, disconnect() {} };
  const parameter = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
  class AudioContext {
    get state() { return "running"; }
    createBuffer(channels, length, rate) {
      assert.equal(channels, 1);
      assert.equal(length / rate, 16);
      track = new Float32Array(length);
      return { getChannelData: () => track };
    }
    createGain() { return { ...node, gain: parameter }; }
    createBufferSource() {
      return { ...node, start() { assert.equal(this.loop, true); loops++; }, stop() { stops++; } };
    }
    createOscillator() {
      return { ...node, frequency: parameter, start() { effects++; }, stop() {} };
    }
  }
  const sandbox = vm.createContext({ AudioContext });
  vm.runInContext(readFileSync(join(__dirname, "../dist/audio.js"), "utf8"), sandbox);
  const player = sandbox.BalonoAudio.createPlayer();
  player.sync(false, true);
  player.sync(false, true);
  assert.equal(loops, 1);
  assert.equal(effects, 0);
  assert.ok(track.some((sample) => sample > .1));
  assert.ok(track.every((sample) => Math.abs(sample) < 1));
  player.sync(true, false);
  player.effect(true, true);
  assert.equal(stops, 1);
  assert.equal(effects, 1);
  assert.equal(loops, 1);
});
