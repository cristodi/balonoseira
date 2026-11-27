/* Αλλάξτε τις ρυθμίσεις και ανανεώστε τη σελίδα. Οι χρόνοι είναι σε δευτερόλεπτα. */
globalThis.BALONO_CONFIG = Object.freeze({
  levels: 20,
  firstBalloonCount: 2,
  startingLives: 3,
  firstRoundSeconds: 9,
  secondsPerLevel: 1.5,
  lateTimeStartsAfterLevel: 10,
  secondsPerLateLevel: 0.5,
  advanceSeconds: 2,
  memorySeconds: 3,
  bonusFraction: 0.5,
  maxNumber: 99,
  // Κύκλοι κίνησης ανά δευτερόλεπτο (0 = ακίνητα). Η τελευταία τιμή συνεχίζεται στα επόμενα επίπεδα.
  motion: [0, 0, 0, 0.16, 0.18, 0.20, 0.25, 0.28, 0.31, 0.34],
  // Π.χ. "https://example.com/games". Κενό για απόκρυψη του συνδέσμου.
  bazbarbazoReturnUrl: "",
});
