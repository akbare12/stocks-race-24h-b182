import { runBars } from './vendor/makefun-bars.ts';

// Always-long basket: staged entry from bar 28, pacer flips on SPYX, full exit from bar 1310.
const ENTRY_BAR = 28;
const EXIT_BAR = 1310;
const PACER_START = 120;
const PACER_END = 1226;
const FLIP_EVERY = 45;
const CHUNKS_PER_SYMBOL = 4;
const SPLIT: ReadonlyArray<readonly [string, bigint]> = [
  ['TSLAX', 34n],
  ['NVDAX', 29n],
  ['QQQX', 25n],
  ['SPYX', 12n],
];
const ENTRY_QUEUE: string[] = [];
for (let round = 0; round < CHUNKS_PER_SYMBOL; round++) {
  for (const [symbol] of SPLIT) ENTRY_QUEUE.push(symbol);
}
const EXIT_ORDER = SPLIT.map(([symbol]) => symbol);

let filledTrades = 0;
let queueIdx = 0;
let exitIdx = 0;
let orderSeq = 0;
let initialEquity = 0n;
let pendingId = '';
let pendingKind = '';
let pendingScheduledBar = 0;
let nextFlipBar = PACER_START;
let flipBuy = true;

function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.seq - state.warmupBars;
    if (initialEquity === 0n) initialEquity = state.equity;

    for (const fill of batch.fills) {
      if (fill.status === 'filled') filledTrades++;
      if (pendingId !== '' && fill.client_id === pendingId) {
        if (fill.status === 'filled') {
          if (pendingKind === 'entry') queueIdx++;
          if (pendingKind === 'exit') exitIdx++;
          if (pendingKind === 'pacer') {
            flipBuy = !flipBuy;
            nextFlipBar = Math.max(pendingScheduledBar + FLIP_EVERY, bar + FLIP_EVERY);
          }
        }
        pendingId = '';
        pendingKind = '';
      }
    }

    if (state.warmingUp || bar < 0) return [];
    if (pendingId !== '') return [];

    const unit = 10n ** BigInt(state.hello.capital.quote_scale);
    const fullBudget = 768n * unit;
    const scaleBps = initialEquity >= 1000n * unit ? 10000n : (initialEquity * 10000n) / (1000n * unit);
    const dollars = (n: bigint): bigint => (n * unit * scaleBps) / 10000n;
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const nextId = (): string => `b182-${++orderSeq}`;

    // Exit: one symbol per bar, always the full held quantity.
    if (bar >= EXIT_BAR) {
      while (exitIdx < EXIT_ORDER.length) {
        const symbol = EXIT_ORDER[exitIdx] as string;
        const qty = state.positions.get(symbol)?.qty ?? 0n;
        if (qty === 0n || state.value(symbol, qty) < minNotional) {
          exitIdx++;
          continue;
        }
        pendingId = nextId();
        pendingKind = 'exit';
        pendingScheduledBar = bar;
        return [{ side: 'sell', symbol, qty, max_slippage_bps: 120, client_id: pendingId }];
      }
      return [];
    }

    // Staged entry: exactly one chunk per bar, retried until its fill confirms.
    if (bar >= ENTRY_BAR && queueIdx < ENTRY_QUEUE.length) {
      const symbol = ENTRY_QUEUE[queueIdx] as string;
      if (state.close(symbol) === null) return [];
      const weight = (SPLIT.find(([s]) => s === symbol) as readonly [string, bigint])[1];
      const chunk = (((fullBudget * scaleBps) / 10000n) * weight) / 100n / BigInt(CHUNKS_PER_SYMBOL);
      const cashRoom = state.cash - dollars(42n);
      const amount = minBig(chunk, minBig(state.weightRoom(symbol), cashRoom));
      if (amount < minNotional) {
        queueIdx++;
        return [];
      }
      pendingId = nextId();
      pendingKind = 'entry';
      pendingScheduledBar = bar;
      return [{ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: 60, client_id: pendingId }];
    }

    // Pacer: $6 SPYX flips every 45 bars from bar 120 to bar 1226, cash floor $16.
    // Stop flipping once 36 trades have filled; the basket then rides untouched to exit.
    if (bar >= nextFlipBar && bar <= PACER_END && filledTrades < 36) {
      const symbol = 'SPYX';
      if (state.close(symbol) === null) return [];
      let amount = dollars(6n);
      if (amount < minNotional) amount = (minNotional * 11n) / 10n;
      if (flipBuy) {
        const capped = minBig(amount, minBig(state.weightRoom(symbol), state.cash - dollars(16n)));
        if (capped < minNotional) {
          flipBuy = false;
          nextFlipBar = bar + FLIP_EVERY;
          return [];
        }
        pendingId = nextId();
        pendingKind = 'pacer';
        pendingScheduledBar = nextFlipBar;
        return [{ side: 'buy', symbol, notional_quote_units: capped, max_slippage_bps: 60, client_id: pendingId }];
      }
      const held = state.positions.get(symbol)?.qty ?? 0n;
      const close = state.close(symbol) as bigint;
      const info = state.symbols.get(symbol);
      if (held === 0n || info === undefined || close === 0n) {
        flipBuy = true;
        nextFlipBar = bar + FLIP_EVERY;
        return [];
      }
      const qtyForAmount =
        (amount * 10n ** BigInt(info.qty_scale + info.price_scale)) /
        (close * 10n ** BigInt(state.hello.capital.quote_scale));
      const qty = minBig(held, qtyForAmount);
      if (qty === 0n || state.value(symbol, qty) < minNotional) {
        flipBuy = true;
        nextFlipBar = bar + FLIP_EVERY;
        return [];
      }
      pendingId = nextId();
      pendingKind = 'pacer';
      pendingScheduledBar = nextFlipBar;
      return [{ side: 'sell', symbol, qty, max_slippage_bps: 120, client_id: pendingId }];
    }

    return [];
  },
});
