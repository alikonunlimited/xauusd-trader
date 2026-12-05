'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// PROVEN SETUPS (2026-12-05) — the bot now trades ONLY setups that held up on 4 years of gold,
// on both the tuning data and data they never saw (Commander strategy lab: lab\lab.js, lab3\lab3.js).
//   donchian20  daily close beyond the prior 20-day high/low → follow.        stop 2 × daily ATR      (+0.16R / +0.12R, ~0.7/week)
//   insideday   yesterday was an inside day; 15m close beyond its range.      stop = other side       (+0.21R / +0.24R, ~0.6/week)
//   cci4h       4h CCI(20) crosses above +100 → buy, below −100 → sell.       stop 1.5 × 4h ATR       (+0.20R / +0.16R, ~1.6/week)
// All: target 2.5 × risk, flat by Friday 20:00 UTC, signals only from CLOSED candles.
// Candles come from Yahoo GC=F (same feed as the bot's live price).
// ─────────────────────────────────────────────────────────────────────────────
const fetch = (...a) => require('node-fetch')(...a); // loaded only when candles are fetched
const H = 3600e3, DAY = 24 * H;

const RULES = {
  donchian20: { name: '20-day breakout', rr: 2.5, maxHours: 480, actWithinMs: 6 * H },
  insideday:  { name: 'Inside-day breakout', rr: 2.5, maxHours: 48 },
  cci4h:      { name: 'CCI momentum 4h', rr: 2.5, maxHours: 72, actWithinMs: 1 * H },
};

// ---------- indicators (value[i] uses only bars 0..i) ----------
function atr(a, p = 14) { let v = null; return a.map((c, i) => { const pc = i ? a[i - 1].c : c.o; const tr = Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc)); v = v == null ? tr : i < p ? (v * i + tr) / (i + 1) : (v * (p - 1) + tr) / p; return v; }); }
function cci(a, p = 20) { const x = a.map(c => (c.h + c.l + c.c) / 3); return x.map((v, i) => { if (i < p - 1) return null; let m = 0; for (let k = 0; k < p; k++) m += x[i - k]; m /= p; let md = 0; for (let k = 0; k < p; k++) md += Math.abs(x[i - k] - m); md /= p; return md ? (v - m) / (0.015 * md) : 0; }); }

// ---------- candles ----------
async function yahoo(interval, range) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=${interval}&range=${range}`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, timeout: 10000 });
  if (!r.ok) throw new Error(`Yahoo ${interval} HTTP ${r.status}`);
  const d = await r.json(), res = d?.chart?.result?.[0], q = res?.indicators?.quote?.[0];
  if (!res || !q) throw new Error(`Yahoo ${interval}: no data`);
  const out = [];
  res.timestamp.forEach((t, i) => { const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i]; if ([o, h, l, c].every(v => v != null && v > 0)) out.push({ t: t * 1000, o, h, l, c }); });
  return out;
}
// keep only candles that have CLOSED by `now`
const closedOnly = (a, ms, now) => a.filter(c => c.t + ms <= now);
function toH4(h1) { const m = new Map(); for (const c of h1) { const k = Math.floor(c.t / (4 * H)) * 4 * H; const b = m.get(k); if (!b) m.set(k, { t: k, o: c.o, h: c.h, l: c.l, c: c.c, n: 1 }); else { b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.c = c.c; b.n++; } } return [...m.values()].sort((x, y) => x.t - y.t); }

let cache = { at: 0, data: null, error: null };
async function getCandles(now = Date.now(), maxAgeMs = 5 * 60e3) {
  if (cache.data && now - cache.at < maxAgeMs) return cache.data;
  try {
    const [d1, h1, m15] = await Promise.all([yahoo('1d', '6mo'), yahoo('60m', '60d'), yahoo('15m', '5d')]);
    cache = { at: now, data: { D: d1, H1: h1, M15: m15 }, error: null };
  } catch (e) { cache.error = e.message; if (!cache.data) throw e; }
  return cache.data;
}

// ---------- signals ----------
// Returns candidate entries: [{ rule, dir:'buy'|'sell', key, stop | stopDist, why }]
function findSignals({ D, H1, M15 }, now = Date.now()) {
  const out = [];
  const d = closedOnly(D, DAY, now), h4 = toH4(closedOnly(H1, H, now)).filter(b => b.t + 4 * H <= now && b.n >= 3), m15 = closedOnly(M15, 15 * 60e3, now);
  // 1) 20-day breakout — act only in the first hours after the signal day closed
  if (d.length >= 22) {
    const j = d.length - 1, w = d.slice(j - 20, j), hi = Math.max(...w.map(c => c.h)), lo = Math.min(...w.map(c => c.l)), a = atr(d)[j];
    const closedAt = d[j].t + DAY;
    if (now - closedAt < RULES.donchian20.actWithinMs) {
      if (d[j].c > hi) out.push({ rule: 'donchian20', dir: 'buy', key: 'don-' + d[j].t, stopDist: 2 * a, why: `daily close ${d[j].c.toFixed(2)} > 20-day high ${hi.toFixed(2)}` });
      else if (d[j].c < lo) out.push({ rule: 'donchian20', dir: 'sell', key: 'don-' + d[j].t, stopDist: 2 * a, why: `daily close ${d[j].c.toFixed(2)} < 20-day low ${lo.toFixed(2)}` });
    }
  }
  // 2) inside-day breakout — yesterday inside the day before; first 15m close beyond it today (01:00–20:00 UTC)
  if (d.length >= 2 && m15.length) {
    const y = d[d.length - 1], yy = d[d.length - 2], last = m15[m15.length - 1], hr = new Date(last.t).getUTCHours();
    const today = m15.filter(c => c.t >= y.t + DAY);
    if (y.h < yy.h && y.l > yy.l && today.length && hr >= 1 && hr < 20 && now - (last.t + 15 * 60e3) < 15 * 60e3) {
      const first = today.find(c => c.c > y.h || c.c < y.l);
      if (first === last) {
        if (last.c > y.h) out.push({ rule: 'insideday', dir: 'buy', key: 'id-' + y.t, stop: y.l, why: `15m close ${last.c.toFixed(2)} above inside day high ${y.h.toFixed(2)}` });
        else out.push({ rule: 'insideday', dir: 'sell', key: 'id-' + y.t, stop: y.h, why: `15m close ${last.c.toFixed(2)} below inside day low ${y.l.toFixed(2)}` });
      }
    }
  }
  // 3) CCI momentum on 4h — act only within the hour after the 4h candle closed
  if (h4.length >= 25) {
    const c = cci(h4), a = atr(h4), j = h4.length - 1;
    if (c[j - 1] != null && now - (h4[j].t + 4 * H) < RULES.cci4h.actWithinMs) {
      if (c[j - 1] <= 100 && c[j] > 100) out.push({ rule: 'cci4h', dir: 'buy', key: 'cci-' + h4[j].t, stopDist: 1.5 * a[j], why: `4h CCI crossed above +100 (${c[j].toFixed(0)})` });
      else if (c[j - 1] >= -100 && c[j] < -100) out.push({ rule: 'cci4h', dir: 'sell', key: 'cci-' + h4[j].t, stopDist: 1.5 * a[j], why: `4h CCI crossed below −100 (${c[j].toFixed(0)})` });
    }
  }
  return out;
}

// ---------- turn a signal into an order (fixed $ risk, caps) ----------
const CFG = () => ({
  riskPerTrade: parseFloat(process.env.RISK_PER_TRADE || 50),       // $ lost if the stop is hit
  maxOpen: parseInt(process.env.MAX_OPEN_TRADES || 2),
  maxPerDay: parseInt(process.env.MAX_TRADES_PER_DAY || 3),
  maxRiskMultiple: 3,                                               // skip if the smallest lot (0.01) would risk > 3× riskPerTrade
});
function plan(sig, price, ctx) {
  const cfg = CFG(), R = RULES[sig.rule];
  if (ctx.priceSource === 'simulated') return { skip: 'price feed down (simulated price) — no new trades' };
  { const d = new Date(ctx.now || Date.now()), dow = d.getUTCDay(), hr = d.getUTCHours();
    if ((dow === 5 && hr >= 19) || dow === 6 || (dow === 0 && hr < 23)) return { skip: 'too close to the weekend close (funded rule: flat by Friday 20:00 UTC)' }; }
  if (ctx.openTrades.length >= cfg.maxOpen) return { skip: `already ${ctx.openTrades.length} open (max ${cfg.maxOpen})` };
  if (ctx.openTrades.some(t => t.rule === sig.rule)) return { skip: `a ${R.name} trade is already open` };
  if (ctx.takenKeys.has(sig.key)) return { skip: 'already traded this signal' };
  if (ctx.entriesToday >= cfg.maxPerDay) return { skip: `daily cap reached (${cfg.maxPerDay} trades)` };
  const dist = sig.stopDist != null ? sig.stopDist : sig.dir === 'buy' ? price - sig.stop : sig.stop - price;
  if (!(dist > 0)) return { skip: 'price already beyond the stop' };
  const lots = Math.max(0.01, Math.floor(cfg.riskPerTrade / (dist * 100) * 100) / 100);
  if (lots * dist * 100 > cfg.maxRiskMultiple * cfg.riskPerTrade) return { skip: `stop too wide ($${dist.toFixed(2)}) for the risk limit` };
  const sl = sig.dir === 'buy' ? price - dist : price + dist, tp = sig.dir === 'buy' ? price + R.rr * dist : price - R.rr * dist;
  return { order: { action: sig.dir, tradeType: sig.rule, rule: sig.rule, signalKey: sig.key, tp: +tp.toFixed(2), sl: +sl.toFixed(2), lots, confidence: 1, reason: `[${R.name.toUpperCase()}] ${sig.why} | risk $${(lots * dist * 100).toFixed(0)} · target ${R.rr}R #key=${sig.key}`, conditions: [sig.rule], expiresAt: Date.now() + R.maxHours * H } };
}
// funded rule: flat by Friday 20:00 UTC; also close a trade when its holding time runs out
function mustClose(trade, now = Date.now()) { const d = new Date(now); if (d.getUTCDay() === 5 && d.getUTCHours() >= 20) return 'FridayClose'; if (d.getUTCDay() === 6) return 'FridayClose'; if (trade.expiresAt && now >= trade.expiresAt) return 'TimeExit'; return null; }

module.exports = { RULES, findSignals, plan, mustClose, getCandles, toH4, atr, cci, _cache: () => cache };
