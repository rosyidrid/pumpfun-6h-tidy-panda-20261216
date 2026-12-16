import {
  runBot,
  type Batch,
  type Bot,
  type BotState,
  type OrderInput,
} from './vendor/makefun-bot.ts';

const BPS = 10_000n;
const LAMPORTS_PER_SOL = 1_000_000_000;

interface CurveState {
  vq: bigint;
  vt: bigint;
  rq: bigint;
  rt: bigint;
}

interface BotOffset {
  q: bigint;
  t: bigint;
}

interface CoinTrack {
  mint: string;
  createSlot: number;
  rec: CurveState;
  off: BotOffset;
  complete: boolean;
  peakPrice: number;
  lastTradeSlot: number;
  s0Buyers: Set<string>;
  postBuyers: Set<string>;
  seenBuyers: Set<string>;
  newBuyerSlots: number[];
  // Active position state
  entrySlot: number;
  entryPrice: number;
  entryRq: number;
  lastAddSlot: number;
  adds: number;
  bestRecPrice: number;
  bankStage: number;
  coreEntries: number;
  scoutEntries: number;
  stage: number; // 0 = scout, 1 = core probe, 2 = proved runner
  pendingMode: 'none' | 'scout' | 'core';
  gradExiting: boolean;
}

interface StrategyConfig {
  // Core organic crowd gate
  minRqSol: number;
  maxEntryRqSol: number;
  minPostBuyers: number;
  minNewBuyers60: number;
  maxS0Buyers: number;
  minAgeSlots: number;
  // Non-interfering breadth scout for 6h distinct-mint coverage
  useScout: boolean;
  scoutMinRqSol: number;
  scoutMaxRqSol: number;
  scoutMinPostBuyers: number;
  scoutMaxPostBuyers: number;
  scoutMinNewBuyers60: number;
  scoutSizeSol: number;
  scoutMaxHoldSlots: number;
  scoutSlPct: number;
  scoutTpPct: number;
  scoutMaxCount: number;
  // Cap-paced velocity-gated ladder
  capSafetyBps: bigint;
  stage1PctEq: number;
  stage2ProofMult: number;
  stage2PctEq: number;
  maxTotalPctEq: number;
  cashReservePct: number;
  ladderMinMult: number;
  ladderMaxMult: number;
  ladderMaxRqSol: number;
  ladderMinNewBuyers30: number;
  // Exits & profit harvesting
  slStage1Pct: number;
  slStage2Pct: number;
  beArmMult: number;
  beFloorMult: number;
  trailArmGain: number;
  trailPct: number;
  trailTightAtGain: number;
  trailTightPct: number;
  bank1Gain: number;
  bank1Frac: number;
  bank2Gain: number;
  bank2Frac: number;
  bank3Gain: number;
  bank3Frac: number;
  gradExitRqSol: number;
  rtHarvestRqSol: number;
  rtHarvestRatio: number;
  rtHarvestMinValRatio: number;
  sellChunks: number;
  maxHoldSlots: number;
  staleExitSlots: number;
  ddScale1: number;
  ddScale2: number;
}

const CONFIG: StrategyConfig = {
  minRqSol: 25,
  maxEntryRqSol: 60,
  minPostBuyers: 120,
  minNewBuyers60: 30,
  maxS0Buyers: 10,
  minAgeSlots: 5,

  useScout: true,
  scoutMinRqSol: 10,
  scoutMaxRqSol: 24,
  scoutMinPostBuyers: 25,
  scoutMaxPostBuyers: 95,
  scoutMinNewBuyers60: 12,
  scoutSizeSol: 0.012,
  scoutMaxHoldSlots: 35,
  scoutSlPct: 0.18,
  scoutTpPct: 0.25,
  scoutMaxCount: 28,

  capSafetyBps: 93n,
  stage1PctEq: 0.04,
  stage2ProofMult: 1.08,
  stage2PctEq: 0.94,
  maxTotalPctEq: 0.95,
  cashReservePct: 0.04,
  ladderMinMult: 0.98,
  ladderMaxMult: 1.60,
  ladderMaxRqSol: 70,
  ladderMinNewBuyers30: 19,

  slStage1Pct: 0.24,
  slStage2Pct: 0.26,
  beArmMult: 1.45,
  beFloorMult: 1.12,
  trailArmGain: 0.90,
  trailPct: 0.26,
  trailTightAtGain: 1.70,
  trailTightPct: 0.16,
  bank1Gain: 1.10,
  bank1Frac: 0.25,
  bank2Gain: 1.80,
  bank2Frac: 0.35,
  bank3Gain: 2.60,
  bank3Frac: 0.35,
  gradExitRqSol: 71,
  rtHarvestRqSol: 60,
  rtHarvestRatio: 0.90,
  rtHarvestMinValRatio: 1.25,
  sellChunks: 16,
  maxHoldSlots: 1200,
  staleExitSlots: 260,
  ddScale1: 0.28,
  ddScale2: 0.38,
};

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

function feeOf(amount: bigint, bps: bigint): bigint {
  if (amount <= 0n || bps <= 0n) return 0n;
  return ceilDiv(amount * bps, BPS);
}

/** Exact BigInt mirror of engine offsetReserves: recorded reserves shifted by bot net flow. */
function applyOffset(rec: CurveState, off: BotOffset): CurveState {
  let num = 1n;
  let den = 1n;
  if (off.t > rec.rt) {
    num = rec.rt;
    den = off.t;
  }
  if (off.q < 0n && rec.rq * den < num * -off.q) {
    num = rec.rq;
    den = -off.q;
  }
  const scale = (x: bigint): bigint => {
    if (num === den) return x;
    return x >= 0n ? (x * num) / den : -((-x * num) / den);
  };
  const q = scale(off.q);
  const t = scale(off.t);
  return {
    vq: rec.vq + q,
    rq: rec.rq + q,
    vt: rec.vt - t,
    rt: rec.rt - t,
  };
}

function quoteSellNet(
  tokens: bigint,
  s: CurveState,
  protoBps: bigint,
  creatorBps: bigint,
): bigint {
  if (tokens <= 0n || s.vt + tokens <= 0n) return 0n;
  const rawQ = (tokens * s.vq) / (s.vt + tokens);
  const cappedQ = rawQ > s.rq ? s.rq : rawQ;
  const fees = feeOf(cappedQ, protoBps) + feeOf(cappedQ, creatorBps);
  return cappedQ > fees ? cappedQ - fees : 0n;
}

function countRecentBuyers(slots: readonly number[], nowSlot: number, windowSlots: number): number {
  const cutoff = nowSlot - windowSlots;
  let count = 0;
  for (let i = slots.length - 1; i >= 0 && slots[i] >= cutoff; i--) {
    count++;
  }
  return count;
}

export function createStrategy(cfg: StrategyConfig = CONFIG): Bot {
  const coins = new Map<string, CoinTrack>();
  let peakEquitySol = 10;
  let totalScoutsFilled = 0;

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      const touched = new Set<string>();
      const protoBps = BigInt(state.hello.fees.protocol_bps_fallback);
      const creatorBps = BigInt(state.hello.fees.creator_bps_fallback);
      const maxBatchOrders = state.hello.caps.max_orders_per_batch;

      // 1. Update exact bot offset and lifecycle from resolved fills
      for (const fill of batch.fills) {
        const coin = coins.get(fill.mint);
        if (!coin) continue;
        if (fill.status !== 'filled') {
          if (fill.side === 'buy' && !state.positions.has(fill.mint)) {
            coin.pendingMode = 'none';
          }
          continue;
        }
        const quoteLam = BigInt(fill.quote_lamports);
        const feeLam = BigInt(fill.fee_lamports);
        const tok = BigInt(fill.token_amount);
        if (fill.side === 'buy') {
          const wasFlat = coin.off.t === 0n;
          coin.off.q += quoteLam - feeLam;
          coin.off.t += tok;
          if (wasFlat) {
            if (coin.pendingMode === 'scout') {
              coin.scoutEntries++;
              totalScoutsFilled++;
              coin.stage = 0;
            } else {
              coin.coreEntries++;
              coin.stage = 1;
            }
            coin.pendingMode = 'none';
            coin.entrySlot = slot;
            coin.entryPrice = Number(coin.rec.vq) / Number(coin.rec.vt);
            coin.entryRq = Number(coin.rec.rq) / LAMPORTS_PER_SOL;
            coin.bestRecPrice = coin.entryPrice;
            coin.bankStage = 0;
            coin.adds = 0;
            coin.lastAddSlot = slot;
            coin.gradExiting = false;
          }
        } else {
          if (quoteLam > 0n) {
            coin.off.q -= quoteLam + feeLam;
            coin.off.t -= tok;
          }
          if (!state.positions.has(fill.mint)) {
            coin.stage = 1;
            coin.gradExiting = false;
          }
        }
      }

      // 2. Update clean recorded curve reserves and buyer breadth from chain events
      for (const ev of batch.events) {
        if (ev.event === 'CreateEvent') {
          const rec: CurveState = {
            vq: BigInt(ev.virtual_quote_reserves),
            vt: BigInt(ev.virtual_token_reserves),
            rq: 0n,
            rt: BigInt(ev.real_token_reserves),
          };
          coins.set(ev.mint, {
            mint: ev.mint,
            createSlot: ev.slot,
            rec,
            off: { q: 0n, t: 0n },
            complete: false,
            peakPrice: Number(rec.vq) / Number(rec.vt),
            lastTradeSlot: ev.slot,
            s0Buyers: new Set(),
            postBuyers: new Set(),
            seenBuyers: new Set(),
            newBuyerSlots: [],
            entrySlot: -1,
            entryPrice: 0,
            entryRq: 0,
            lastAddSlot: -1,
            adds: 0,
            bestRecPrice: 0,
            bankStage: 0,
            coreEntries: 0,
            scoutEntries: 0,
            stage: 1,
            pendingMode: 'none',
            gradExiting: false,
          });
        } else if (ev.event === 'TradeEvent') {
          const coin = coins.get(ev.mint);
          if (!coin) continue;
          touched.add(ev.mint);
          coin.rec = {
            vq: BigInt(ev.virtual_quote_reserves),
            vt: BigInt(ev.virtual_token_reserves),
            rq: BigInt(ev.real_quote_reserves),
            rt: BigInt(ev.real_token_reserves),
          };
          const price = Number(coin.rec.vq) / Number(coin.rec.vt);
          coin.lastTradeSlot = ev.slot;
          if (price > coin.peakPrice) coin.peakPrice = price;
          if (ev.is_buy) {
            if (ev.slot === coin.createSlot) {
              coin.s0Buyers.add(ev.user);
            } else {
              coin.postBuyers.add(ev.user);
              if (!coin.seenBuyers.has(ev.user)) {
                coin.seenBuyers.add(ev.user);
                coin.newBuyerSlots.push(ev.slot);
              }
            }
          }
        } else if (ev.event === 'CompleteEvent') {
          const coin = coins.get(ev.mint);
          if (coin) coin.complete = true;
        }
      }

      const hasPending = (mint: string, side?: 'buy' | 'sell'): boolean => {
        for (const p of state.pending.values()) {
          if (p.order.mint === mint && (side === undefined || p.order.side === side)) {
            return true;
          }
        }
        return false;
      };

      const safeMaxBuy = (coin: CoinTrack): bigint => {
        if (coin.complete) return 0n;
        const eff = applyOffset(coin.rec, coin.off);
        if (eff.rt <= 0n) return 0n;
        const capBps = BigInt(state.hello.caps.max_order_bps_of_real_reserve);
        const useBps = cfg.capSafetyBps < capBps ? cfg.capSafetyBps : capBps;
        return (eff.rq * useBps) / BPS;
      };

      // 3. Compute exact mark-to-market equity and drawdown risk scaling
      const txFee = state.txFeeLamports();
      let equityLam = state.cash;
      let totalCostLam = 0n;
      const sortedPositions = [...state.positions.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

      for (const [mint, pos] of sortedPositions) {
        totalCostLam += pos.cost_lamports;
        const coin = coins.get(mint);
        if (!coin) continue;
        const liq = quoteSellNet(pos.token_amount, applyOffset(coin.rec, coin.off), protoBps, creatorBps);
        if (liq > txFee) equityLam += liq - txFee;
      }

      const equitySol = Number(equityLam) / LAMPORTS_PER_SOL;
      if (equitySol > peakEquitySol) peakEquitySol = equitySol;
      const ddNow = peakEquitySol > 0 ? (peakEquitySol - equitySol) / peakEquitySol : 0;
      const riskScale = ddNow > cfg.ddScale2 ? 0.50 : ddNow > cfg.ddScale1 ? 0.75 : 1.0;

      const orders: OrderInput[] = [];
      const cashFloor = BigInt(Math.floor(equitySol * cfg.cashReservePct * LAMPORTS_PER_SOL));
      let freeCash = state.freeCashLamports();
      let openSlots = state.hello.caps.max_open_positions - state.committedPositionCount();

      const emitSell = (mint: string, totalTok: bigint, slipBps: number, chunks: number): void => {
        const room = maxBatchOrders - orders.length;
        if (room <= 0 || totalTok <= 0n) return;
        const k = Math.max(1, Math.min(chunks, room));
        let rem = totalTok;
        for (let i = 0; i < k && rem > 0n; i++) {
          if (freeCash < txFee) break;
          const piece = i === k - 1 ? rem : totalTok / BigInt(k);
          if (piece <= 0n) continue;
          orders.push({ side: 'sell', mint, token_amount: piece, max_slippage_bps: slipBps });
          freeCash -= txFee;
          rem -= piece;
        }
      };

      const passesCoreGate = (coin: CoinTrack, rqSol: number): boolean => {
        if (rqSol < cfg.minRqSol || rqSol > cfg.maxEntryRqSol) return false;
        if (coin.s0Buyers.size > cfg.maxS0Buyers) return false;
        if (slot - coin.createSlot < cfg.minAgeSlots) return false;
        if (coin.postBuyers.size < cfg.minPostBuyers) return false;
        return countRecentBuyers(coin.newBuyerSlots, slot, 60) >= cfg.minNewBuyers60;
      };

      // 4. Manage open positions (exits, harvests, velocity-gated adds)
      for (const [mint, pos] of sortedPositions) {
        const coin = coins.get(mint);
        if (!coin || coin.complete || hasPending(mint, 'sell')) continue;

        const eff = applyOffset(coin.rec, coin.off);
        const recRqSol = Number(coin.rec.rq) / LAMPORTS_PER_SOL;
        const recPrice = Number(coin.rec.vq) / Number(coin.rec.vt);
        if (recPrice > coin.bestRecPrice) coin.bestRecPrice = recPrice;

        const recMult = coin.entryPrice > 0 ? recPrice / coin.entryPrice : 1;
        const bestMult = coin.entryPrice > 0 ? coin.bestRecPrice / coin.entryPrice : 1;
        const liq = quoteSellNet(pos.token_amount, eff, protoBps, creatorBps);
        const valRatio = pos.cost_lamports > 0n ? Number(liq) / Number(pos.cost_lamports) : 1;

        // Promote a live scout if it organically reaches the core crowd gate
        if (coin.stage === 0 && coin.coreEntries === 0 && passesCoreGate(coin, recRqSol)) {
          coin.stage = 1;
          coin.coreEntries++;
          coin.entrySlot = slot;
          coin.entryPrice = recPrice;
          coin.entryRq = recRqSol;
          coin.bestRecPrice = recPrice;
          coin.bankStage = 0;
          coin.gradExiting = false;
        }
        if (coin.stage === 1 && recMult >= cfg.stage2ProofMult) {
          coin.stage = 2;
        }

        const holdSlots = slot - coin.entrySlot;
        const staleSlots = slot - coin.lastTradeSlot;

        // Scout positions exit quickly to keep slots free and complete clean round trips
        if (coin.stage === 0) {
          if (
            recMult <= 1 - cfg.scoutSlPct ||
            recMult >= 1 + cfg.scoutTpPct ||
            holdSlots >= cfg.scoutMaxHoldSlots
          ) {
            emitSell(mint, pos.token_amount, 10_000, 1);
          }
          continue;
        }

        // Pre-migration wall chunked exit (2-batch TWAP when inventory >> remaining real tokens)
        if (coin.gradExiting || (cfg.gradExitRqSol > 0 && recRqSol >= cfg.gradExitRqSol)) {
          if (!coin.gradExiting && coin.off.t > coin.rec.rt * 2n && recRqSol < 77) {
            coin.gradExiting = true;
            emitSell(mint, pos.token_amount / 2n, 10_000, cfg.sellChunks);
          } else {
            emitSell(mint, pos.token_amount, 10_000, cfg.sellChunks);
          }
          continue;
        }

        // Proactive reserve-boundary inventory harvest as bot offset approaches remaining real tokens
        if (
          cfg.rtHarvestRqSol > 0 &&
          recRqSol >= cfg.rtHarvestRqSol &&
          Number(coin.off.t) > Number(coin.rec.rt) * cfg.rtHarvestRatio &&
          valRatio >= cfg.rtHarvestMinValRatio &&
          !hasPending(mint, 'buy')
        ) {
          const thresh = BigInt(Math.floor(Number(coin.rec.rt) * cfg.rtHarvestRatio));
          const excess = coin.off.t - thresh;
          const sellAmt = excess < pos.token_amount ? excess : pos.token_amount;
          if (sellAmt > pos.token_amount / 8n) {
            emitSell(mint, sellAmt, 5000, cfg.sellChunks);
            continue;
          }
        }

        // Core protective and trailing exits
        let exitAll = false;
        const slPct = coin.stage >= 2 ? cfg.slStage2Pct : cfg.slStage1Pct;
        if (recMult <= 1 - slPct) exitAll = true;
        if (cfg.beArmMult > 0 && bestMult >= cfg.beArmMult && recMult <= cfg.beFloorMult) {
          exitAll = true;
        }
        const bestGain = bestMult - 1;
        if (bestGain >= cfg.trailArmGain) {
          const trPct = bestGain >= cfg.trailTightAtGain ? cfg.trailTightPct : cfg.trailPct;
          if (recPrice <= coin.bestRecPrice * (1 - trPct)) exitAll = true;
        }
        if (holdSlots >= cfg.maxHoldSlots && !(recRqSol >= 65 && valRatio > 1.05)) {
          exitAll = true;
        }
        if (staleSlots >= cfg.staleExitSlots && valRatio < 1.20) {
          exitAll = true;
        }

        if (exitAll) {
          const chunks = coin.off.t > coin.rec.rt ? cfg.sellChunks : 1;
          emitSell(mint, pos.token_amount, 10_000, chunks);
          continue;
        }

        // Staged partial profit banks
        let bankFrac = 0;
        let nextStage = 0;
        if (coin.bankStage === 0 && cfg.bank1Frac > 0 && recMult >= 1 + cfg.bank1Gain) {
          nextStage = 1;
          bankFrac = cfg.bank1Frac;
        } else if (coin.bankStage === 1 && cfg.bank2Frac > 0 && recMult >= 1 + cfg.bank2Gain) {
          nextStage = 2;
          bankFrac = cfg.bank2Frac;
        } else if (coin.bankStage === 2 && cfg.bank3Frac > 0 && recMult >= 1 + cfg.bank3Gain) {
          nextStage = 3;
          bankFrac = cfg.bank3Frac;
        }
        if (nextStage > 0 && !hasPending(mint, 'buy')) {
          const sellTok = (pos.token_amount * BigInt(Math.round(bankFrac * 1000))) / 1000n;
          if (sellTok > 0n) {
            const chunks = coin.off.t > coin.rec.rt ? cfg.sellChunks : 1;
            emitSell(mint, sellTok, 5000, chunks);
            coin.bankStage = nextStage;
            continue;
          }
        }

        // Velocity-gated cap-paced pyramid adds
        const posCapPct = coin.stage === 2 ? cfg.stage2PctEq : cfg.stage1PctEq;
        if (
          slot >= coin.lastAddSlot + 1 &&
          recRqSol <= cfg.ladderMaxRqSol &&
          recMult >= cfg.ladderMinMult &&
          recMult <= cfg.ladderMaxMult &&
          countRecentBuyers(coin.newBuyerSlots, slot, 30) >= cfg.ladderMinNewBuyers30
        ) {
          const maxPosLam = BigInt(Math.floor(equitySol * posCapPct * riskScale * LAMPORTS_PER_SOL));
          const maxTotLam = BigInt(Math.floor(equitySol * cfg.maxTotalPctEq * riskScale * LAMPORTS_PER_SOL));
          let pendingBuyLam = 0n;
          for (const p of state.pending.values()) {
            if (p.order.mint === mint && p.order.side === 'buy') {
              pendingBuyLam += BigInt(p.order.quote_lamports);
            }
          }
          let amt = safeMaxBuy(coin);
          const posRoom = maxPosLam - pos.cost_lamports - pendingBuyLam;
          const totRoom = maxTotLam - totalCostLam - pendingBuyLam;
          if (posRoom < amt) amt = posRoom;
          if (totRoom < amt) amt = totRoom;
          const spendable = freeCash - cashFloor - txFee;
          if (spendable < amt) amt = spendable;

          if (amt >= 20_000_000n && orders.length < maxBatchOrders) {
            orders.push({ side: 'buy', mint, quote_lamports: amt, max_slippage_bps: 1800 });
            freeCash -= amt + txFee;
            totalCostLam += amt;
            coin.adds++;
            coin.lastAddSlot = slot;
          }
        }
      }

      // 5. Evaluate new entries (Core first, then non-interfering Scout when >= 3 slots remain)
      if (openSlots > 0 && orders.length < maxBatchOrders) {
        const sortedTouched = [...touched].sort();
        const maxTotLam = BigInt(Math.floor(equitySol * cfg.maxTotalPctEq * riskScale * LAMPORTS_PER_SOL));

        for (const mint of sortedTouched) {
          if (openSlots <= 0 || orders.length >= maxBatchOrders) break;
          if (state.positions.has(mint) || hasPending(mint)) continue;
          const coin = coins.get(mint);
          if (!coin || coin.complete || coin.coreEntries >= 1) continue;

          const rqSol = Number(coin.rec.rq) / LAMPORTS_PER_SOL;
          if (!passesCoreGate(coin, rqSol)) continue;

          let amt = safeMaxBuy(coin);
          const initCap = BigInt(Math.floor(equitySol * cfg.stage1PctEq * riskScale * LAMPORTS_PER_SOL));
          const totRoom = maxTotLam - totalCostLam;
          if (initCap < amt) amt = initCap;
          if (totRoom < amt) amt = totRoom;
          const spendable = freeCash - cashFloor - txFee;
          if (spendable < amt) amt = spendable;
          if (amt < 15_000_000n) continue;

          coin.pendingMode = 'core';
          orders.push({ side: 'buy', mint, quote_lamports: amt, max_slippage_bps: 2500 });
          freeCash -= amt + txFee;
          totalCostLam += amt;
          openSlots--;
        }

        if (cfg.useScout && openSlots >= 3 && totalScoutsFilled < cfg.scoutMaxCount) {
          for (const mint of sortedTouched) {
            if (openSlots < 3 || orders.length >= maxBatchOrders) break;
            if (state.positions.has(mint) || hasPending(mint)) continue;
            const coin = coins.get(mint);
            if (!coin || coin.complete || coin.coreEntries >= 1 || coin.scoutEntries >= 1) continue;

            const rqSol = Number(coin.rec.rq) / LAMPORTS_PER_SOL;
            if (rqSol < cfg.scoutMinRqSol || rqSol > cfg.scoutMaxRqSol) continue;
            if (coin.s0Buyers.size > cfg.maxS0Buyers || slot - coin.createSlot < cfg.minAgeSlots) continue;
            if (coin.postBuyers.size < cfg.scoutMinPostBuyers || coin.postBuyers.size > cfg.scoutMaxPostBuyers) continue;
            if (countRecentBuyers(coin.newBuyerSlots, slot, 60) < cfg.scoutMinNewBuyers60) continue;

            let amt = BigInt(Math.floor(cfg.scoutSizeSol * LAMPORTS_PER_SOL));
            const cap = safeMaxBuy(coin);
            if (cap < amt) amt = cap;
            const spendable = freeCash - cashFloor - txFee;
            if (spendable < amt) amt = spendable;
            if (amt < 11_000_000n) continue;

            coin.pendingMode = 'scout';
            orders.push({ side: 'buy', mint, quote_lamports: amt, max_slippage_bps: 2500 });
            freeCash -= amt + txFee;
            totalCostLam += amt;
            openSlots--;
          }
        }
      }

      return orders;
    },
  };
}

runBot(createStrategy());
