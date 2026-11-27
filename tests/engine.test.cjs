const assert = require("node:assert/strict");
const test = require("node:test");
require("../dist/config.js");
const config = globalThis.BALONO_CONFIG;
const { levelRules, newBalloons, Round, Run, RoundClock, boardLayout, balloonPosition } =
  require("../dist/engine.js");

const examples = [
  { numbers: [3, 5], order: [5, 3], direction: "asc", points: 2, bonuses: 0 },
  { numbers: [3, 5], order: [3, 5], direction: "asc", points: 3, bonuses: 1 },
  { numbers: [3, 5], order: [5, 3], direction: "desc", points: 3, bonuses: 1 },
  { numbers: [2, 5, 7, 9], order: [2, 9, 5, 7], direction: "asc", points: 5, bonuses: 1 },
];

for (const example of examples) {
  test(example.direction + " " + example.order.join(" → ") + " scores " + example.points, () => {
    const round = new Round(example.numbers, example.direction);
    for (const number of example.order) round.pop(number);
    assert.equal(round.points, example.points);
    assert.equal(round.bonuses, example.bonuses);
    assert.equal(round.remaining.size, 0);
    assert.equal(round.pop(example.order[0]), null);
  });
}

test("Progression, bonus thresholds, speed tiers and clock settings", () => {
  const rules = Array.from({ length: config.levels }, (_, index) => levelRules(config, index + 1));
  assert.deepEqual(rules.map(({ count }) => count), Array.from({ length: 20 }, (_, i) => i + 2));
  assert.deepEqual(rules.slice(0, 10).map(({ needed }) => needed), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.equal(rules[19].needed, 10);
  assert.equal(rules[0].duration, 9000);
  assert.equal(rules[9].duration, 22500);
  assert.deepEqual(rules.slice(10).map(({ duration }) => duration),
    [23000, 23500, 24000, 24500, 25000, 25500, 26000, 26500, 27000, 27500]);
  assert.deepEqual(rules.slice(0, 3).map(({ motion }) => motion), [0, 0, 0]);
  assert.ok(rules.slice(3, 10).every(({ motion }, index) => motion > rules[index + 2].motion));
  assert.ok(rules.slice(10).every(({ motion }) => motion === rules[9].motion));
});

test("Retry generates unique numbers and a different draw even with repeated random values", () => {
  const rules = levelRules(config, 20);
  const first = newBalloons(rules, 99, () => 0.4);
  const second = newBalloons(rules, 99, () => 0.4, first.map(({ number }) => number));
  assert.equal(new Set(second.map(({ number }) => number)).size, 21);
  assert.ok(second.every(({ number }) => Number.isInteger(number) && number > 0));
  assert.notEqual(second[0].number, first[0].number);
  assert.equal(new Set(second.map(({ style }) => style)).size, 21);
});

test("A failed attempt deducts a life and credits no points; a later success credits once", () => {
  const run = new Run(config);
  const wrong = new Round([3, 5], "asc");
  wrong.pop(5);
  wrong.pop(3);
  assert.equal(run.finish(wrong).passed, false);
  assert.equal(run.score, 0);
  assert.equal(run.level, 1);
  assert.equal(run.lives, 2);
  assert.equal(run.stars, 0);
  const sorted = new Round([3, 5], "asc");
  sorted.pop(3);
  sorted.pop(5);
  assert.equal(run.finish(sorted).passed, true);
  assert.equal(run.score, 3);
  assert.equal(run.stars, 1);
  assert.equal(run.lives, 2);
  assert.equal(run.finish(new Round([1, 2], "asc"), true).gameOver, false);
  assert.equal(run.finish(new Round([1, 2], "asc"), true).gameOver, true);
  assert.equal(run.score, 3);
});

test("A passing but imperfect sequence credits score without a star", () => {
  const run = new Run(config);
  run.level = 2;
  const round = new Round([1, 2, 3], "asc");
  for (const number of [3, 1, 2]) round.pop(number);
  assert.equal(run.finish(round).passed, true);
  assert.equal(run.score, 4);
  assert.equal(run.stars, 0);
});

test("A perfect twenty-level run finishes with 440 points, 20 stars and 3 lives", () => {
  const run = new Run(config);
  for (let level = 1; level <= config.levels; level++) {
    run.level = level;
    const sequence = Array.from({ length: levelRules(config, level).count }, (_, i) => i + 1);
    const round = new Round(sequence, "asc");
    for (const number of sequence) round.pop(number);
    assert.equal(run.finish(round).won, level === 20);
  }
  assert.equal(run.score, 440);
  assert.equal(run.stars, 20);
  assert.equal(run.lives, 3);
});

test("Pause and resume preserve round/preview clock time", () => {
  const clock = new RoundClock();
  clock.start(1000, 3000);
  clock.pause(2150);
  assert.equal(clock.remaining(9000), 1850);
  clock.resume(9000);
  assert.equal(clock.remaining(10000), 850);
  assert.equal(clock.remaining(12000), 0);
});

test("Twenty-one moving targets retain touch size, spacing and bounds", () => {
  const rules = levelRules(config, 20);
  const balloons = newBalloons(rules, 99);
  for (const [width, height] of [[283, 302], [298, 350], [342, 400], [650, 366], [834, 500]]) {
    const layout = boardLayout(width, height, balloons.length);
    assert.ok(layout.size >= 44);
    const r = layout.size / 2;
    for (let elapsed = 0; elapsed <= rules.duration / 1000; elapsed += 0.037) {
      const points = balloons.map((balloon, index) => balloonPosition(layout, index, balloon, elapsed, rules.motion));
      points.forEach(({ x, y }, index) => {
        assert.ok(x - r >= 0 && x + r <= width && y - r >= 0 && y + r <= height);
        for (const other of points.slice(index + 1)) {
          assert.ok(Math.abs(x - other.x) >= layout.size + 5 || Math.abs(y - other.y) >= layout.size + 5);
        }
      });
    }
  }
});
