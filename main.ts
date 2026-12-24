// BotArena bidding strategy — deterministic, rule-abiding, no clock, no RNG.
//
// Duel rules (see README): 30 orders per leg, each order needs 1-5 capacity
// units and pays at most an 8-28 point ceiling. Each bot starts a leg with
// 24 capacity. A valid bid is an integer above cost (3 points per unit), at
// or below the ceiling, with enough capacity left. Lowest valid bid wins;
// Seat 1 wins ties. The winner spends the capacity and earns bid - cost.
// The same orders are played twice with seats swapped.
//
// Interface: `bid(order, state)` and a ready-made bot object whose
// `bid(state)` matches the BotArena arena interface:
//   state.size / state.ceiling     order size (1-5) and price ceiling (8-28)
//   state.capacity                 your capacity left (starts at 24)
//   state.ordersLeft               orders including this one (30..1)
//   state.seat                     0 = Seat 1 (wins ties), 1 = Seat 2
//   state.leg                      0 or 1 (seats swap in leg 1)
// Returns an integer bid, or null to pass. Extra fields are ignored; a few
// common aliases (capacityLeft, remainingOrders, opponentCapacity, ...) are
// accepted so the same function drops into other harnesses. Running this
// file directly (`node main.ts`) plays a seeded self-test against a pool of
// reference opponents and prints win rates; importing it has no side effects.
//
// Strategy in one paragraph: capacity is the scarce resource (24 units
// against ~90 units of demand over a leg, and the opponent's 24 usually run
// out well before order 30), so early capacity is priced with a shadow
// price and only sold for a fat margin per unit. Bids therefore start high
// and patient — most early orders are deliberately lost or passed — while
// the margin target collapses late, when capacity per remaining order is
// high, so leftover capacity is cleared instead of wasted. Seat 2 shades
// its margin by 1 because it must undercut, not merely tie.

// --- strategy constants (tuned by simulation, see README) ---
// An earlier, less patient parameter set won 82.0% against the self-test
// pool but lost to patient opponents (picky 34%, patient 45%): it sold
// capacity too cheaply early. The set below prices capacity dearer and
// passes thinner orders, which flips those matchups while keeping the
// rest; it was selected on a separate training pool (including stronger
// patient/taktik variants) and confirmed on the self-test seeds.
const L = 1.80;        // shadow-price scale (points per capacity unit)
const U0 = 0.61;       // capacity-per-order where the shadow price halves
const P = 1.25;        // shadow-price falloff exponent
const T0 = 4.38;       // base markup per unit on top of the shadow price
const T1 = 0.10;       // extra markup per unit of order richness
const GU = 6.75;       // capacity-per-order where clearance pricing kicks in
const GK = 0.29;       // clearance transition width
const GFLOOR = 0.21;   // markup fraction kept in full clearance
const PASS_FRAC = 3.10; // pass if best margin/unit < PASS_FRAC * shadow price
const PASS_U = 2.21;   // ...unless capacity is already plentiful

function pick(...vals) {
  for (const v of vals) if (v !== undefined && v !== null) return v;
  return undefined;
}

export function bid(order, state) {
  const o = order ?? {};
  const st = state ?? o;
  const size = pick(o.size, st.size, o.units, st.units);
  const ceiling = pick(o.ceiling, st.ceiling, o.maxPrice, st.maxPrice);
  const capacity = pick(st.capacity, st.capacityLeft, st.remainingCapacity, 24);
  const index = pick(o.index, st.index, o.orderIndex, st.orderIndex);
  const ordersLeft = pick(
    st.ordersLeft, st.remainingOrders,
    index !== undefined ? 30 - index : undefined, 30);
  const seat = pick(st.seat, st.isSeat1 === true ? 0 : undefined,
    st.isSeat1 === false ? 1 : undefined, 0);
  const oppCapacity = pick(st.opponentCapacity, st.oppCapacity);

  if (!Number.isFinite(size) || !Number.isFinite(ceiling)) return null;
  const cost = 3 * size;
  if (capacity < size || ceiling <= cost) return null; // cannot bid validly

  // If the opponent demonstrably cannot take this order, it is uncontested:
  // take the whole ceiling.
  if (oppCapacity !== undefined && oppCapacity < size) return ceiling;

  const maxMargin = ceiling - cost;
  const rich = Math.min(maxMargin / size, 12); // best margin per unit, capped
  const u = capacity / Math.max(1, ordersLeft); // capacity per remaining order

  // Shadow price of one capacity unit: high while capacity is scarce
  // relative to the orders still to come, decaying as it becomes plentiful.
  const lambda = L / (1 + Math.pow(u / U0, P));

  // Pass thin orders while capacity still has better uses ahead. Once
  // capacity is plentiful (u large) even a 1-point margin beats wasting it.
  if (maxMargin < PASS_FRAC * lambda * size && u < PASS_U) return null;

  // Target margin per unit = shadow price + markup. The markup grows with
  // order richness (rich orders are where opponents also bid higher) and
  // collapses in the endgame clearance regime (u >> GU).
  const g = 1 / (1 + Math.exp((u - GU) / GK));
  const mu = lambda + (T0 + T1 * rich) * (GFLOOR + (1 - GFLOOR) * g);

  let margin = Math.round(mu * size);
  if (seat === 1) margin -= 1; // Seat 2 must undercut; Seat 1 wins ties
  if (margin < 1) margin = 1;
  return Math.min(ceiling, cost + margin);
}

export const bot = {
  id: "shadow-price",
  name: "ShadowPrice",
  tagline: "Patient shadow-price bidding: sell capacity dear early, clear it late.",
  bid(state) {
    return bid(state.order ?? state, state);
  },
};
export default bot;

// ---------------------------------------------------------------------------
// Self-test harness (only when run directly). The strategy above uses no
// randomness; the seeded PRNG below exists solely to generate order
// sequences and the seeded-random reference opponent, so the printed table
// is identical on every run.
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OPPONENTS = {
  sprint: (st) => (st.capacity >= st.size && st.ceiling > 3 * st.size ? 3 * st.size + 1 : null),
  marge: (st) => {
    const c = 3 * st.size;
    if (st.capacity < st.size || st.ceiling <= c + 2) return null;
    return Math.min(st.ceiling, c + Math.max(4, Math.ceil(2.2 * st.size)));
  },
  taktik: (st) => {
    const c = 3 * st.size;
    if (st.capacity < st.size || st.ceiling <= c) return null;
    const u = st.capacity / st.ordersLeft;
    let mu = u > 1.6 ? 0.6 : u > 1 ? 1.2 : u > 0.6 ? 2.0 : 2.8;
    if (st.ordersLeft <= 3) mu = 0.4;
    const m = Math.max(1, Math.round(mu * st.size));
    if (st.ceiling - c < m * 0.6) return null;
    return Math.min(st.ceiling, c + m);
  },
  random: (st, r) => {
    const c = 3 * st.size;
    if (st.capacity < st.size || st.ceiling <= c || r() < 0.15) return null;
    return c + 1 + Math.floor(r() * (st.ceiling - c));
  },
  ceiling: (st) => (st.capacity >= st.size && st.ceiling > 3 * st.size ? st.ceiling : null),
  frac: (st) => {
    const c = 3 * st.size;
    if (st.capacity < st.size || st.ceiling <= c) return null;
    return c + Math.max(1, Math.round(0.35 * (st.ceiling - c)));
  },
  picky: (st) => {
    const c = 3 * st.size;
    if (st.capacity < st.size || st.ceiling - c < 3 * st.size) return null;
    return Math.min(st.ceiling, c + Math.round(2.6 * st.size));
  },
  patient: (st) => {
    const c = 3 * st.size;
    const rich = (st.ceiling - c) / st.size;
    if (st.capacity < st.size || rich < 2) return null;
    return Math.min(st.ceiling, c + Math.max(1, Math.round((1.6 + 0.25 * rich) * st.size)));
  },
};

function playLeg(orders, ourSeat, oppBid, seed) {
  const cap = [24, 24];
  const score = [0, 0];
  const r = mulberry32(seed);
  for (let i = 0; i < 30; i++) {
    const o = orders[i];
    const base = { size: o.size, ceiling: o.ceiling, ordersLeft: 30 - i, index: i, leg: ourSeat };
    const bids = [
      bid(o, { ...base, capacity: cap[0], seat: ourSeat }),
      oppBid({ ...base, capacity: cap[1], seat: 1 - ourSeat }, r),
    ];
    const valid = bids.map((b, k) =>
      b !== null && Number.isInteger(b) && b > 3 * o.size && b <= o.ceiling && cap[k] >= o.size);
    let win = -1;
    if (valid[0] && valid[1]) win = bids[0] < bids[1] ? 0 : bids[1] < bids[0] ? 1 : ourSeat === 0 ? 0 : 1;
    else if (valid[0]) win = 0;
    else if (valid[1]) win = 1;
    if (win >= 0) {
      cap[win] -= o.size;
      score[win] += bids[win] - 3 * o.size;
    }
  }
  return score;
}

function selfTest() {
  const DUELS = 2000;
  const gen = mulberry32(987654);
  const seqs = [];
  for (let i = 0; i < DUELS; i++) {
    const orders = [];
    for (let j = 0; j < 30; j++) {
      orders.push({ size: 1 + Math.floor(gen() * 5), ceiling: 8 + Math.floor(gen() * 21) });
    }
    seqs.push(orders);
  }
  console.log(`ShadowPrice self-test: ${DUELS} duels per opponent (30 orders x 2 legs, seats swapped), seeded orders size 1-5 / ceiling 8-28`);
  let totalWins = 0;
  for (const [name, opp] of Object.entries(OPPONENTS)) {
    let wins = 0, draws = 0, diff = 0;
    seqs.forEach((orders, i) => {
      let us = 0, them = 0;
      for (const seat of [0, 1]) {
        const s = playLeg(orders, seat, opp, 555000 + i * 7 + seat);
        us += s[0]; them += s[1];
      }
      diff += us - them;
      if (us > them) wins++; else if (us === them) draws++;
    });
    totalWins += wins;
    console.log(
      `  vs ${name.padEnd(8)} win ${(100 * wins / DUELS).toFixed(1).padStart(5)}%  ` +
      `draw ${(100 * draws / DUELS).toFixed(1).padStart(4)}%  avg score diff ${(diff / DUELS >= 0 ? "+" : "") + (diff / DUELS).toFixed(1)}`);
  }
  const n = Object.keys(OPPONENTS).length;
  console.log(`  overall win rate vs pool: ${(100 * totalWins / (DUELS * n)).toFixed(1)}%`);
}

if (process.argv[1] && /(^|[/\\])main\.(ts|js|mjs)$/.test(process.argv[1])) {
  selfTest();
}
