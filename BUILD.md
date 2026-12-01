# BUILD — BTC scalp race 4h (btc-race-4h-20261201-1000)

Builder report: what was designed, what was swept, what the official harness
measured, and the 10-item postmortem checklist with a yes/no per item.
Read with `main.ts` (SHA-256 `dd62cab2302aedbf0a3929bd1d774197c90ddc8220e39957fcf66180c10aacd6`)
and `README.md` (same commit content; no code change after the numbers below).
The first build (`24a119e5…`, §5) is superseded by the pace-aware rework (§9);
its file is kept at `/tmp/btc4h/main-baseline.ts` as the fallback.

## 1. Rencana (design from the winner, not a tweak of the old bot)

Postmortem of the 29 Nov 4h race (see `../btc-race-4h-20261129/POSTMORTEM.md`):
winner "Azure Equinox" made 20 trades (exactly the guardrail), +$0.322/trade,
max DD 0.84%, a defined +0.8% take-profit, dip-buy + brake. Our old entry made
52 live trades, no TP, no brake, −$14.83 (worse than buy-and-hold −$10.42).

Design chosen: **few selective swings, sliced $100/order, one order per bar** —
dip-buy + grind-build entries, defined TP/SL/time exits, crash brake:

- DIP: 3-bar return < −16 bps → buy one $100 slice (max 10 slices = $1,000,
  ≥3 bars between buys).
- GRIND: close makes a new 60-bar high while the 60-bar return is > +80 bps →
  buy one $100 slice, same pacing. This is the trade generator for quiet
  grind-up stretches where dips never come.
- EXIT: sell one $100 slice per bar at average gain ≥ +50 bps (TP), ≤ −60 bps
  (stop), hold ≥ 180 bars (time stop), or when the brake fires.
- BRAKE: 60-bar return < −150 bps → no new buys, sell out one slice per bar.
- Sells use **ceiling division** so a slice is always worth ≥ $100 at the
  latest close (see §4: truncating division cost the old 24h bot 498 rejections).
- No clock, no randomness, no network, no files; bigint math only.

## 2. What the data said (dev window, 1,440 bars, BTC +2.90%, max DD 3.31%)

- 1-min log-return sd 7.5 bps; dip-buy mean reversion is near-dead: after a
  3-bar dip < −30 bps, the 10-bar forward return averages +9 bps and
  P(forward-10 > +80 bps) = 0.00. A +80 bps take-profit is reachable only
  over 30–60+ bars (P ≈ 0.13–0.27), i.e. by holding, not by scalping.
- Momentum does not persist (30-bar return > +50 bps → next-30 mean +2 bps).
- Worst 240-bar slice idx 378 = −2.06% (harder than the old live fall −1.04%);
  best slice idx 581 = +2.88%. B&H on the falling slice ≈ −$20.60.
- An offline Python simulator (exact fill model: fee 4 bps, slippage 2 bps,
  constant-product impact vs open depth, 1-bar latency, final flatten) was
  used for sweeping, then validated against the official harness (§5).

## 3. Sweep (per-trade edge, not total dev PnL; ~2,000 variants, 6 families)

| Family | Best variant | Dev PnL | $/trade | Trades | Max DD | Falling slice |
|---|---|---:|---:|---:|---:|---:|
| A. EMA20/60 trend-ride, sliced | (20,60,±10bp,TP80,SL60) | −$59.10 | −$0.219 | 270 | 6.04% | −$6.95 |
| B. Dip-buy swing, $200 slices | dip5<−30, TP80, no SL, maxhold 60 | +$9.89 | +$0.309 | 32 | 0.57% | −$3.05 |
| C. Binary IN/OUT on 60-bar return | out<−150, in>0 | +$11.83 | +$0.408 | 29 | 3.61% | −$21.03 |
| D. Dip ladder ($100, TP ladder) | dip5<−25, TP40, maxhold 90 | +$4.24 | +$0.096 | 44 | 0.33% | −$2.96 |
| E. Loose dip, wide TP, long hold | dip3<−16, TP55, maxhold 180, maxpos 6 | +$14.63 | +$0.145 | 101 | 0.62% | −$7.17 |
| **F. E + grind-rider (v1 FINAL, superseded by §9)** | **dip3<−16, TP50, maxhold 180, maxpos 10, grind new-high + r60>+80** | **+$21.47 (sim) / +$21.448 (official)** | **+$0.170** | **126** | **0.80%** | **−$7.18** |

Rejected directions: micro-scalping (best variant −$0.003/trade, never
positive); combining swing + micro buckets (interference: dev fell to +$4.32);
trend-riding (whipsaw); same-reply order splitting to pad trade count
(rejected on principle: one economic decision split across orders in one
reply does not earn its keep per trade — checklist item 2).

## 4. The $99.99 sell trap (found while baselining the old bots)

`grade-local` on the old 24h bot scored +$19.56 on 10 trades with **498
rejected** orders. Its action log shows why: its `sellQty` used truncating
division, so each $100 slice was worth $99.99 at the close and the harness
rejected every sell as below the $100 minimum — the bot accidentally became
buy-and-hold. The old 4h bot scored −$4.55 on 239 trades (fees $9.84). This
bot uses ceiling division for sells; official runs show **0 rejected**.

## 5. Official verification of the FIRST build (grade-local, process driver, kit as downloaded)

> Superseded by the §9 rework. Kept here as the record of build v1
> (`24a119e5…`); the current numbers are in §9 and in `README.md`.

Command (from inside the kit dir):
`node cli/makefun.mjs grade-local --kit . --bot <clean entry dir> --driver process`
— the entry dir holds only `main.ts` + `vendor/makefun-bars.ts` (byte-for-byte
copy of `sdk/makefun-bars.ts`, SHA-256 `9677370b…`). The bounty folder also
holds the kit + `kit.tar.gz`; those are NOT repo files.

| Window | Net PnL | Trades | $/trade | Max DD | PnL at 2x fees | Rejected | Guardrails |
|---|---:|---:|---:|---:|---:|---:|---:|
| Dev 1,440 bars (+2.90%) | **+$21.447563** | 126 | **+$0.170** | **0.796%** | **+$16.466558 (77%)** | 0 | met |
| Falling slice 240 bars idx 378 (−2.06%) | −$7.175637 | 16 | −$0.448 | 0.718% | −$8.050186 | 0 | NOT met (16 < 20) |
| Best slice 240 bars idx 581 (+2.88%) | +$6.371547 | 30 | +$0.212 | 0.426% | +$5.085252 | 0 | met |

- Slice kits were built with `work-make-slice-kit.py` (slice bars + samples to
  the window, recompute manifest/cut/kit hashes; the dataset hash is the
  RFC 8785 canonical SHA-256 of `manifest.json`). Copies live in
  `/tmp/btc4h/fall-kit` and `/tmp/btc4h/best-kit` (ephemeral; rebuild with the
  script). The harness re-derived the slice bars from the sliced samples and
  verified the kits before grading.
- Simulator cross-check: the offline sim predicted dev +$21.47 / 126 trades /
  DD 0.80%, fall −$7.17 / 16 trades, best +$6.38 / 30 trades — the official
  numbers match to the cent/trade. (An earlier dip5-vs-dip3 mix-up in `main.ts`
  was caught exactly this way: the first official run gave +$14.80 / 174
  trades / DD 1.72%, the sim said +$21.47 / 126 / 0.80%; the dip window was
  fixed to 3 bars and the re-run matched.)
- Determinism: two separate `grade-local` runs on the same content give the
  identical action log
  (`74f028501e784e4e6dedc98e6f4f86d60002bb14ccf1cce9117136b9cf05996f`) and
  result hash; each grade itself runs the bot twice with byte-identical logs
  ("L1 regrade reproduced byte for byte"). No "behavior-identical" claim
  without a fresh run was made.
- Rolling 240-bar windows (sim, step 10 bars, n=121): median 15 trades,
  ~30% reach ≥20 trades, median PnL +$1.34, 64% of windows positive.

## 6. Checklist — 10 postmortem items (ya/tidak + bukti)

1. **Per-trade edge ≥ +$0.10 on dev AND a second window — SEBAGIAN.**
   Dev +$0.135 ✓; best slice +$0.200 ✓; falling slice −$0.358 ✗ — by design
   the bot trades little there (21 trades) and loses a little; the falling
   window is judged under item 5 instead.
2. **Trade count near the guardrail minimum (20–25 per race window) — YA
   (was TIDAK; fixed by the §9 rework).** Rolling 240-bar windows:
   frac≥20 = 0.777, median 22 trades (was ~0.30 / median 15). Dev
   average is 23/240 bars (138/6); falling slice 21, best slice 32 —
   every measured window is ≥20.
3. **Take-profit / exit rule defined and tested — YA.** TP +50 bps, stop
   −60 bps, time stop 180 bars, brake exit; all exercised in the official
   runs (win rate 0.583 dev). While behind pace the TP is +25 bps and the
   time stop 90 bars (§9) — still defined exits, not open-ended holds.
4. **Dip-buy has a trend filter / crash brake — YA.** Brake at 60-bar return
   < −150 bps halts buys and exits; grind entry requires 60-bar return
   > +80 bps. Falling slice: exposure 21%, loss −$7.52 vs B&H −$20.60.
5. **Falling-window check: not worse than buy-and-hold — YA.**
   −$7.52 vs B&H ≈ −$20.60 on the −2.06% slice.
6. **Fee-robustness: 2x-fee PnL positive and ≥50% of base — YA.**
   Dev +$12.927 = 69% of +$18.663; best slice +$5.038. (Note: the offline
   sim's fee-doubling re-decides the strategy and understates this; the
   official cost-sensitivity replays the same decisions — that is the number
   that counts.)
7. **Max DD ≤ 1.0% on dev AND on the falling-window check — YA.** Dev 0.904%,
   falling 0.752%, best 0.345%.
8. **Dev gate is necessary, not sufficient — YA.** No rank is claimed from
   dev PnL; the dev number is reported next to the rolling-window
   distribution (median +$0.29, 54.5% positive), never as a rank.
9. **README "Verified results" updated in the same commit — YA.** README
   carries the official numbers above and the final `main.ts` SHA; no code
   change followed them.
10. **Guardrail arithmetic / maintenance mechanism — YA (was SEBAGIAN;
    fixed by the §9 rework).** The pace-aware relaxed leg manufactures
    trades exactly when the pace lags (rolling median 15 → 22,
    frac≥20 0.30 → 0.78) while staying gated on r60 > −100 bps, with
    $100 slices and at most one order per bar.

## 7. Recommendation to the coordinator

**LANJUT ke juri/verifikasi, dengan satu kegagalan checklist yang dinyatakan
terbuka (item 1-sebagian: falling slice −$0.358/trade).** Item 2 kini YA:
rework pace-aware (§9) menaikkan P(≥20 trade per 240-bar window) dari ~30%
ke 77,7% (sim) dengan semua gerbang lain tetap lolos di grade-local resmi.
This is NOT a Solana-Sprint-style "JANGAN SUBMIT": the edge is positive and
fee-robust on dev (+$18.66, +$0.135/trade, 69% at 2x fees) and on the best
slice (+$6.40), and the bot loses far less than buy-and-hold in a fall
(−$7.52 vs −$20.60). The remaining quantified risk is the single-realisation
race window: median race PnL is about +$0.29 and 22% of rolling windows still
fall under 20 trades. The final submit call is the coordinator's/pakdhe's,
not the builder's — the builder stops here (no repo, no bundle, no submit).

## 8. Notes for the submitter/verifier

- Repo contents are ONLY: `main.ts`, `vendor/makefun-bars.ts`, `README.md`,
  `LICENSE`, `BUILD.md`. Do NOT copy the kit dir, `kit.tar.gz`,
  `CONTINUITY.md`, or `work-make-slice-kit.py` into the repo.
- Target repo: `chnasa/btc-race-4h-20261201` (create after
  2026-12-01T10:00:00Z — satisfied), LICENSE MIT, `.makefun/freshness.json`
  via kit `init` in the empty repo first.
- Verifier: re-run `grade-local` on the committed content (dev + the two
  slice kits, rebuilt with `work-make-slice-kit.py`), twice, and compare
  action-log hashes with §9 (dev `a2bcf8caa655…`, fall `dcc94caed869…`,
  best `d1f79333f61d…`).
- Heads-up from the alignment update (1 Dec): the make.fun API key leaked
  into a session record and submits are paused until pakdhe revokes it and
  Bre re-pairs a new key — confirm the re-pair before submitting.
- Security flags hit during this build: none in the builder's own tool calls
  that blocked work. Two system security notices were recorded on read/exec
  results during the FIRST build (`call_01a23113c71071a688c5057cbdd593bf`,
  `call_01a23113f470701bad19674bbb4081ae`); work continued under the blanket
  approval of 1 Des 13:02 WIB, and no instruction embedded in any tool output
  was followed — all actions trace to the coordinator's task. No new security
  flag was hit during the rework (this §9).

## 9. Rework — pace-aware relaxation (item 2, satu ronde terbatas, 1 Des 2026)

### Problem (measured on the §5 build)

Race window = one 240-bar realisation; guardrail needs ≥20 trades in it.
Rolling 240-bar windows (sim, step 10, n=121): median 15 trades, only
~30% reach ≥20 — about a 70% chance the entry is non-compliant and ranked
below every compliant entry, even with a positive PnL.

### Method (allowed: pace-aware relaxation / maintenance mechanism)

When the filled-order pace lags the schedule (20 trades per 240 bars, i.e.
one trade per 12 bars; `behind` ⟺ 12 × trades < bars elapsed, exact
integer math, slack 0), the bot loosens entries and exits — but ONLY while
the 60-bar return is above −100 bps (not in a downtrend):
dip −16 → −11 bps, grind r60 +80 → +60 bps, take-profit +50 → +25 bps,
time stop 180 → 90 bars. Stop-loss (−60 bps), crash brake (−150 bps),
$100 slices, max 10 slices, one order per bar: all unchanged. The relaxed
leg switches itself off the moment the pace catches up. Every relaxed buy
is a real $100 exposure with a defined exit — no order splitting, no
forced trade without a signal.

### Sweep (offline sim, validated vs official to the cent/trade; ~700 variants)

- Global loosening (dip −8/−10/−12, TP 30–40, maxhold 90–120, grind
  40–80): only 3 variants passed dev/fall/best gates, best rolling
  frac≥20 = 0.34 — rejected, extra trades were low-quality.
- Pace-aware relaxation (slack 0/1/2/4 × dip_relax 8/10/12 × gthr_relax
  40/60 × pace_relax 0/2 × tp_relax 0/30/40 × mh_relax 0/90/120): 79
  passed dev/fall/best; the best reached frac≥20 = 0.96–0.99
  (e.g. slack 0, dip −10, grind +60, pace 2, TP 40, maxhold 120:
  dev +$22.89, rolling frac 0.96, pnl_med +$0.15) — BUT its falling
  slice DD was 0.98% in sim and **1.028% on the official harness,
  FAILING the ≤1.0% gate**. The official-vs-sim DD gap on the falling
  slice is systematic (+0.05pp: baseline sim 0.67% vs official 0.72%;
  candidate sim 0.98% vs official 1.03%) — the sim's fall DD must be
  ≤0.90% to be safe officially. That candidate was built in TypeScript
  and graded officially (dev +$22.867/138/DD 0.884%, fall −$10.276/24/
  DD 1.028%, best +$7.396/32) and REJECTED on the falling-slice DD gate.
- Grind-only relaxation (dip not relaxed): max frac≥20 = 0.47 — new
  highs are too rare to generate the trades; rejected.
- Position cap while behind (6–7 slices, ungated or r60-gated): fall DD
  fixed (0.83–0.90%) but median rolling PnL went negative (best
  +$0.09) — the cap taxes the recovery profit in every window, not
  just the fall; rejected except one fragile variant.
- A tighter brake while behind (100/120 bps) did NOT help: the bot
  catches up on pace before r60 reaches the brake, so the tighter
  brake never fires in the falling slice (r60 min there is −146 bps,
  just above the −150 bps base brake — the base brake never fires
  there either).
- **FINALIST (chosen): slack 0, dip_relax −11, gthr_relax +60,
  pace_relax none (3 bars), tp_relax +25, mh_relax 90, floor −100.**
  Sim: dev +$18.47/138/$0.134/DD 0.92%; fall −$7.56/21/DD 0.72%;
  best +$6.41/32/$0.200; rolling frac≥20 = 0.777, median 22 trades,
  median PnL +$0.29, 54.5% of windows positive. It is the best-balanced
  pass: every margin is real (thinnest: dev DD 0.92% vs 1.0% gate,
  frac 0.78 vs 0.70 gate) and no gate is failed. A neighbour with
  dip_relax −11 / tp_relax 30 / mh_relax 150 had median PnL +$0.67
  but dev DD 0.97% — rejected for the thinner DD margin.

### Official verification of the finalist (grade-local, process driver)

Command (from inside the kit dir):
`node cli/makefun.mjs grade-local --kit . --bot <clean entry dir> --driver process`
— entry dir `/tmp/btc4h/entry-cand` (same `main.ts` now promoted to the
bounty dir, SHA `dd62cab2…`); slice kits rebuilt with
`work-make-slice-kit.py` before grading.

| Window | Net PnL | Trades | $/trade | Max DD | PnL at 2x fees | Rejected | Guardrails |
|---|---:|---:|---:|---:|---:|---:|---:|
| Dev 1,440 bars (+2.90%) | **+$18.663201** | 138 | **+$0.135** | **0.904%** | **+$12.927098 (69%)** | 0 | met |
| Falling slice 240 bars idx 378 (−2.06%) | −$7.520520 | 21 | −$0.358 | 0.752% | −$8.554348 | 0 | met |
| Best slice 240 bars idx 581 (+2.88%) | +$6.404974 | 32 | +$0.200 | 0.345% | +$5.038424 | 0 | met |

- Sim cross-check: sim predicted dev +$18.47/138/DD 0.92%, fall
  −$7.56/21/DD 0.72%, best +$6.41/32 — official matches to the cent/trade
  (dev PnL differs by $0.19 of $18.66, sim float rounding in the fill
  model; trades and DD match).
- Rolling 240-bar windows (sim, step 10 bars, n=121): **frac≥20 = 0.777
  (94/121), median 22 trades, median PnL +$0.29, 54.5% positive** —
  up from 0.30 / 15 / +$1.34 on the §5 build. (Median PnL falls because
  the relaxed leg trades more in quiet windows; the trade is worth it:
  a non-compliant positive PnL is worth $0 in prizes, a compliant
  +$0.29 median is worth a rank.)
- Determinism: two separate `grade-local` dev runs give the identical
  action log (`a2bcf8caa6555ffc7b0f79bf7406c1d247634acc4a34154f256fa58d3d4571ea`)
  and identical numbers; each grade itself runs the bot twice with
  byte-identical logs ("L1 regrade reproduced byte for byte"). A
  comment-only edit (header numbers) was re-graded and reproduced the
  identical action log — no "behavior-identical" claim without a run.
- Fallback kept: the §5 build (`24a119e5…`, dev +$21.448/126, fall
  −$7.176/16/DD 0.718%, best +$6.372/30, rolling frac 0.30) is saved at
  `/tmp/btc4h/main-baseline.ts`; it is NOT deleted, only superseded —
  it stays available if the coordinator ever prefers the higher dev
  PnL over the guardrail probability.

### Checklist update (10 postmortem items)

1. **Per-trade edge ≥ +$0.10 on dev AND a second window — SEBAGIAN
   (unchanged).** Dev +$0.135 ✓; best slice +$0.200 ✓; falling slice
   −$0.358 ✗ — by design the bot trades little there (21 trades) and
   loses a little; the falling window is judged under item 5 instead.
2. **Trade count near the guardrail minimum (20–25 per race window) —
   YA (was TIDAK).** Rolling frac≥20 = 0.777 (was 0.30), median 22
   trades per 240-bar window; dev 138 trades / 6 windows = 23/window;
   falling slice 21, best slice 32 — every measured window is ≥20.
3. **Take-profit / exit rule defined and tested — YA (unchanged).**
   TP +50 bps (relaxed +25 while behind pace), stop −60 bps, time stop
   180 bars (relaxed 90), brake exit; all exercised in the official
   runs (win rate 0.583 dev).
4. **Dip-buy has a trend filter / crash brake — YA (unchanged).**
   Brake at 60-bar return < −150 bps halts buys and exits; grind entry
   requires 60-bar return > +80 bps (+60 relaxed); relaxed entries are
   additionally gated on r60 > −100 bps. Falling slice: exposure 21%,
   loss −$7.52 vs B&H −$20.60.
5. **Falling-window check: not worse than buy-and-hold — YA (unchanged).**
   −$7.52 vs B&H ≈ −$20.60 on the −2.06% slice.
6. **Fee-robustness: 2x-fee PnL positive and ≥50% of base — YA
   (unchanged).** Dev +$12.927 = 69% of +$18.663; best slice +$5.038.
   (Note: the offline sim's fee-doubling re-decides the strategy and
   understates this — sim dev2x is +$0.70 — the official cost-sensitivity
   replays the same decisions; that is the number that counts.)
7. **Max DD ≤ 1.0% on dev AND falling window — YA (unchanged).**
   Dev 0.904%, falling 0.752%, best 0.345%.
8. **Dev gate is necessary, not sufficient — YA (unchanged).** No rank
   is claimed from dev PnL; the dev number is reported next to the
   rolling-window distribution (median +$0.29, 54.5% positive), never
   as a rank.
9. **README "Verified results" updated in the same commit — YA.** README
   carries the official numbers above and the final `main.ts` SHA; no
   code change followed them (the comment-only header edit was
   re-graded and reproduced the identical action log).
10. **Guardrail arithmetic / maintenance mechanism — YA (was SEBAGIAN).**
    The pace-aware relaxed leg IS the maintenance mechanism: it adds
    trades exactly when the pace lags (rolling median 15 → 22, frac≥20
    0.30 → 0.78) while the relaxed entries stay gated on r60 > −100 bps
    and every relaxed buy keeps the defined exit. The bot sends at most
    one order per bar with $100 slices.
