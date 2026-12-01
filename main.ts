// BTC scalp race 4h — dip-and-grind swing bot, pace-aware rework
// (btc-race-4h-20261201-1000).
//
// One idea, in plain words: 1-minute BTC barely moves per bar (sd ~7.5 bps),
// so small dips do not snap back and trend-chasing whipsaws. What pays on the
// dev window is (a) buying real dips and holding up to three hours for a
// modest take-profit, and (b) building into a steady grind up instead of
// sitting in cash while it rises. The bot therefore does only two things,
// both in $100 slices, one order per bar at most:
//
//   * DIP BUY: the 3-bar return falls below -16 bps -> buy one $100 slice.
//     At most 10 slices ($1,000), at least 3 bars between buys.
//   * GRIND BUY: the close makes a new 60-bar high while the 60-bar return
//     is above +80 bps -> buy one $100 slice on the same pacing. This is the
//     trade generator for quiet grind-up stretches, where dips never come.
//   * EXIT: sell one $100 slice per bar when the position's average gain
//     reaches +50 bps (take-profit), or -60 bps (stop), or the position has
//     been held 180 bars (time stop), or the crash brake fires.
//   * CRASH BRAKE: when the 60-bar return is below -150 bps, buy nothing and
//     sell out one slice per bar. In the dev window's worst 240-bar slice
//     (-2.06%) this keeps the bot almost entirely in cash.
//
// PACE-AWARE REWORK (why it exists): the race window is a single 240-bar
// realisation and the guardrail needs >= 20 trades in it, but the selective
// bot above only reaches 20 trades in ~30% of rolling 240-bar windows
// (median 15). So when the trade pace lags the schedule — fewer filled
// orders so far than 20 trades per 240 bars — the bot loosens ONLY its
// entries and its exits, and only while the 60-bar return is above -100 bps
// (not in a downtrend): dip threshold -16 -> -11 bps, grind threshold
// +80 -> +60 bps, take-profit +50 -> +25 bps and time stop 180 -> 90 bars
// so positions turn over faster. Every relaxed buy is still a real $100
// exposure with the same stop-loss (-60 bps) and the same crash brake;
// nothing is split, nothing is forced without a signal, and the relaxed
// leg switches off by itself the moment the pace catches up. A faster
// buy pace (2 bars between buys) and a position cap while behind were both
// swept and REJECTED — the first cut median rolling PnL below $0, the
// second did the same — so the buy pace stays at 3 bars and the position
// cap stays at 10 slices. See BUILD.md §9 for the sweep and the official
// numbers.
//
// Why this shape (measured, not believed): on the 1,440-bar dev window the
// old 4h bot's EMA-ride + every-dip sleeve lost money with 239 trades, and a
// 1-minute EMA-cross trend rider lost $59 in simulation; the selective
// dip-buy + grind build measured here nets about +$19 on 138 trades at
// +$0.14 per trade with 0.9% max drawdown (see BUILD.md for the sweep and the
// official grade-local numbers). The falling slice loses about -$7.50 against
// buy-and-hold's -$21, because the brake stops it buying into the fall.
//
// Determinism: every decision is a pure function of the bars and fills seen
// so far, computed with integer (bigint) arithmetic. No wall clock, no
// randomness, no network, no file reads, so two runs on the same data answer
// identically. Sell quantities use ceiling division so a slice is always
// worth at least the $100 minimum at the latest close; truncating division
// once made an earlier bot's sells worth $99.99 and every one of them was
// rejected.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy constants (swept on the dev window + falling slice; see BUILD.md).
const SLICE = 100_000_000n; // $100 per order, the minimum the rules allow
const MAX_SLICES = 10; // at most $1,000 held
const DIP3_THR_BPS = 16n; // 3-bar return below -16 bps -> dip buy
const GRIND_R60_THR_BPS = 80n; // 60-bar return above +80 bps, at a new high
const TP_BPS = 50n; // take-profit on the average entry price
const SL_BPS = 60n; // stop-loss on the average entry price
const MAX_HOLD_BARS = 180; // time stop, in bars since the first buy
const PACE_BARS = 3; // at least 3 bars between two buys
const COOL_BARS = 5; // no new buys for 5 bars after a full exit
const BRAKE_R60_BPS = 150n; // 60-bar return below -150 bps -> brake
const WARMUP_BARS = 60; // bars of history before the first trade
const MAX_SLIPPAGE_BPS = 200; // 2% past the latest close
const DUST_VALUE = 105_000_000n; // sell the whole position when worth <= $105
// Pace-aware relaxation (swept; see BUILD.md §9). The schedule is 20 trades
// per 240 bars, i.e. one trade per 12 bars; `behind` is exact integer math
// (12 * trades < bars elapsed in the window).
const PACE_TRADES_PER_WINDOW = 20; // guardrail minimum per 240-bar window
const PACE_WINDOW_BARS = 240;
const DIP3_RELAX_THR_BPS = 11n; // relaxed dip buy: 3-bar return < -11 bps
const GRIND_R60_RELAX_THR_BPS = 60n; // relaxed grind: 60-bar return > +60 bps
const PACE_RELAX_BARS = 3; // buy pace while behind pace: 3 bars, as base
// (a 2-bar relaxed pace was swept and rejected: it cut median rolling PnL
// below $0 — see BUILD.md §9)
const TP_RELAX_BPS = 25n; // take-profit while behind pace
const MAX_HOLD_RELAX_BARS = 90; // time stop while behind pace
const PACE_R60_FLOOR_BPS = 100n; // relaxed entries only while r60 > -100 bps

// Run state, all of it derived from the bars and fills seen so far.
let closes: bigint[] = []; // last 61 closes, oldest first
let barsSeen = 0;
let qty = 0n; // cbBTC units held (qty_scale)
let totalSpent = 0n; // micro-USDC spent on the current position (fees in)
let firstBuyBar = -1; // barsSeen of the first buy of the current position
let lastBuyBar = -1_000_000; // barsSeen of the latest buy
let coolUntilBar = -1; // no buys before this barsSeen
let orderNo = 0;
let trades = 0; // filled orders so far (buys + sells), the pace numerator

// Average entry price (price_scale units) of the current position, from
// totalSpent / qty. Zero when flat.
function avgPrice(): bigint {
  if (qty <= 0n) return 0n;
  // value(qty, p) = qty * p * 10^6 / 10^13 = totalSpent
  //   -> p = totalSpent * 10^7 / qty
  return (totalSpent * 10_000_000n) / qty;
}

// Quantity to sell for one $100 slice of the position, or the whole position
// when it is worth at most $105. Ceiling division: truncating down can land
// a fraction of a cent below the $100 minimum and the harness then rejects
// the order as below_min_notional.
function sellQty(state: BarsState, close: bigint): bigint {
  if (qty <= 0n) return 0n;
  const val = state.value(SYMBOL, qty, close);
  if (val <= 0n) return 0n;
  if (val <= DUST_VALUE) return qty;
  const q = (qty * SLICE + val - 1n) / val;
  if (q <= 0n) return 1n;
  return q > qty ? qty : q;
}

async function onBatch(state: BarsState, batch: Batch): Promise<OrderInput[]> {
  if (state.warmingUp) return [];
  const bar = batch.bars.find((b) => b.symbol === SYMBOL);
  if (bar === undefined) return [];

  // Fold in the fills of the orders decided on the previous batch, so the
  // position and its cost track what the replay actually holds. A buy adds
  // its notional to totalSpent; a sell removes the same share of it, so the
  // average entry price of what remains does not move.
  for (const fill of batch.fills) {
    if (fill.status !== 'filled' || fill.symbol !== SYMBOL) continue;
    trades += 1;
    const q = BigInt(fill.qty);
    if (fill.side === 'buy') {
      qty += q;
      totalSpent += BigInt(fill.notional_quote_units);
      if (firstBuyBar < 0) firstBuyBar = barsSeen;
    } else {
      if (q >= qty) {
        qty = 0n;
        totalSpent = 0n;
        firstBuyBar = -1;
      } else if (qty > 0n) {
        totalSpent -= (q * totalSpent) / qty;
        qty -= q;
      }
    }
  }

  const close = BigInt(bar.c);
  closes.push(close);
  if (closes.length > 61) closes.shift();
  barsSeen += 1;
  if (barsSeen < WARMUP_BARS || closes.length < 61) return [];

  // Returns, compared exactly (no truncation): r3 < -16 bps is
  // (close - close3) * 10000 < -16 * close3, and likewise for r60.
  const c3 = closes[closes.length - 4]!;
  const c60 = closes[0]!;
  const r60Num = (close - c60) * 10_000n;
  // Pace: bars elapsed in this window is barsSeen - 1 (0-based); the
  // schedule wants 20 trades per 240 bars, i.e. one per 12 bars, so the bot
  // is behind exactly when 12 * trades < bars elapsed. Slack is 0 (swept).
  const barsElapsed = barsSeen - 1;
  const behind =
    trades * (PACE_WINDOW_BARS / PACE_TRADES_PER_WINDOW) < barsElapsed;
  // Relaxed entries only while the 60-bar return is above -100 bps: the
  // relaxed leg must not buy into a downtrend. Exits (TP/time stop) relax
  // on pace alone, so a lagging position still turns over faster in a fall.
  const entryOk = behind && r60Num > -PACE_R60_FLOOR_BPS * c60;
  const dipThr = entryOk ? DIP3_RELAX_THR_BPS : DIP3_THR_BPS;
  const grindThr = entryOk ? GRIND_R60_RELAX_THR_BPS : GRIND_R60_THR_BPS;
  const paceBars = entryOk ? PACE_RELAX_BARS : PACE_BARS;
  const tpBps = behind ? TP_RELAX_BPS : TP_BPS;
  const maxHoldBars = behind ? MAX_HOLD_RELAX_BARS : MAX_HOLD_BARS;
  const dip = (close - c3) * 10_000n < -dipThr * c3;
  const r60Up = r60Num > grindThr * c60;
  const braked = r60Num < -BRAKE_R60_BPS * c60;
  let newHigh = true;
  for (let i = 0; i < closes.length - 1; i++) {
    if (closes[i]! > close) {
      newHigh = false;
      break;
    }
  }
  const grind = newHigh && r60Up;

  const heldValue = state.value(SYMBOL, qty, close);
  const entry = avgPrice();
  const gainBps =
    qty > 0n && entry > 0n ? ((close - entry) * 10_000n) / entry : 0n;
  const heldBars = firstBuyBar >= 0 ? barsSeen - firstBuyBar : 0;

  orderNo += 1;
  const id = `o${orderNo}`;

  // Exit first: one $100 slice per bar when the take-profit, the stop, the
  // time stop, or the crash brake says so.
  if (qty > 0n) {
    const shouldSell =
      gainBps >= tpBps ||
      gainBps <= -SL_BPS ||
      heldBars >= maxHoldBars ||
      braked;
    if (shouldSell) {
      const q = sellQty(state, close);
      if (q > 0n) {
        if (q >= qty) coolUntilBar = barsSeen + COOL_BARS;
        return [
          {
            side: 'sell',
            symbol: SYMBOL,
            qty: q,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
            client_id: id,
          },
        ];
      }
    }
    // Still holding: top up only on a fresh dip or grind signal, paced.
    if (
      heldValue < SLICE * BigInt(MAX_SLICES) &&
      !braked &&
      barsSeen >= coolUntilBar &&
      barsSeen - lastBuyBar >= paceBars &&
      (dip || grind)
    ) {
      const notional = state.cash < SLICE ? state.cash : SLICE;
      if (notional >= SLICE) {
        lastBuyBar = barsSeen;
        return [
          {
            side: 'buy',
            symbol: SYMBOL,
            notional_quote_units: notional,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
            client_id: id,
          },
        ];
      }
    }
    return [];
  }

  // Flat: enter on a dip or a grind, paced, unless braked or cooling down.
  if (
    !braked &&
    barsSeen >= coolUntilBar &&
    barsSeen - lastBuyBar >= paceBars &&
    (dip || grind)
  ) {
    const notional = state.cash < SLICE ? state.cash : SLICE;
    if (notional >= SLICE) {
      lastBuyBar = barsSeen;
      return [
        {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: notional,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
          client_id: id,
        },
      ];
    }
  }
  return [];
}

await runBars({ onBatch });
