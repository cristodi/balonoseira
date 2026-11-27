(() => {
  "use strict";

  const config = globalThis.BALONO_CONFIG;
  const { levelRules, newBalloons, Round, Run, RoundClock, boardLayout, balloonPosition } = globalThis.BalonoEngine;
  const $ = (id) => document.getElementById(id);
  const ui = Object.fromEntries([
    "menu", "title", "game", "game-title", "direction", "level", "lives", "time", "score",
    "points", "bonuses", "targets", "effects", "memory-label", "memory-text", "memory-count",
    "cover", "panel-title", "panel-text", "panel-stats", "panel-countdown", "panel-primary", "panel-menu",
    "game-hint", "pause", "settings-toggle", "settings", "language", "target-style", "hero-targets",
    "sound", "music", "memory", "memory-options",
    "record-classic", "record-reverse", "record-memory-asc", "record-memory-desc", "baz-return",
  ].map((id) => [id, $(id)]));
  const { messages, translate } = globalThis.BalonoI18n;
  const audio = globalThis.BalonoAudio.createPlayer();
  const t = (key, values) => translate(language, key, values);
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
  let language = stored("language");
  if (!Object.hasOwn(messages, language)) language = "el";
  let skin = stored("target-style") === "marble" ? "marble" : "balloon";
  let effectsEnabled = stored("sound") !== "off";
  let musicEnabled = stored("music") === "on";
  let timeFormatter;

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
      label.textContent = score ? t("record", { score }) : "";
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

  function applyLanguage() {
    document.documentElement.lang = language;
    document.title = t("title");
    $("description").setAttribute("content", t("description"));
    for (const element of document.querySelectorAll("[data-i18n]")) {
      element.textContent = t(element.dataset.i18n);
    }
    for (const element of document.querySelectorAll("[data-i18n-aria]")) {
      element.setAttribute("aria-label", t(element.dataset.i18nAria));
    }
    timeFormatter = new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    applySkin();
    updateRecords();
  }

  function applySkin() {
    const marble = skin === "marble";
    document.documentElement.classList.toggle("marble-skin", marble);
    ui["hero-targets"].textContent = t(marble ? "heroMarbles" : "heroBalloons");
    ui.targets.setAttribute("aria-label", t(marble ? "marbles" : "balloons"));
  }

  function showSettings(visible) {
    ui.settings.hidden = !visible;
    ui["settings-toggle"].setAttribute("aria-expanded", String(visible));
    if (visible) ui.language.focus();
  }

  function syncAudio() {
    audio.sync(effectsEnabled, musicEnabled && !document.hidden && phase !== "paused");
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
    ui["settings-toggle"].hidden = false;
    syncAudio();
    ui.targets.replaceChildren();
    ui.effects.replaceChildren();
    setMemoryOptions(false);
    updateRecords();
    ui.title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function startRun(selectedMode, selectedDirection) {
    showSettings(false);
    ui["settings-toggle"].hidden = true;
    mode = selectedMode;
    direction = selectedDirection;
    run = new Run(config);
    ui.menu.hidden = true;
    ui.game.hidden = false;
    ui.game.classList.toggle("memory-game", mode === "memory");
    ui["game-title"].textContent = t(mode);
    ui.direction.textContent = t(direction);
    ui["game-title"].focus({ preventScroll: true });
    window.scrollTo(0, 0);
    startRound();
  }

  function makeTarget(balloon, index) {
    const button = document.createElement("button");
    button.type = "button";
    const palette = t("colors").length;
    const pattern = Math.floor(balloon.style / palette);
    button.className = "balloon palette-" + balloon.style % palette + " pattern-" + pattern;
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
      const colors = t("colors");
      button.setAttribute("aria-label", show ? t(skin) + " " + value :
        [t(skin), colors[style % colors.length], t("patterns")[pattern]].join(", "));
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
    ui["memory-text"].textContent = t("remember");
    ui["game-hint"].textContent = t(phase === "preview" ? "previewHint" : "roundHint");
    syncAudio();
    updateStats();
    clock.start(performance.now(), phase === "preview" ? config.memorySeconds * 1000 : rules.duration);
    resizeBoard();
    tick(performance.now());
    if (document.hidden) pause();
  }

  function updateStats() {
    ui.level.textContent = run.level + "/" + config.levels;
    ui.lives.textContent = "♥ " + run.lives;
    ui.lives.setAttribute("aria-label", t("livesLabel", { count: run.lives }));
    ui.score.textContent = run.score;
    ui.points.textContent = round.points;
    ui.bonuses.textContent = round.bonuses + "/" + rules.needed;
    ui.bonuses.setAttribute("aria-label", t("bonusLabel", { count: round.bonuses, needed: rules.needed }));
  }

  function showTime(remaining) {
    const label = timeFormatter.format(Math.ceil(remaining / 100) / 10) + "″";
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
        const label = t("autoAdvance", { seconds: Math.ceil(remaining / 1000) });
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
      ui["game-hint"].textContent = t("memoryHint");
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
      extra.textContent = t("bonusEffect");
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
    if (effectsEnabled) audio.effect(result.bonus, skin === "marble");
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
    showPanel(t("levelPassed", { level: run.level }),
      t(round.perfect ? "perfect" : "bonusReached"),
      t("nextLevel"), nextLevel, [
        [t("roundScore"), round.points], [t("totalScore"), run.score],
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
    const failure = timedOut ? t("timeout") : t("insufficient", { needed: rules.needed, count: round.bonuses });
    resultTimeout = setTimeout(() => {
      phase = "result";
      if (outcome.won || outcome.gameOver) {
        showPanel(t(outcome.won ? "win" : "gameOver"),
          outcome.won ? t("allLevels", { levels: config.levels }) : failure + " " + t("noLives"),
          t("newGame"), () => startRun(mode, direction), [
            [t("totalScore"), run.score], [t("personalBest"), best],
            [t("livesLeft"), run.lives], [t("stars"), "★ " + run.stars + "/" + config.levels],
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
        showPanel(t("lostLife"), failure, t("retry"), startRound, [
          [t("roundScore"), round.points], [t("livesLeft"), run.lives],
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
    audio.stopMusic();
    ui.effects.replaceChildren();
    ui.targets.style.visibility = "hidden";
    ui["memory-label"].hidden = true;
    if (pausedPhase !== "advance") {
      showTime(pausedPhase === "preview" ? rules.duration : clock.remaining(now));
    }
    showPanel(t("pause"), t("pausedHelp"), t("resume"), resume);
  }

  function resume() {
    if (phase !== "paused" || document.hidden) return;
    phase = pausedPhase;
    const now = performance.now();
    clock.resume(now);
    syncAudio();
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

  ui["settings-toggle"].addEventListener("click", () => showSettings(ui.settings.hidden));
  ui.language.addEventListener("change", () => {
    language = ui.language.value;
    stored("language", language);
    applyLanguage();
  });
  ui["target-style"].addEventListener("change", () => {
    skin = ui["target-style"].value;
    stored("target-style", skin);
    applySkin();
  });
  ui.sound.addEventListener("change", () => {
    effectsEnabled = ui.sound.checked;
    stored("sound", effectsEnabled ? "on" : "off");
    syncAudio();
  });
  ui.music.addEventListener("change", () => {
    musicEnabled = ui.music.checked;
    stored("music", musicEnabled ? "on" : "off");
    syncAudio();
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
    if (event.key === "Escape" && !event.repeat) {
      if (!ui.settings.hidden) {
        showSettings(false);
        ui["settings-toggle"].focus();
      } else {
        pause();
      }
    }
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
  function suspend() {
    audio.stopMusic();
    pause();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) suspend(); });
  window.addEventListener("blur", suspend);
  window.addEventListener("pagehide", suspend);
  window.addEventListener("focus", () => { if (phase === "menu" && musicEnabled) syncAudio(); });
  window.addEventListener("resize", resizeBoard);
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
  ui.language.value = language;
  ui["target-style"].value = skin;
  ui.sound.checked = effectsEnabled;
  ui.music.checked = musicEnabled;
  applyLanguage();
})();
