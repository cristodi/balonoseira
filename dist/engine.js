(() => {
  "use strict";

  const minimumTouchSize = 44;
  const targetGap = 6;

  function shuffled(items, random) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function levelRules(config, level) {
    const count = config.firstBalloonCount + level - 1;
    const lateSteps = Math.max(0, level - config.lateTimeStartsAfterLevel);
    const earlySteps = level - 1 - lateSteps;
    const seconds = config.firstRoundSeconds +
      earlySteps * config.secondsPerLevel + lateSteps * config.secondsPerLateLevel;
    return {
      count,
      needed: Math.ceil((count - 1) * config.bonusFraction),
      duration: 1000 * seconds,
      motion: config.motion[level - 1] ?? config.motion.at(-1) ?? 0,
    };
  }

  function newBalloons(rules, maxNumber, random = Math.random, previous = []) {
    const numbers = shuffled(Array.from({ length: maxNumber }, (_, i) => i + 1), random);
    const chosen = numbers.slice(0, rules.count);
    const previousNumbers = new Set(previous);
    if (chosen.every((number) => previousNumbers.has(number))) {
      chosen[0] = numbers.find((number) => !previousNumbers.has(number)) ?? chosen[0];
    }
    const styles = shuffled(Array.from({ length: 24 }, (_, i) => i), random);
    return chosen.map((number, index) => ({
      number,
      style: styles[index % styles.length],
      phaseX: random() * Math.PI * 2,
      phaseY: random() * Math.PI * 2,
      phaseRate: 0.86 + random() * 0.28,
    }));
  }

  class Round {
    constructor(numbers, direction) {
      const sorted = [...numbers].sort((a, b) => direction === "desc" ? b - a : a - b);
      this.ranks = new Map(sorted.map((number, index) => [number, index]));
      this.remaining = new Set(numbers);
      this.previousRank = null;
      this.points = 0;
      this.bonuses = 0;
    }

    pop(number) {
      if (!this.remaining.delete(number)) return null;
      const rank = this.ranks.get(number);
      const bonus = this.previousRank !== null && rank === this.previousRank + 1;
      this.previousRank = rank;
      this.points += bonus ? 2 : 1;
      this.bonuses += Number(bonus);
      return { bonus, complete: this.remaining.size === 0 };
    }

    get perfect() {
      return this.remaining.size === 0 && this.bonuses === this.ranks.size - 1;
    }
  }

  class Run {
    constructor(config) {
      this.config = config;
      this.level = 1;
      this.lives = config.startingLives;
      this.score = 0;
      this.stars = 0;
    }

    finish(round, timedOut = false) {
      const passed = !timedOut && round.remaining.size === 0 &&
        round.bonuses >= levelRules(this.config, this.level).needed;
      if (passed) {
        this.score += round.points;
        this.stars += Number(round.perfect);
      } else {
        this.lives--;
      }
      return { passed, won: passed && this.level === this.config.levels, gameOver: this.lives === 0 };
    }
  }

  class RoundClock {
    start(now, duration) {
      this.end = now + duration;
      this.pausedRemaining = null;
    }

    remaining(now) {
      return this.pausedRemaining ?? Math.max(0, this.end - now);
    }

    pause(now) {
      this.pausedRemaining = this.remaining(now);
    }

    resume(now) {
      this.start(now, this.pausedRemaining);
    }
  }

  // Each target stays inside its own invisible cell. Even at an extreme
  // position, a real gap remains between adjacent targets.
  function boardLayout(width, height, count) {
    const pad = 7;
    const usableWidth = width - 2 * pad;
    const usableHeight = height - 2 * pad;
    let best;
    for (let columns = 1; columns <= count; columns++) {
      const rows = Math.ceil(count / columns);
      const cellWidth = usableWidth / columns;
      const cellHeight = usableHeight / rows;
      const space = Math.min(cellWidth, cellHeight);
      const quality = Math.min(space, 142) + space * 0.01 - (columns * rows - count) * 3;
      const fitsTouchSize = space >= minimumTouchSize + targetGap;
      if (!best || (fitsTouchSize && !best.fitsTouchSize) ||
          (fitsTouchSize === best.fitsTouchSize && quality > best.quality)) {
        best = { columns, rows, cellWidth, cellHeight, space, quality, fitsTouchSize };
      }
    }
    const movementSpace = best.space < 72 ? 10 : Math.max(16, best.space * 0.26);
    const touchSize = Math.min(minimumTouchSize, best.space - targetGap);
      const size = Math.min(142, Math.max(1, touchSize, best.space - movementSpace));
    return { ...best, size, pad };
  }

  function balloonPosition(layout, index, balloon, elapsed, speed) {
    const { columns, cellWidth, cellHeight, size, pad } = layout;
    const x = pad + (index % columns + 0.5) * cellWidth;
    const y = pad + (Math.floor(index / columns) + 0.5) * cellHeight;
    const angle = elapsed * speed * balloon.phaseRate * Math.PI * 2;
    const rangeX = Math.min(38, Math.max(0, (cellWidth - size - targetGap) / 2));
    const rangeY = Math.min(34, Math.max(0, (cellHeight - size - targetGap) / 2));
    return {
      x: x + Math.cos(balloon.phaseX + angle) * rangeX,
      y: y + Math.sin(balloon.phaseY + angle * 0.87) * rangeY,
    };
  }

  const api = { levelRules, newBalloons, Round, Run, RoundClock, boardLayout, balloonPosition };
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.BalonoEngine = api;
})();
