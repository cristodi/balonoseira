(() => {
  "use strict";

  const config = globalThis.BALONO_CONFIG;
  const { levelRules, newBalloons, Round, Run, RoundClock, boardLayout, balloonPosition } = globalThis.BalonoEngine;
  const $ = (id) => document.getElementById(id);
  const ui = Object.fromEntries([
    "menu", "title", "game", "game-title", "direction", "level", "lives", "time", "score",
    "points", "bonuses", "targets", "effects", "memory-label", "memory-text", "memory-count",
    "cover", "panel-title", "panel-text", "panel-stats", "panel-countdown", "panel-primary", "panel-menu",
    "game-hint", "pause", "sound", "sound-icon", "sound-label", "memory", "memory-options",
    "record-classic", "record-reverse", "record-memory-asc", "record-memory-desc", "baz-return",
  ].map((id) => [id, $(id)]));
  const modes = { classic: "Κλασική σειρά", reverse: "Ανάποδη σειρά", memory: "Μνήμη" };
  const directions = { asc: "Μικρότερο → Μεγαλύτερο", desc: "Μεγαλύτερο → Μικρότερο" };
  const colorNames = ["ροζ", "λιλά", "πράσινο", "πορτοκαλί", "γαλάζιο", "κίτρινο"];
  const patternNames = ["κουκκίδες", "διαγώνιες ρίγες", "καρό", "οριζόντιες ρίγες"];
  const records = new Map();
  const clock = new RoundClock();

  let run, rules, round, mode, direction, layout, returnFocus;
  let balloons = [];
  let lastNumbers = [];
  let phase = "menu";
  let pausedPhase;
  let pauseAfterSettlement = false;
  let frame = 0;
  let resultTimeout = 0;
  let muted = stored("sound") === "off";
  let audio;

  function stored(key, value) {
    try {
      return value === undefined
        ? localStorage.getItem("balonoseira.v1." + key)
        : localStorage.setItem("balonoseira.v1." + key, String(value));
    } catch {
      // Some private browsing and local-file settings disable storage.
    }
  }

  function recordFor(key) {
    return Math.max(records.get(key) || 0, Number(stored("record." + key)) || 0);
  }

  function updateRecords() {
    for (const key of ["classic.asc", "reverse.desc", "memory.asc", "memory.desc"]) {
      const [kind, order] = key.split(".");
      const score = recordFor(key);
      const label = ui["record-" + (kind === "memory" ? kind + "-" + order : kind)];
      label.textContent = score ? "Ρεκόρ " + score : "";
    }
  }

  function saveRecord() {
    const key = mode + "." + direction;
    const best = recordFor(key);
    if (run.score <= best) return best;
    records.set(key, run.score);
    stored("record." + key, run.score);
    return run.score;
  }

  function updateSoundButton() {
    ui.sound.setAttribute("aria-pressed", String(!muted));
    ui["sound-icon"].textContent = muted ? "♩" : "♪";
    ui["sound-label"].textContent = muted ? "Ήχος κλειστός" : "Ήχος ενεργός";
  }

  function unlockSound() {
    if (muted) return;
    try {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (Audio && !audio) audio = new Audio();
      if (audio?.state === "suspended") audio.resume().catch(() => {});
    } catch {
      // Audio is optional on devices that disallow Web Audio.
    }
  }

  function popSound(bonus) {
    if (muted || audio?.state !== "running") return;
    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(bonus ? 670 : 382, now);
    oscillator.frequency.exponentialRampToValueAtTime(bonus ? 940 : 142, now + 0.105);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.14);
  }

  function setMemoryOptions(visible) {
    ui["memory-options"].hidden = !visible;
    ui.memory.setAttribute("aria-expanded", String(visible));
  }

  function showMenu() {
    cancelAnimationFrame(frame);
    clearTimeout(resultTimeout);
    phase = "menu";
    ui.game.hidden = true;
    ui.menu.hidden = false;
    ui.targets.replaceChildren();
    ui.effects.replaceChildren();
    setMemoryOptions(false);
    updateRecords();
    ui.title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function startRun(selectedMode, selectedDirection) {
    unlockSound();
    mode = selectedMode;
    direction = selectedDirection;
    run = new Run(config);
    ui.menu.hidden = true;
    ui.game.hidden = false;
    ui.game.classList.toggle("memory-game", mode === "memory");
    ui["game-title"].textContent = modes[mode];
    ui.direction.textContent = directions[direction];
    ui["game-title"].focus({ preventScroll: true });
    window.scrollTo(0, 0);
    startRound();
  }

  function makeTarget(balloon, index) {
    const button = document.createElement("button");
    button.type = "button";
    const pattern = Math.floor(balloon.style / colorNames.length);
    button.className = "balloon palette-" + balloon.style % 6 + " pattern-" + pattern;
    const shape = document.createElement("span");
    shape.className = "balloon-shape";
    const number = document.createElement("span");
    number.className = "balloon-number";
    shape.append(number);
    button.append(shape);
    button.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && event.isPrimary) {
        event.preventDefault();
        pop(index);
      }
    });
    button.addEventListener("click", (event) => {
      if (event.detail === 0 && !event.pointerType) pop(index);
    });
    return { ...balloon, button, number, pattern };
  }

  function revealNumbers(show) {
    for (const { number, pattern, style, button, value } of balloons) {
      number.textContent = show ? String(value) : "";
      number.hidden = !show;
      button.setAttribute("aria-label", show ? "Μπαλόνι " + value :
        "Μπαλόνι, " + colorNames[style % 6] + ", " + patternNames[pattern]);
    }
  }

  function setTargetsInteractive(enabled) {
    for (const balloon of balloons) balloon.button.disabled = !enabled;
  }

  function startRound() {
    cancelAnimationFrame(frame);
    clearTimeout(resultTimeout);
    pauseAfterSettlement = false;
    rules = levelRules(config, run.level);
    ui.game.classList.toggle("dense-round", rules.count > 16);
    const draw = newBalloons(rules, Math.max(config.maxNumber, rules.count + 1), Math.random, lastNumbers);
    lastNumbers = draw.map(({ number }) => number);
    round = new Round(lastNumbers, direction);
    balloons = draw.map((balloon, index) => ({
      ...makeTarget(balloon, index),
      value: balloon.number,
    }));
    ui.targets.replaceChildren(...balloons.map(({ button }) => button));
    ui.effects.replaceChildren();
    ui.targets.inert = false;
    ui.targets.style.visibility = "";
    ui["panel-stats"].replaceChildren();
    ui.cover.hidden = true;
    ui.pause.disabled = false;
    ui["memory-count"].textContent = "";
    revealNumbers(true);
    phase = mode === "memory" ? "preview" : "playing";
    setTargetsInteractive(phase === "playing");
    ui["memory-label"].hidden = phase !== "preview";
    ui["memory-text"].textContent = "Θυμήσου τους αριθμούς";
    ui["game-hint"].textContent = phase === "preview" ? "Τα μπαλόνια ενεργοποιούνται μόλις κρυφτούν οι αριθμοί." :
      "Σκάσε όλα τα μπαλόνια και πιάσε τον στόχο μπόνους.";
    updateStats();
    clock.start(performance.now(), phase === "preview" ? config.memorySeconds * 1000 : rules.duration);
    resizeBoard();
    tick(performance.now());
    if (document.hidden) pause();
  }

  function updateStats() {
    ui.level.textContent = run.level + "/" + config.levels;
    ui.lives.textContent = "♥ " + run.lives;
    ui.lives.setAttribute("aria-label", run.lives + " ζωές");
    ui.score.textContent = run.score;
    ui.points.textContent = round.points;
    ui.bonuses.textContent = round.bonuses + "/" + rules.needed;
    ui.bonuses.setAttribute("aria-label", round.bonuses + " από " + rules.needed + " απαιτούμενα μπόνους");
  }

  function showTime(remaining) {
    const label = (Math.ceil(remaining / 100) / 10).toFixed(1).replace(".", ",") + "″";
    if (ui.time.textContent !== label) ui.time.textContent = label;
    ui.time.parentElement.classList.toggle("urgent", remaining <= 3000);
  }

  function placeBalloons(elapsed) {
    balloons.forEach((balloon, index) => {
      if (!balloon.button.isConnected) return;
      const { x, y } = balloonPosition(layout, index, balloon, elapsed, rules.motion);
      balloon.x = x;
      balloon.y = y;
      balloon.button.style.transform = "translate(" + (x - layout.size / 2) + "px," + (y - layout.size / 2) + "px)";
    });
  }

  function resizeBoard() {
    const { clientWidth, clientHeight } = ui.targets;
    if (!balloons.length || !clientWidth || !clientHeight) return;
    layout = boardLayout(clientWidth, clientHeight, balloons.length);
    ui.targets.style.setProperty("--target", layout.size + "px");
    const moving = phase === "playing" || (phase === "paused" && pausedPhase === "playing");
    placeBalloons(moving ? (rules.duration - clock.remaining(performance.now())) / 1000 : 0);
  }

  function tick(now) {
    if (phase !== "playing" && phase !== "preview" && phase !== "advance") return;
    let remaining = clock.remaining(now);
    if (phase === "advance") {
      if (document.hidden) {
        pause();
      } else if (remaining <= 0) {
        nextLevel();
      } else {
        const label = "Αυτόματη έναρξη σε " + Math.ceil(remaining / 1000) + "″";
        const countdown = ui["panel-countdown"];
        if (countdown.textContent !== label) countdown.textContent = label;
        frame = requestAnimationFrame(tick);
      }
      return;
    }
    if (phase === "preview") {
      if (remaining > 0) {
        ui["memory-count"].textContent = Math.ceil(remaining / 1000) + "″";
        showTime(rules.duration);
        frame = requestAnimationFrame(tick);
        return;
      }
      revealNumbers(false);
      setTargetsInteractive(true);
      ui["memory-label"].hidden = true;
      ui["game-hint"].textContent = "Παίξε από μνήμης με τη σειρά που διάλεξες.";
      phase = "playing";
      clock.start(now, rules.duration);
      remaining = rules.duration;
    }
    showTime(remaining);
    if (remaining <= 0) {
      finishRound(true);
      return;
    }
    if (rules.motion && layout) placeBalloons((rules.duration - remaining) / 1000);
    frame = requestAnimationFrame(tick);
  }

  function addPopEffect(balloon, bonus) {
    const effect = document.createElement("div");
    const point = document.createElement("span");
    effect.className = "pop-effect";
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    effect.style.left = clamp(balloon.x, 49, ui.effects.clientWidth - 49) + "px";
    effect.style.top = clamp(balloon.y, bonus ? 51 : 31, ui.effects.clientHeight - 18) + "px";
    point.textContent = "+1";
    effect.append(point);
    if (bonus) {
      const extra = document.createElement("span");
      extra.textContent = "+1 μπόνους";
      effect.append(extra);
    }
    ui.effects.append(effect);
    setTimeout(() => effect.remove(), 520);
  }

  function pop(index) {
    if (phase !== "playing") return;
    const remaining = clock.remaining(performance.now());
    if (remaining <= 0) {
      finishRound(true);
      return;
    }
    const balloon = balloons[index];
    const result = round.pop(balloon.value);
    if (!result) return;
    const focused = document.activeElement === balloon.button;
    balloon.button.remove();
    if (focused) {
      const next = balloons.slice(index + 1).find((item) => item.button.isConnected) ??
        balloons.find((item) => item.button.isConnected);
      (next?.button ?? ui.pause).focus({ preventScroll: true });
    }
    addPopEffect(balloon, result.bonus);
    popSound(result.bonus);
    showTime(remaining);
    updateStats();
    if (result.complete) finishRound(false);
  }

  function showPanel(title, message, actionLabel, action, stats = []) {
    ui["panel-title"].textContent = title;
    ui["panel-text"].textContent = message;
    ui["panel-stats"].replaceChildren(...stats.map(([label, value]) => {
      const wrapper = document.createElement("div");
      const name = document.createElement("dt");
      const number = document.createElement("dd");
      name.textContent = label;
      number.textContent = value;
      wrapper.append(name, number);
      return wrapper;
    }));
    ui["panel-stats"].hidden = !stats.length;
    ui["panel-countdown"].hidden = true;
    ui["panel-countdown"].textContent = "";
    ui["panel-primary"].textContent = actionLabel;
    ui["panel-primary"].onclick = action;
    ui.targets.inert = true;
    ui.pause.disabled = true;
    ui.cover.hidden = false;
    ui["panel-primary"].focus({ preventScroll: true });
  }

  function nextLevel() {
    if (phase !== "advance") return;
    run.level++;
    ui["game-title"].focus({ preventScroll: true });
    startRound();
  }

  function showAdvancePanel() {
    showPanel("Πέρασες το επίπεδο " + run.level + "!",
      round.perfect ? "★ Κέρδισες ένα αστέρι για την τέλεια σειρά." : "Έπιασες τον στόχο μπόνους.",
      "Επόμενο επίπεδο", nextLevel, [
        ["Βαθμοί γύρου", round.points], ["Συνολικό σκορ", run.score],
      ]);
    ui["panel-countdown"].hidden = false;
  }

  function finishRound(timedOut) {
    cancelAnimationFrame(frame);
    phase = "settling";
    ui.pause.disabled = true;
    setTargetsInteractive(false);
    if (timedOut) showTime(0);
    const outcome = run.finish(round, timedOut);
    const best = saveRecord();
    updateStats();
    const failure = timedOut ? "Έληξε ο χρόνος πριν σκάσουν όλα τα μπαλόνια." :
      "Χρειαζόσουν " + rules.needed + " μπόνους και κέρδισες " + round.bonuses + ".";
    resultTimeout = setTimeout(() => {
      phase = "result";
      if (outcome.won || outcome.gameOver) {
        showPanel(outcome.won ? "Τα κατάφερες!" : "Τέλος παρτίδας",
          outcome.won ? "Πέρασες και τα " + config.levels + " επίπεδα." : failure + " Τελείωσαν οι ζωές σου.",
          "Νέα παρτίδα", () => startRun(mode, direction), [
            ["Συνολικό σκορ", run.score], ["Προσωπικό ρεκόρ", best],
            ["Ζωές που μένουν", run.lives], ["Αστέρια", "★ " + run.stars + "/" + config.levels],
          ]);
      } else if (outcome.passed) {
        phase = "advance";
        clock.start(performance.now(), config.advanceSeconds * 1000);
        if (pauseAfterSettlement || document.hidden) {
          pause();
        } else {
          showAdvancePanel();
          tick(performance.now());
        }
      } else {
        showPanel("Έχασες μία ζωή", failure, "Δοκίμασε ξανά", startRound, [
          ["Βαθμοί γύρου", round.points], ["Ζωές που μένουν", run.lives],
        ]);
      }
    }, timedOut ? 0 : 410);
  }

  function pause() {
    if (phase === "settling") {
      pauseAfterSettlement = true;
      return;
    }
    if (phase !== "playing" && phase !== "preview" && phase !== "advance") return;
    const now = performance.now();
    if (phase === "playing" && clock.remaining(now) <= 0) {
      finishRound(true);
      return;
    }
    returnFocus = document.activeElement;
    cancelAnimationFrame(frame);
    pausedPhase = phase;
    clock.pause(now);
    phase = "paused";
    ui.effects.replaceChildren();
    ui.targets.style.visibility = "hidden";
    ui["memory-label"].hidden = true;
    if (pausedPhase !== "advance") {
      showTime(pausedPhase === "preview" ? rules.duration : clock.remaining(now));
    }
    showPanel("Παύση", "Η παρτίδα συνεχίζεται από το ίδιο σημείο.", "Συνέχισε", resume);
  }

  function resume() {
    if (phase !== "paused" || document.hidden) return;
    phase = pausedPhase;
    const now = performance.now();
    clock.resume(now);
    if (phase === "advance") {
      showAdvancePanel();
      tick(now);
      return;
    }
    ui.cover.hidden = true;
    ui.targets.inert = false;
    ui.targets.style.visibility = "";
    ui["memory-label"].hidden = phase !== "preview";
    ui.pause.disabled = false;
    const focus = returnFocus?.classList.contains("balloon") ? returnFocus : ui.pause;
    focus.focus({ preventScroll: true });
    tick(now);
  }

  ui.sound.addEventListener("click", () => {
    muted = !muted;
    stored("sound", muted ? "off" : "on");
    updateSoundButton();
    unlockSound();
  });
  $("brand").addEventListener("click", showMenu);
  $("classic").addEventListener("click", () => startRun("classic", "asc"));
  $("reverse").addEventListener("click", () => startRun("reverse", "desc"));
  ui.memory.addEventListener("click", () => {
    const opening = ui["memory-options"].hidden;
    setMemoryOptions(opening);
    if (opening) $("memory-asc").focus();
  });
  $("memory-asc").addEventListener("click", () => startRun("memory", "asc"));
  $("memory-desc").addEventListener("click", () => startRun("memory", "desc"));
  ui.pause.addEventListener("click", pause);
  ui["panel-menu"].addEventListener("click", showMenu);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.repeat) pause();
    if (event.key === "Tab" && !ui.cover.hidden && !ui.game.hidden) {
      const first = ui["panel-primary"];
      const last = ui["panel-menu"];
      if ((event.shiftKey && document.activeElement === first) ||
          (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  window.addEventListener("blur", pause);
  window.addEventListener("pagehide", pause);
  new ResizeObserver(resizeBoard).observe(ui.targets);

  if (config.bazbarbazoReturnUrl) {
    try {
      const url = new URL(config.bazbarbazoReturnUrl, location.href);
      if (["http:", "https:"].includes(url.protocol)) {
        ui["baz-return"].href = url.href;
        ui["baz-return"].hidden = false;
      }
    } catch {}
  }
  updateSoundButton();
  updateRecords();
})();
