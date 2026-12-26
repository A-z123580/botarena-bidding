// BotArena bidding strategy -- deterministic, no clock, no RNG.
//
// Gate contract: read the single /input/<id>.in file (line 1 is N,
// then N moment lines "order size ceiling capacity seat") and
// write N answer lines ("pass" or a bid) to /output/<id>.out;
// stdout is not read. Local fallbacks: argv[2] file or stdin with
// the same moment format, answers to stdout; with no input at all
// it prints a short seeded self-test. The bid() export also drops
// into an arena harness directly (seat 0 = Seat 1, wins ties).
//
// Duel: 30 orders, size 1-5, ceiling 8-28, 24 capacity, cost 3 per
// unit, lowest valid bid wins and spends the size. Capacity is the
// scarce resource (24 units against ~90 of demand), so it carries
// a shadow price: early capacity is sold only for a fat margin,
// thin orders are passed while capacity has better uses ahead, and
// the margin target collapses late so leftovers clear instead of
// expiring. Seat 2 shades its margin by 1 (it must undercut).
const fs = require("node:fs");

const L = 1.80;        // shadow-price scale (points per capacity unit)
const U0 = 0.61;       // capacity-per-order where shadow price halves
const P = 1.25;        // shadow-price falloff exponent
const T0 = 4.38;       // base markup per unit over the shadow price
const T1 = 0.10;       // extra markup per unit of order richness
const GU = 6.75;       // capacity-per-order where clearance starts
const GK = 0.29;       // clearance transition width
const GFLOOR = 0.21;   // markup fraction kept in full clearance
const PASS_FRAC = 3.10; // pass if best margin/unit < PASS_FRAC * lambda
const PASS_U = 2.21;   // ...unless capacity is already plentiful

function bid(order, state) {
  const o = order ?? {};
  const st = state ?? o;
  const size = o.size ?? st.size;
  const ceiling = o.ceiling ?? st.ceiling;
  const capacity = st.capacity ?? st.capacityLeft ?? 24;
  const ordersLeft = st.ordersLeft ?? st.remainingOrders ??
    (o.index !== undefined ? 30 - o.index : 30);
  const seat = st.seat ?? 0;
  if (!Number.isFinite(size) || !Number.isFinite(ceiling)) return null;
  const cost = 3 * size;
  if (capacity < size || ceiling <= cost) return null;
  const oppCapacity = st.opponentCapacity ?? st.oppCapacity;
  if (oppCapacity !== undefined && oppCapacity < size) return ceiling;
  const maxMargin = ceiling - cost;
  const rich = Math.min(maxMargin / size, 12);
  const u = capacity / Math.max(1, ordersLeft);
  const lambda = L / (1 + Math.pow(u / U0, P));
  if (maxMargin < PASS_FRAC * lambda * size && u < PASS_U) return null;
  const g = 1 / (1 + Math.exp((u - GU) / GK));
  const mu = lambda + (T0 + T1 * rich) * (GFLOOR + (1 - GFLOOR) * g);
  let margin = Math.round(mu * size);
  if (seat === 1) margin -= 1;
  if (margin < 1) margin = 1;
  return Math.min(ceiling, cost + margin);
}

const bot = {
  id: "shadow-price",
  name: "ShadowPrice",
  tagline: "Patient shadow-price bidding: sell capacity dear early, clear it late.",
  bid(state) {
    return bid(state.order ?? state, state);
  },
};

// One answer per moment line; each line is judged on its own, so
// ordersLeft comes from the order number and seat 1/2 maps to 0/1.
function answerMoments(text) {
  const lines = text.replace(/^\uFEFF/, "").split("\n")
    .filter((line) => line.trim() !== "");
  if (!lines.length) return "";
  const n = parseInt(lines[0], 10);
  const answers = [];
  for (let i = 0; i < n; i++) {
    const parts = (lines[i + 1] ?? "").trim().split(/\s+/).map(Number);
    const [order, size, ceiling, capacity, seat] = parts;
    const move = bid(
      { size, ceiling },
      { capacity, ordersLeft: 31 - order, seat: seat === 2 ? 1 : 0 });
    answers.push(move === null ? "pass" : String(move));
  }
  return answers.join("\n") + "\n";
}

function gateName() {
  try {
    const names = fs.readdirSync("/input").filter((x) => x.endsWith(".in"));
    return names.length ? names.sort()[0] : null;
  } catch {
    return null;
  }
}

function selfTest() {
  // Seeded sanity table only; the strategy itself uses no randomness.
  let a = 987654;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let wins = 0;
  const duels = 500;
  for (let d = 0; d < duels; d++) {
    const orders = Array.from({ length: 30 }, () => ({
      size: 1 + Math.floor(rnd() * 5),
      ceiling: 8 + Math.floor(rnd() * 21),
    }));
    let us = 0, them = 0;
    for (const seat of [0, 1]) {
      const cap = [24, 24];
      const score = [0, 0];
      orders.forEach((o, i) => {
        const base = { ordersLeft: 30 - i };
        const ours = bid(o, { ...base, capacity: cap[0], seat });
        const theirs = cap[1] >= o.size && o.ceiling > 3 * o.size
          ? Math.min(o.ceiling, 3 * o.size + 2) : null;
        const valid = (b, c) => b !== null && b > 3 * o.size && b <= o.ceiling && c >= o.size;
        let win = -1;
        if (valid(ours, cap[0]) && valid(theirs, cap[1])) {
          win = ours < theirs ? 0 : theirs < ours ? 1 : seat === 0 ? 0 : 1;
        } else if (valid(ours, cap[0])) win = 0;
        else if (valid(theirs, cap[1])) win = 1;
        if (win >= 0) {
          cap[win] -= o.size;
          score[win] += (win === 0 ? ours : theirs) - 3 * o.size;
        }
      });
      us += score[0];
      them += score[1];
    }
    if (us > them) wins++;
  }
  console.log(`ShadowPrice self-test: won ${wins}/${duels} seeded duels vs cost+2`);
}

if (typeof module !== "undefined") module.exports = { bid, bot, default: bot };

const gate = gateName();
if (gate) {
  const text = fs.readFileSync("/input/" + gate, "utf8");
  fs.mkdirSync("/output", { recursive: true });
  fs.writeFileSync("/output/" + gate.slice(0, -3) + ".out", answerMoments(text));
} else if (process.argv[2]) {
  process.stdout.write(answerMoments(fs.readFileSync(process.argv[2], "utf8")));
} else {
  const text = fs.readFileSync(0, "utf8");
  if (text.trim()) process.stdout.write(answerMoments(text));
  else selfTest();
}
