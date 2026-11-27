const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");

// An isolated iframe gives the app a real 320×568 CSS viewport. The test
// dispatches touch pointer events to elements found by the browser hit test.
const browser = [
  process.env.CHROME_PATH,
  join(process.env["ProgramFiles(x86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  join(process.env.ProgramFiles || "", "Google", "Chrome", "Application", "chrome.exe"),
  "/usr/bin/chromium", "/usr/bin/google-chrome",
].find((file) => file && existsSync(file));
if (!browser) throw Error("Set CHROME_PATH to a Chromium browser executable.");

function checkGame() {
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const check = (test, message) => { if (!test) throw Error(message); };
  const report = (key) => parent.document.getElementById("result").textContent += " " + key;
  const balloons = () => [...document.querySelectorAll("#targets .balloon")];
  const fitsWidth = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  const number = (button) => Number(button.querySelector(".balloon-number").textContent);
  const touch = (button) => button.dispatchEvent(new PointerEvent("pointerdown", {
    pointerType: "touch", button: 0, isPrimary: true, bubbles: true, cancelable: true,
  }));
  async function until(condition, message, limit = 1800) {
    const end = performance.now() + limit;
    while (!condition()) {
      if (performance.now() > end) throw Error(message);
      await sleep(20);
    }
  }
  function touchTargets(items) {
    const field = $("targets").getBoundingClientRect();
    const rects = items.map((item) => item.getBoundingClientRect());
    return rects.map((r, i) => {
      check(r.width >= 43.99 && r.height >= 43.99,
        "Target is smaller than 44px: " + r.width + "×" + r.height +
        " in " + field.width + "×" + field.height);
      check(r.left >= field.left && r.right <= field.right &&
        r.top >= field.top && r.bottom <= field.bottom,
      "Target escapes the field at " + innerWidth + "×" + innerHeight);
      check(rects.slice(i + 1).every((b) => r.right <= b.left || b.right <= r.left ||
        r.bottom <= b.top || b.bottom <= r.top), "Targets overlap");
      const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      check(target === items[i], "Target cannot be selected");
      return target;
    });
  }
  async function run() {
    check(innerWidth === 320 && innerHeight === 568, "Unexpected small screen viewport");
    check(fitsWidth(), "Menu overflows horizontally");
    const hero = document.querySelector(".hero");
    const shell = document.querySelector(".shell");
    const logo = document.querySelector(".brand-logo");
    check(logo.naturalWidth > 0 && !logo.closest("[hidden]"), "Baz-Bara-Bazo logo did not load");
    check(getComputedStyle(shell).backgroundImage.includes("data:image/jpeg"), "Missing village menu illustration");
    const villageBoard = getComputedStyle($("board")).backgroundImage;
    check(villageBoard.includes("data:image/jpeg"), "Missing village playfield illustration");
    check(getComputedStyle($("pause")).display === "none", "Pause should be hidden in the menu");
    $("settings-toggle").click();
    $("sound").click();
    check(!$("sound").checked && !$("music").checked, "Sound settings interfere");
    $("settings-toggle").click();
    $("memory").click();
    $("memory-desc").click();
    check($("direction").textContent === "Μεγαλύτερο → Μικρότερο", "Missing descending direction");
    const memory = balloons().sort((a, b) => number(b) - number(a));
    const pattern = memory.map((button) => button.className).join();
    const positions = memory.map((button) => button.style.transform).join();
    check(memory.every((button) => number(button) && button.disabled), "Preview not visible/disabled");
    touch(memory[0]);
    check($("points").textContent === "0", "Preview accepted a touch");
    $("pause").click();
    await sleep(500);
    check($("time").textContent === "9,0″", "Round clock moved in paused preview");
    check(memory.every((button) => number(button) && button.disabled), "Preview ended during pause");
    $("panel-primary").click();
    await until(() => memory.every((button) => !number(button) && !button.disabled), "Preview did not finish", 3800);
    check(memory.map((button) => button.style.transform).join() === positions, "Static targets jumped");
    check(memory.map((button) => button.className).join() === pattern, "Patterns changed");
    touch(memory[0]);
    check($("effects").textContent.includes("+1"), "Missing pop feedback");
    check(number(memory[1]) === 0, "Remaining number was revealed");
    touch(memory[1]);
    check($("effects").textContent.includes("+1 μπόνους"), "Missing bonus feedback");
    await until(() => !$("cover").hidden, "Memory round didn't finish");
    check($("score").textContent === "3", "Descending memory score is wrong");
    report("memory");

    $("panel-menu").click();
    $("classic").click();
    const wrong = balloons().sort((a, b) => number(b) - number(a));
    wrong.forEach(touch);
    await until(() => !$("cover").hidden, "Failed attempt didn't finish");
    check($("score").textContent === "0" && $("lives").textContent === "♥ 2", "Failed score or life is wrong");
    check($("points").textContent === "2", "Round score is wrong");
    $("panel-primary").click();
    await until(() => !$("cover").hidden, "Natural timeout not detected", 9700);
    check($("lives").textContent === "♥ 1", "Natural timeout did not cost a life");
    report("retry-and-timeout");

    $("panel-menu").click();
    $("classic").click();
    for (let level = 1; level <= 20; level++) {
      check($("level").textContent === level + "/20", "Wrong level");
      const sorted = balloons().sort((a, b) => number(a) - number(b));
      check(sorted.length === level + 1, "Wrong balloon count");
      if (level === 20) {
        const initial = sorted.map((button) => button.style.transform).join();
        // Sample the same 21 independently moving touch targets across frames.
        for (let sample = 0; sample < 13; sample++) {
          await sleep(85);
          touchTargets(sorted);
        }
        check(fitsWidth(), "Round overflows horizontally");
        check(sorted.map((button) => button.style.transform).join() !== initial, "Balloons did not move");
        window.dispatchEvent(new Event("blur"));
        const frozenTime = $("time").textContent;
        const frozen = sorted.map((button) => button.style.transform).join();
        await sleep(550);
        check($("panel-title").textContent === "Παύση" && $("time").textContent === frozenTime,
          "Blur didn't pause the timer");
        check(sorted.map((button) => button.style.transform).join() === frozen, "Paused motion continued");
        $("panel-primary").click();
        touchTargets(sorted).forEach(touch);
        check(!balloons().length, "Touch pointer events didn't reach every moving balloon");
        report("21-touch-targets");
      } else {
        sorted.forEach(touch);
      }
      await until(() => !$("cover").hidden, "Level did not finish");
      if (level === 1) {
        check($("panel-countdown").textContent === "Αυτόματη έναρξη σε 2″", "Missing advance countdown");
        await until(() => $("level").textContent === "2/20", "Did not automatically advance", 2200);
        report("auto-advance");
      } else if (level < 20) {
        $("panel-primary").click();
      }
    }
    check($("panel-title").textContent === "Τα κατάφερες!", "Didn't win");
    check($("score").textContent === "440", "Perfect run did not score 440");
    check($("panel-stats").textContent.includes("★ 20/20"), "Perfect run did not award 20 stars");
    report("finish");

    $("panel-menu").click();
    frameElement.height = 480;
    await until(() => innerHeight === 480, "Compact viewport did not resize");
    $("settings-toggle").click();
    $("language").value = "en";
    $("language").dispatchEvent(new Event("change"));
    $("target-style").value = "marble";
    $("target-style").dispatchEvent(new Event("change"));
    check(fitsWidth(), "Settings overflow on a phone");
    check(document.documentElement.lang === "en" && document.querySelector("#select-mode").textContent === "Pick a game", "Menu not translated");
    check($("hero-targets").textContent === "Collect the marbles!", "Marbles not selected");
    check(getComputedStyle(hero).backgroundImage.includes("data:image/jpeg"),
      "Missing neon marble menu illustration");
    const marbleBoard = getComputedStyle($("board"));
    check(marbleBoard.backgroundImage !== villageBoard && marbleBoard.backgroundImage.includes("rgb(16, 5, 34)"),
      "Marble playfield should be dark purple");
    $("settings-toggle").click();
    $("memory").click();
    $("memory-asc").click();
    check(logo.naturalWidth > 0 && !logo.closest("[hidden]"), "Logo is missing during the game");
    check(getComputedStyle($("pause")).display !== "none", "Pause should appear during the game");
    for (let level = 1; level <= 20; level++) {
      const targets = balloons().sort((a, b) => number(a) - number(b));
      check(targets.length === level + 1, "Wrong Memory balloon count");
      await until(() => !targets[0].disabled, "Memory countdown did not end", 3800);
      if (level === 20) {
        $("board").scrollIntoView({ block: "end" });
        await sleep(240);
        check(fitsWidth(), "Compact Memory board overflows horizontally");
        check(new Set(targets.map((button) => button.className)).size === 21, "Memory styles repeat");
        check(targets.every((button) => number(button) === 0), "Memory numbers still visible");
        const shape = targets[0].querySelector(".balloon-shape");
        const rect = shape.getBoundingClientRect();
        check(Math.abs(rect.width - rect.height) < 1 && getComputedStyle(shape).borderRadius === "50%", "Marble is not round");
        for (const [width, height] of [[768, 1024], [1024, 768], [320, 480]]) {
          frameElement.width = width;
          frameElement.height = height;
          await until(() => innerWidth === width && innerHeight === height, "Viewport did not resize");
          // Headless virtual time may suppress real rendering callbacks.
          window.dispatchEvent(new Event("resize"));
          $("board").scrollIntoView({ block: "end" });
          await sleep(120);
          check(fitsWidth(), "Marble board overflows horizontally");
          touchTargets(targets);
        }
        touchTargets(targets).forEach(touch);
        check(!balloons().length, "Memory touch targets cannot all be popped");
      } else {
        targets.forEach(touch);
      }
      await until(() => !$("cover").hidden, "Memory level did not finish");
      if (level < 20) $("panel-primary").click();
    }
    check($("score").textContent === "440", "Perfect Memory run did not score 440");
    check($("panel-title").textContent === "You did it!", "Result not translated");
    report("compact-memory");
    $("panel-menu").click();
    for (const [width, height, pointerType] of [[768, 1024, "touch"], [1024, 768, "touch"], [1280, 900, "mouse"]]) {
      frameElement.width = width;
      frameElement.height = height;
      await until(() => innerWidth === width && innerHeight === height, "Viewport did not resize");
      check(fitsWidth(), "Menu overflows at " + width);
      $("classic").click();
      const item = balloons()[0];
      const r = item.getBoundingClientRect();
      const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      check(target === item, "Missing touch/mouse target at " + width);
      target.dispatchEvent(new PointerEvent("pointerdown", {pointerType, button: 0, isPrimary: true}));
      check($("points").textContent === "1", "Input failed at " + width);
      $("brand").click();
    }
    report("tablet-desktop PASS");
  }
  window.addEventListener("load", () => {
    run().catch((error) => report("FAIL " + error.message));
  });
}

const root = join(__dirname, "../dist");
const dir = mkdtempSync(join(tmpdir(), "balonoseira-render-"));
try {
  const imageUrl = (file) => {
    const format = file.endsWith(".jpg") ? "jpeg" : "png";
    return "data:image/" + format + ";base64," + readFileSync(join(root, file)).toString("base64");
  };
  const app = readFileSync(join(root, "index.html"), "utf8")
    .replace(/src="\.\/(art\/[^"]+)"/g, (_, file) => 'src="' + imageUrl(file) + '"')
    .replace(/<link rel="stylesheet" href="\.\/([^"]+)">/g, (_, file) =>
      "<style>" + readFileSync(join(root, file), "utf8")
        .replace(/url\("\.\/(art\/[^"]+)"\)/g, (_, art) => 'url("' + imageUrl(art) + '")') + "</style>")
    .replace(/<script defer src="\.\/([^"]+)"><\/script>/g, (_, file) =>
      "<script>" + readFileSync(join(root, file), "utf8") + "</script>");
  // Keep the game scripts at the end so the exact production markup is present.
  const scripts = [...app.matchAll(/<script>[\s\S]*?<\/script>/g)].map(([script]) => script).join("");
  // The headless virtual clock advances timers even when no display frames are produced.
  const frameClock = "<script>requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);" +
    "cancelAnimationFrame = clearTimeout;</script>";
  const testPage = app.replace(/<script>[\s\S]*?<\/script>/g, "")
    .replace("</body>", frameClock + scripts + "<script>(" + checkGame.toString() + ")()</script></body>");
  const escapeAttr = (str) => str.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const path = join(dir, "check.html");
  writeFileSync(path, '<!DOCTYPE html><meta charset="utf-8"><pre id="result">QA</pre><iframe title="Test" width="320" height="568" style="border:0" srcdoc="' +
    escapeAttr(testPage) + '"></iframe>', "utf8");
  const result = spawnSync(browser, [
    "--headless=new", "--dump-dom", "--virtual-time-budget=110000", "--disable-gpu",
    "--no-first-run", "--mute-audio", "--user-data-dir=" + join(dir, "profile"), pathToFileURL(path).href,
  ], { encoding: "utf8", windowsHide: true, timeout: 35000, maxBuffer: 4 * 1024 * 1024 });
  if (result.error) throw result.error;
  const outcome = result.stdout?.match(/<pre id="result">([^<]+)/)?.[1];
  assert.equal(result.status, 0, result.stderr?.slice(-2000));
  assert.match(outcome || "", /QA memory retry-and-timeout auto-advance 21-touch-targets finish compact-memory tablet-desktop PASS$/, outcome || "No QA result");
  console.log(outcome);
} finally {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch {}
}
