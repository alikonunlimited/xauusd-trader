'use strict';

// â”€â”€ SELF-LEARNING PERFORMANCE TRACKER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// UPGRADE: Extended memory â€” tracks conditions by: win/loss, totalPL (not just count),
// combo tracking (condition pairs that fire together), hour/dow/priceZone patterns,
// and a rolling 200-trade window instead of 20.
const performance = {
  conditions: {
    rsi_oversold_bull:    { wins: 0, losses: 0, totalPL: 0 },
    rsi_overbought_bear:  { wins: 0, losses: 0, totalPL: 0 },
    stoch_oversold_bull:  { wins: 0, losses: 0, totalPL: 0 },
    stoch_overbought_bear:{ wins: 0, losses: 0, totalPL: 0 },
    macd_bull:            { wins: 0, losses: 0, totalPL: 0 },
    macd_bear:            { wins: 0, losses: 0, totalPL: 0 },
    ema_bull_align:       { wins: 0, losses: 0, totalPL: 0 },
    ema_bear_align:       { wins: 0, losses: 0, totalPL: 0 },
    momentum_up:          { wins: 0, losses: 0, totalPL: 0 },
    momentum_down:        { wins: 0, losses: 0, totalPL: 0 },
    best_hour:            { wins: 0, losses: 0, totalPL: 0 },
    worst_hour:           { wins: 0, losses: 0, totalPL: 0 },
    near_support:         { wins: 0, losses: 0, totalPL: 0 },
    near_resistance:      { wins: 0, losses: 0, totalPL: 0 },
    high_volume:          { wins: 0, losses: 0, totalPL: 0 },
    low_volume:           { wins: 0, losses: 0, totalPL: 0 },
    htf_confirmed:        { wins: 0, losses: 0, totalPL: 0 },
    htf_conflicted:       { wins: 0, losses: 0, totalPL: 0 },
    fvg_bullish:          { wins: 0, losses: 0, totalPL: 0 },
    fvg_bearish:          { wins: 0, losses: 0, totalPL: 0 },
    volume_confirming:    { wins: 0, losses: 0, totalPL: 0 },
    volume_diverging:     { wins: 0, losses: 0, totalPL: 0 },
    htf_sr_support:       { wins: 0, losses: 0, totalPL: 0 },
    htf_sr_resistance:    { wins: 0, losses: 0, totalPL: 0 },
    bos_bull:             { wins: 0, losses: 0, totalPL: 0 },
    bos_bear:             { wins: 0, losses: 0, totalPL: 0 },
    liquidity_sweep_bull: { wins: 0, losses: 0, totalPL: 0 },
    liquidity_sweep_bear: { wins: 0, losses: 0, totalPL: 0 },
    fvg_reaction_bull:    { wins: 0, losses: 0, totalPL: 0 },
    fvg_reaction_bear:    { wins: 0, losses: 0, totalPL: 0 },
    mtf_aligned_bull:     { wins: 0, losses: 0, totalPL: 0 },
    mtf_aligned_bear:     { wins: 0, losses: 0, totalPL: 0 },
    premium_zone:         { wins: 0, losses: 0, totalPL: 0 },
    discount_zone:        { wins: 0, losses: 0, totalPL: 0 },
    bias_bull:            { wins: 0, losses: 0, totalPL: 0 },
    bias_bear:            { wins: 0, losses: 0, totalPL: 0 },
    news_caution:         { wins: 0, losses: 0, totalPL: 0 },
    dxy_bull:             { wins: 0, losses: 0, totalPL: 0 },
    dxy_bear:             { wins: 0, losses: 0, totalPL: 0 },
    high_volatility:      { wins: 0, losses: 0, totalPL: 0 },
    low_volatility:       { wins: 0, losses: 0, totalPL: 0 },
  },
  byType: {
    scalp_buy:    { wins: 0, losses: 0, totalPL: 0 },
    scalp_sell:   { wins: 0, losses: 0, totalPL: 0 },
    intraday_buy: { wins: 0, losses: 0, totalPL: 0 },
    intraday_sell:{ wins: 0, losses: 0, totalPL: 0 },
    day_buy:      { wins: 0, losses: 0, totalPL: 0 },
    day_sell:     { wins: 0, losses: 0, totalPL: 0 },
    swing_buy:    { wins: 0, losses: 0, totalPL: 0 },
    swing_sell:   { wins: 0, losses: 0, totalPL: 0 },
  },
  // Extended: hourly performance map (key = UTC hour 0-23)
  byHour: Object.fromEntries(Array.from({length:24},(_,i)=>[i,{wins:0,losses:0,totalPL:0}])),
  // Extended: day-of-week performance (0=Sun..6=Sat)
  byDOW:  Object.fromEntries(Array.from({length:7},(_,i)=>[i,{wins:0,losses:0,totalPL:0}])),
  // Extended: price zone performance (rounded to nearest 25)
  byPriceZone: {},
  // Extended: condition combo tracking (top pairs that fire together)
  combos: {},
  // Rolling 200-trade window (up from 20)
  recentTrades:         [],
  totalTrades:          0,
  consecutiveLosses:    0,
  maxConsecutiveLosses: 0,
  // ATR memory for adaptive TP/SL
  atrHistory:           [],
  // Market context cache
  marketContext:        { dxyBull: null, newsWarning: false, newsEvents: [], lastUpdated: null },
};

function recordOutcome(trade) {
  const { type, tradeType, pl, isWin, conditions, openTime } = trade;
  const key = `${tradeType}_${type}`;

  // â”€â”€ byType (with PL weighting) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (performance.byType[key]) {
    if (isWin) performance.byType[key].wins++;
    else        performance.byType[key].losses++;
    performance.byType[key].totalPL += pl;
  }

  // â”€â”€ conditions (with PL weighting) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (conditions) {
    conditions.forEach(c => {
      if (performance.conditions[c]) {
        if (isWin) performance.conditions[c].wins++;
        else        performance.conditions[c].losses++;
        performance.conditions[c].totalPL = (performance.conditions[c].totalPL || 0) + pl;
      }
    });

    // â”€â”€ Combo tracking (condition pairs that fire together) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Tracks which combinations of 2 conditions have best win rates
    for (let i = 0; i < conditions.length; i++) {
      for (let j = i + 1; j < conditions.length; j++) {
        const comboKey = [conditions[i], conditions[j]].sort().join('+');
        if (!performance.combos[comboKey]) performance.combos[comboKey] = { wins: 0, losses: 0, totalPL: 0 };
        if (isWin) performance.combos[comboKey].wins++;
        else        performance.combos[comboKey].losses++;
        performance.combos[comboKey].totalPL += pl;
      }
    }
  }

  // â”€â”€ Hourly performance â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const hour = openTime ? new Date(openTime).getUTCHours() : new Date().getUTCHours();
  if (performance.byHour[hour]) {
    if (isWin) performance.byHour[hour].wins++;
    else        performance.byHour[hour].losses++;
    performance.byHour[hour].totalPL += pl;
  }

  // â”€â”€ Day-of-week performance â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const dow = openTime ? new Date(openTime).getUTCDay() : new Date().getUTCDay();
  if (performance.byDOW[dow]) {
    if (isWin) performance.byDOW[dow].wins++;
    else        performance.byDOW[dow].losses++;
    performance.byDOW[dow].totalPL += pl;
  }

  // â”€â”€ Price zone performance (rounded to nearest 25) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (trade.entry) {
    const zone = Math.round(trade.entry / 25) * 25;
    if (!performance.byPriceZone[zone]) performance.byPriceZone[zone] = { wins: 0, losses: 0, totalPL: 0 };
    if (isWin) performance.byPriceZone[zone].wins++;
    else        performance.byPriceZone[zone].losses++;
    performance.byPriceZone[zone].totalPL += pl;
  }

  // â”€â”€ Rolling 200-trade window â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  performance.recentTrades.push({ isWin, pl, type, tradeType, hour, dow, entry: trade.entry });
  if (performance.recentTrades.length > 200) performance.recentTrades.shift();

  if (!isWin) {
    performance.consecutiveLosses++;
    performance.maxConsecutiveLosses = Math.max(performance.maxConsecutiveLosses, performance.consecutiveLosses);
  } else {
    performance.consecutiveLosses = 0;
  }
  performance.totalTrades++;

  // Persist to Postgres asynchronously (don't block trade flow)
  try {
    const { saveEngineState } = require('./db');
    saveEngineState(getPerformanceSnapshot()).catch(e => console.log('[Perf] Save error:', e.message));
  } catch(e) { /* db not ready yet */ }
}

// â”€â”€ MARKET CONTEXT: Economic Calendar + DXY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Fetches upcoming high-impact news events and DXY direction every 30 minutes.
// When a major event is <2hrs away, the engine tightens entry requirements.
// DXY (USD strength) inversely correlates with gold â€” DXY up = gold down.

let _lastContextFetch = 0;

async function refreshMarketContext(currentPrice) {
  const now = Date.now();
  if (now - _lastContextFetch < 30 * 60 * 1000) return; // refresh every 30min
  _lastContextFetch = now;

  try {
    // â”€â”€ Economic Calendar (Forex Factory JSON feed) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const calUrl = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
    const calRes  = await fetch(calUrl, { timeout: 8000 }).catch(() => null);
    if (calRes && calRes.ok) {
      const events = await calRes.json();
      const nowUTC = new Date();
      const highImpact = events.filter(e => {
        if (e.impact !== 'High') return false;
        const evTime = new Date(e.date);
        const minAway = (evTime - nowUTC) / 60000;
        return minAway > -30 && minAway < 120; // within 30min past or 2hrs future
      });
      performance.marketContext.newsEvents   = highImpact.map(e => ({ title: e.title, time: e.date, currency: e.country }));
      performance.marketContext.newsWarning  = highImpact.length > 0;
      if (highImpact.length > 0) {
        console.log(`[Context] âš  ${highImpact.length} high-impact events near: ${highImpact.map(e=>e.title).join(', ')}`);
      }
    }
  } catch(e) { /* calendar unavailable â€” carry on */ }

  try {
    // â”€â”€ DXY Proxy (use EUR/USD as inverse proxy â€” available free) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Higher EURUSD = weaker USD = gold bullish. Lower EURUSD = stronger USD = gold bearish.
    const dxyUrl = 'https://api.exchangerate-api.com/v4/latest/USD';
    const dxyRes  = await fetch(dxyUrl, { timeout: 8000 }).catch(() => null);
    if (dxyRes && dxyRes.ok) {
      const data = await dxyRes.json();
      const eur = data.rates && data.rates.EUR;
      if (eur) {
        // Compare to cached prior value to get direction
        const prior = performance.marketContext._priorEUR;
        if (prior) {
          performance.marketContext.dxyBull = eur < prior; // EUR fell = USD strengthened = DXY bull = gold bearish
        }
        performance.marketContext._priorEUR = eur;
      }
    }
  } catch(e) { /* DXY proxy unavailable â€” carry on */ }

  performance.marketContext.lastUpdated = new Date().toISOString();
}

// â”€â”€ PERFORMANCE PERSISTENCE (Postgres via db.js) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// getPerformanceSnapshot() â€” returns a plain object snapshot for saving
// mergePerformanceSnapshot() â€” merges a saved snapshot back into live performance
// Both called by main.js on startup and after each trade via recordOutcome.

function getPerformanceSnapshot() {
  return {
    conditions:           performance.conditions,
    byType:               performance.byType,
    byHour:               performance.byHour,
    byDOW:                performance.byDOW,
    byPriceZone:          performance.byPriceZone,
    combos:               performance.combos,
    totalTrades:          performance.totalTrades,
    consecutiveLosses:    performance.consecutiveLosses,
    maxConsecutiveLosses: performance.maxConsecutiveLosses,
    recentTrades:         performance.recentTrades.slice(-200),
    atrHistory:           performance.atrHistory.slice(-100),
  };
}

function mergePerformanceSnapshot(data) {
  if (!data) return;
  if (data.conditions) {
    Object.keys(data.conditions).forEach(k => {
      if (performance.conditions[k]) performance.conditions[k] = data.conditions[k];
      else performance.conditions[k] = data.conditions[k]; // keep unknown keys from future versions
    });
  }
  if (data.byType) {
    Object.keys(data.byType).forEach(k => {
      if (performance.byType[k]) performance.byType[k] = data.byType[k];
    });
  }
  if (data.byHour) {
    Object.keys(data.byHour).forEach(k => {
      performance.byHour[k] = data.byHour[k];
    });
  }
  if (data.byDOW) {
    Object.keys(data.byDOW).forEach(k => {
      performance.byDOW[k] = data.byDOW[k];
    });
  }
  if (data.byPriceZone)  performance.byPriceZone  = data.byPriceZone;
  if (data.combos)       performance.combos        = data.combos;
  if (data.atrHistory)   performance.atrHistory    = data.atrHistory;
  if (data.totalTrades)          performance.totalTrades          = data.totalTrades;
  if (data.consecutiveLosses)    performance.consecutiveLosses    = data.consecutiveLosses;
  if (data.maxConsecutiveLosses) performance.maxConsecutiveLosses = data.maxConsecutiveLosses;
  if (data.recentTrades)         performance.recentTrades         = data.recentTrades;
  console.log(`[Perf] Restored: ${data.totalTrades || 0} trades, ${data.consecutiveLosses || 0} consec losses`);
}

// Seeds performance from pre-analyzed historical CSV data.
// Called once on startup BEFORE restorePerformanceFromSupabase so live learning takes priority.
function seedPerformanceFromHistory(seedData) {
  if (!seedData) return;
  console.log('[Perf] Seeding from historical data...');
  if (seedData.conditions) {
    Object.keys(seedData.conditions).forEach(k => {
      if (performance.conditions[k]) {
        performance.conditions[k].wins   += seedData.conditions[k].wins   || 0;
        performance.conditions[k].losses += seedData.conditions[k].losses || 0;
      }
    });
  }
  if (seedData.byType) {
    Object.keys(seedData.byType).forEach(k => {
      if (performance.byType[k]) {
        performance.byType[k].wins    += seedData.byType[k].wins    || 0;
        performance.byType[k].losses  += seedData.byType[k].losses  || 0;
        performance.byType[k].totalPL += seedData.byType[k].totalPL || 0;
      }
    });
  }
  if (seedData.totalTrades) performance.totalTrades += seedData.totalTrades;
  console.log(`[Perf] Seeded ${seedData.totalTrades || 0} historical trades`);
}

function resetLosses() {
  performance.consecutiveLosses = 0;
}

function getConditionWeight(condition, baseWeight) {
  const perf = performance.conditions[condition];
  if (!perf || (perf.wins + perf.losses) < 5) return baseWeight;
  const total = perf.wins + perf.losses;
  const wr = perf.wins / total;
  // PL-weighted adjustment: also factor in average profit per trade
  const avgPL = (perf.totalPL || 0) / total;
  let multiplier = 1.0;
  if (wr > 0.55 && avgPL > 0) multiplier = 1.5;       // winning AND profitable
  else if (wr > 0.55)         multiplier = 1.2;       // winning but marginal PL
  else if (wr < 0.35 || avgPL < -1) multiplier = 0.4; // losing or money-losing
  else if (wr < 0.45)         multiplier = 0.7;       // below breakeven
  return baseWeight * multiplier;
}

// Returns a bonus weight if two conditions have historically fired together with good results
function getComboBonus(cond1, cond2) {
  const key = [cond1, cond2].sort().join('+');
  const combo = performance.combos[key];
  if (!combo || (combo.wins + combo.losses) < 5) return 0;
  const wr = combo.wins / (combo.wins + combo.losses);
  const avgPL = combo.totalPL / (combo.wins + combo.losses);
  if (wr > 0.6 && avgPL > 0) return 1.5;  // powerful combo
  if (wr > 0.5 && avgPL > 0) return 0.75;
  return 0;
}

// Returns hourly performance adjustment (-1.5 to +1.5)
function getHourWeight(hour) {
  const h = performance.byHour[hour];
  if (!h || (h.wins + h.losses) < 10) return 0;
  const wr = h.wins / (h.wins + h.losses);
  if (wr > 0.55) return 1.0;
  if (wr < 0.30) return -1.5;
  if (wr < 0.40) return -0.75;
  return 0;
}

// Returns price zone confidence adjustment
function getPriceZoneWeight(price) {
  const zone = Math.round(price / 25) * 25;
  const z = performance.byPriceZone[zone];
  if (!z || (z.wins + z.losses) < 5) return 0;
  const wr = z.wins / (z.wins + z.losses);
  if (wr > 0.55) return 1.0;
  if (wr < 0.30) return -1.0;
  return 0;
}

// â”€â”€ ADAPTIVE TP/SL (ATR-based) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Instead of fixed pip targets, TP/SL scale with recent market volatility (ATR).
// Higher ATR = wider targets. Lower ATR = tighter. Prevents premature SL hits in
// volatile sessions and avoids leaving money on the table in trending conditions.
function getAdaptiveTargets(tradeType, history) {
  const base = {
    scalp:    { pips_tp: 3,   pips_sl: 0.75 },
    intraday: { pips_tp: 6,   pips_sl: 2    },
    day:      { pips_tp: 10,  pips_sl: 3    },
    swing:    { pips_tp: 100, pips_sl: 50   },
  };
  const fallback = base[tradeType] || base.scalp;
  if (!history || history.length < 20) return fallback;

  // ATR over last 20 bars
  const recent = history.slice(-20);
  const atr = recent.slice(1).reduce((sum, p, i) => sum + Math.abs(p - recent[i]), 0) / 19;

  // Store ATR for context
  performance.atrHistory.push(atr);
  if (performance.atrHistory.length > 100) performance.atrHistory.shift();

  const avgATR = performance.atrHistory.reduce((a, b) => a + b, 0) / performance.atrHistory.length;
  const atrRatio = atr / (avgATR || atr); // 1.0 = normal, >1.5 = volatile, <0.5 = quiet

  if (tradeType === 'swing') return fallback; // swings stay fixed

  // Scale TP/SL with ATR, capped at 2x and floored at 0.5x
  const scale = Math.min(Math.max(atrRatio, 0.5), 2.0);
  return {
    pips_tp: parseFloat((fallback.pips_tp * scale).toFixed(2)),
    pips_sl: parseFloat((fallback.pips_sl * scale).toFixed(2)),
    atr, atrRatio, scale,
  };
}

function getSizeMultiplier(confidence, tradeType = 'scalp') {
  // Auto-reset consecutiveLosses after 2hr cooldown
  if (performance.consecutiveLosses >= 15) {
    if (_lastLossPauseTime === 0) _lastLossPauseTime = Date.now();
    const pausedMs = Date.now() - _lastLossPauseTime;
    if (pausedMs > 2 * 60 * 60 * 1000) {  // 2 hours
      console.log(`[Engine] Auto-reset: ${performance.consecutiveLosses} losses, paused ${Math.round(pausedMs/60000)}min â€” resuming`);
      performance.consecutiveLosses = 0;
      _lastLossPauseTime = 0;
    }
  } else {
    _lastLossPauseTime = 0;  // reset timer when not in loss streak
  }
  const losses = performance.consecutiveLosses;
  // Longer-timeframe trades are less affected by scalp loss streaks
  const limit = tradeType === 'swing' ? 25 : tradeType === 'day' ? 22 : tradeType === 'intraday' ? 20 : 15;
  if (losses >= limit) return 0;
  if (losses >= 3) return 0.5;
  return Math.max(0.5, Math.min(1.0, confidence));
}

function getPerformanceSummary() {
  const recent = performance.recentTrades;
  const bias   = getSwingBias(lastKnownPrice);
  return {
    recentWinRate:     recent.length ? recent.filter(t => t.isWin).length / recent.length : null,
    consecutiveLosses: performance.consecutiveLosses,
    byType:            performance.byType,
    conditions:        performance.conditions,
    totalTrades:       performance.totalTrades,
    swingBias: {
      active:         bias.biasActive,
      direction:      bias.biasDir,
      daysRemaining:  bias.daysRemaining || 0,
      nextTarget:     bias.nextTarget    || null,
      inDiscountZone: bias.inDiscountZone,
      invalidated:    bias.invalidated   || false,
      endDate:        SWING_BIAS.endDate.toISOString().slice(0, 10),
    },
  };
}

// â”€â”€ YOUR HISTORICAL PATTERNS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const YOUR_PATTERNS = {
  bestHoursUTC:     [1, 5, 15],
  worstHoursUTC:    [2, 3, 4, 16, 19],
  breakEvenWinRate: 0.37,
};

function getLiveWinRate() {
  const recent = performance.recentTrades;
  if (!recent.length) return 0.5;
  return recent.filter(t => t.isWin).length / recent.length;
}

function getDominantDirection() {
  const buys  = performance.recentTrades.filter(t => t.type === 'buy');
  const sells = performance.recentTrades.filter(t => t.type === 'sell');
  if (!buys.length && !sells.length) return null;
  const buyWR  = buys.length  ? buys.filter(t => t.isWin).length  / buys.length  : 0;
  const sellWR = sells.length ? sells.filter(t => t.isWin).length / sells.length : 0;
  return buyWR >= sellWR ? 'buy' : 'sell';
}

// â”€â”€ TIMEFRAME SLICE SIZES (bars at ~20s intervals) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// 1min  = 3 bars,  5min = 15, 15min = 45, 1hr = 180, 4hr = 720, Daily = 4320
const TF = {
  m1:  3,
  m5:  15,
  m15: 45,
  h1:  180,
  h4:  720,
  d1:  4320,
};

// â”€â”€ 30-DAY SWING BIAS (chart-based directional projection) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Updated from chart analysis: Nov 14 2026 â€” price at ~3,884 deep discount zone
// Daily: massive downtrend from 4,200 â†’ 3,860. Historical pattern + demand zone
// Projection: swing UP toward new highs over next 30 days
// This bias is applied as a moderate bull lean that decays after 30 days,
// then permanently replaced by MTF confirmation logic only.
const SWING_BIAS = {
  active:        true,
  direction:     'bull',          // chart projection: up toward new highs
  startDate:     new Date('2026-11-14T00:00:00Z'),
  endDate:       new Date('2026-12-14T00:00:00Z'),
  // Key levels from chart analysis (used to validate the bias is still intact)
  invalidateBelow: 3799.56,       // daily structure low â€” if broken, bias is off
  targetZones:   [3916.89, 3948.62, 3976.15, 4031.07, 4071.97, 4145.86, 4199.08],
  // Weight added to bull score while bias is active and price is above invalidation
  weight:        1.5,
  // Key support cluster where buys are highest conviction during bias period
  discountZone:  { low: 3852.59, high: 3905.31 },
};

function getSwingBias(currentPrice) {
  if (!SWING_BIAS.active) return { biasActive: false, biasDir: null, biasWeight: 0, inDiscountZone: false };
  const now = new Date();
  if (now > SWING_BIAS.endDate) {
    SWING_BIAS.active = false; // bias expired â€” MTF confirmation takes over permanently
    return { biasActive: false, biasDir: null, biasWeight: 0, inDiscountZone: false };
  }
  if (currentPrice < SWING_BIAS.invalidateBelow) {
    // Structure broken â€” bias invalidated, switch to neutral
    return { biasActive: false, biasDir: null, biasWeight: 0, inDiscountZone: false, invalidated: true };
  }
  const daysRemaining = (SWING_BIAS.endDate - now) / (1000 * 60 * 60 * 24);
  const decayFactor   = Math.min(daysRemaining / 30, 1); // weight fades as deadline approaches
  const inDiscountZone = currentPrice >= SWING_BIAS.discountZone.low && currentPrice <= SWING_BIAS.discountZone.high;
  // Next target above current price
  const nextTarget = SWING_BIAS.targetZones.find(t => t > currentPrice) || SWING_BIAS.targetZones[SWING_BIAS.targetZones.length - 1];
  return {
    biasActive: true,
    biasDir: SWING_BIAS.direction,
    biasWeight: SWING_BIAS.weight * decayFactor,
    inDiscountZone,
    nextTarget,
    daysRemaining: Math.round(daysRemaining),
  };
}

// â”€â”€ MULTI-TIMEFRAME STRUCTURE ANALYSIS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Core concepts:
//   Break of Structure (BOS): price closes beyond a previous swing high/low â†’ trend continuation
//   Change of Character (CHoCH): price closes beyond the OPPOSITE swing â†’ trend reversal signal
//   Liquidity Sweep: price briefly wicks beyond a swing high/low, then reverses â†’ stop hunt complete
//   Fair Value Gap (FVG): 3-candle imbalance â€” price tends to return to fill it
//   Premium/Discount zones: above midpoint of range = premium (look to sell), below = discount (look to buy)

function buildBars(prices) {
  // Convert flat price array into OHLC-like bars (each adjacent pair = 1 bar)
  const bars = [];
  for (let i = 1; i < prices.length; i++) {
    const o = prices[i - 1], c = prices[i];
    bars.push({ open: o, close: c, high: Math.max(o, c), low: Math.min(o, c) });
  }
  return bars;
}

function getSwingPoints(bars, lookback = 3) {
  // Find swing highs and lows using left/right comparison
  const swingHighs = [], swingLows = [];
  for (let i = lookback; i < bars.length - lookback; i++) {
    const h = bars[i].high;
    const l = bars[i].low;
    let isHigh = true, isLow = true;
    for (let j = 1; j <= lookback; j++) {
      if (bars[i - j].high >= h || bars[i + j].high >= h) isHigh = false;
      if (bars[i - j].low  <= l || bars[i + j].low  <= l) isLow  = false;
    }
    if (isHigh) swingHighs.push({ price: h, index: i });
    if (isLow)  swingLows.push({ price: l, index: i });
  }
  return { swingHighs, swingLows };
}

function detectBreakOfStructure(bars) {
  if (bars.length < 10) return { bosBull: false, bosBear: false, chochBull: false, chochBear: false };
  const { swingHighs, swingLows } = getSwingPoints(bars.slice(-40), 2);

  const lastHigh = swingHighs.length ? swingHighs[swingHighs.length - 1].price : null;
  const lastLow  = swingLows.length  ? swingLows[swingLows.length - 1].price   : null;
  const prevHigh = swingHighs.length > 1 ? swingHighs[swingHighs.length - 2].price : null;
  const prevLow  = swingLows.length  > 1 ? swingLows[swingLows.length - 2].price   : null;

  const lastBar  = bars[bars.length - 1];
  const lastClose = lastBar.close;

  // BOS Bull: close above last swing high (trend continuation up)
  const bosBull = lastHigh && lastClose > lastHigh;
  // BOS Bear: close below last swing low (trend continuation down)
  const bosBear = lastLow  && lastClose < lastLow;

  // CHoCH Bull: in a downtrend, price breaks above a previous swing high (reversal signal)
  const chochBull = prevHigh && lastClose > prevHigh && !bosBull;
  // CHoCH Bear: in an uptrend, price breaks below a previous swing low (reversal signal)
  const chochBear = prevLow  && lastClose < prevLow  && !bosBear;

  return {
    bosBull, bosBear, chochBull, chochBear,
    lastSwingHigh: lastHigh, lastSwingLow: lastLow,
  };
}

function detectLiquiditySweep(bars) {
  // A liquidity sweep = price briefly wicks past a swing high/low then closes back inside
  // This clears out stop orders â†’ often precedes a strong reversal
  if (bars.length < 10) return { sweepBull: false, sweepBear: false };

  const { swingHighs, swingLows } = getSwingPoints(bars.slice(-30), 2);
  const recent = bars.slice(-5);
  const lastBar = bars[bars.length - 1];

  // Bull sweep: wick below a swing low but closes back above it (stops cleared, reversal up)
  const nearestLow  = swingLows.length  ? swingLows[swingLows.length - 1].price  : null;
  const nearestHigh = swingHighs.length ? swingHighs[swingHighs.length - 1].price : null;

  const sweepBull = nearestLow &&
    recent.some(b => b.low < nearestLow) &&
    lastBar.close > nearestLow;

  // Bear sweep: wick above a swing high but closes back below it (stops cleared, reversal down)
  const sweepBear = nearestHigh &&
    recent.some(b => b.high > nearestHigh) &&
    lastBar.close < nearestHigh;

  return {
    sweepBull, sweepBear,
    sweptLow:  sweepBull ? nearestLow  : null,
    sweptHigh: sweepBear ? nearestHigh : null,
  };
}

function detectFVGsFromBars(bars) {
  // Fair Value Gaps from OHLC bars (more accurate than close-only version)
  const bullish = [], bearish = [];
  for (let i = 0; i < bars.length - 2; i++) {
    const c1 = bars[i], c3 = bars[i + 2];
    // Bullish FVG: gap between bar1 high and bar3 low
    if (c3.low > c1.high) {
      bullish.push({ top: c3.low, bottom: c1.high, midpoint: (c3.low + c1.high) / 2, age: bars.length - i });
    }
    // Bearish FVG: gap between bar1 low and bar3 high
    if (c3.high < c1.low) {
      bearish.push({ top: c1.low, bottom: c3.high, midpoint: (c1.low + c3.high) / 2, age: bars.length - i });
    }
  }
  return { bullish: bullish.slice(-5), bearish: bearish.slice(-5) };
}

function detectFVGReaction(bars, currentPrice) {
  // Is price currently reacting AT a FVG level?
  // "Reaction" = price entered the FVG zone and showed a reversal candle
  const { bullish, bearish } = detectFVGsFromBars(bars);
  const zone = currentPrice * 0.001;
  const lastBar = bars[bars.length - 1];

  // Bull reaction: price touched a bullish FVG (support) and last bar closed bullish
  const nearBullFVG = bullish.find(g => currentPrice >= g.bottom - zone && currentPrice <= g.top + zone);
  const fvgReactionBull = nearBullFVG && lastBar.close > lastBar.open;

  // Bear reaction: price touched a bearish FVG (resistance) and last bar closed bearish
  const nearBearFVG = bearish.find(g => currentPrice >= g.bottom - zone && currentPrice <= g.top + zone);
  const fvgReactionBear = nearBearFVG && lastBar.close < lastBar.open;

  return {
    fvgReactionBull: !!fvgReactionBull,
    fvgReactionBear: !!fvgReactionBear,
    nearBullFVG, nearBearFVG,
    allBullFVGs: bullish,
    allBearFVGs: bearish,
  };
}

function getPremiumDiscount(bars, currentPrice) {
  // Premium = above 50% of the range (overpriced, look to sell)
  // Discount = below 50% of the range (underpriced, look to buy)
  if (!bars.length) return { inPremium: false, inDiscount: false, equilibrium: 0 };
  const high = Math.max(...bars.map(b => b.high));
  const low  = Math.min(...bars.map(b => b.low));
  const equilibrium = (high + low) / 2;
  const inPremium  = currentPrice > equilibrium;
  const inDiscount = currentPrice < equilibrium;
  // How far into premium/discount (0 = equilibrium, 1 = at the extreme)
  const rangeSize = high - low || 1;
  const pct = (currentPrice - low) / rangeSize; // 0=bottom, 1=top, 0.5=mid
  return { inPremium, inDiscount, equilibrium, pct, rangeHigh: high, rangeLow: low };
}

// â”€â”€ FULL MULTI-TIMEFRAME STRUCTURE ANALYSIS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Runs structure analysis on all 6 timeframes and returns a unified signal
function computeMTFStructure(currentPrice, history) {
  const result = {};

  const timeframes = [
    { name: 'm1',  bars: TF.m1  },
    { name: 'm5',  bars: TF.m5  },
    { name: 'm15', bars: TF.m15 },
    { name: 'h1',  bars: TF.h1  },
    { name: 'h4',  bars: TF.h4  },
    { name: 'd1',  bars: TF.d1  },
  ];

  let bullSignals = 0, bearSignals = 0;

  for (const tf of timeframes) {
    const slice  = history.slice(-Math.min(tf.bars + 2, history.length));
    if (slice.length < 5) {
      result[tf.name] = { insufficient: true };
      continue;
    }
    const bars   = buildBars(slice);
    const bos    = detectBreakOfStructure(bars);
    const sweep  = detectLiquiditySweep(bars);
    const fvgR   = detectFVGReaction(bars, currentPrice);
    const pd     = getPremiumDiscount(bars, currentPrice);
    const { swingHighs, swingLows } = getSwingPoints(bars, 2);

    // Key S/R from swing structure on this TF
    const keyResistance = swingHighs.length ? swingHighs[swingHighs.length - 1].price : null;
    const keySupport    = swingLows.length  ? swingLows[swingLows.length - 1].price   : null;
    const zone = currentPrice * 0.001;
    const nearKeySupport    = keySupport    && Math.abs(currentPrice - keySupport)    < zone * 2;
    const nearKeyResistance = keyResistance && Math.abs(currentPrice - keyResistance) < zone * 2;

    result[tf.name] = {
      bos, sweep, fvgR, pd,
      keySupport, keyResistance,
      nearKeySupport, nearKeyResistance,
    };

    // Weight heavier timeframes more
    const weight = tf.name === 'd1' ? 3 : tf.name === 'h4' ? 2.5 : tf.name === 'h1' ? 2 : 1;

    // Bull signals on this TF
    if (bos.bosBull || bos.chochBull)   bullSignals += weight;
    if (sweep.sweepBull)                 bullSignals += weight * 1.5; // sweep = strong signal
    if (fvgR.fvgReactionBull)            bullSignals += weight;
    if (pd.inDiscount && nearKeySupport) bullSignals += weight;

    // Bear signals on this TF
    if (bos.bosBear || bos.chochBear)   bearSignals += weight;
    if (sweep.sweepBear)                 bearSignals += weight * 1.5;
    if (fvgR.fvgReactionBear)            bearSignals += weight;
    if (pd.inPremium && nearKeyResistance) bearSignals += weight;
  }

  // MTF alignment: HTF (d1+h4) agrees with LTF (m15+m5+m1)
  const htfBull = (result.d1?.bos?.bosBull || result.h4?.bos?.bosBull);
  const htfBear = (result.d1?.bos?.bosBear || result.h4?.bos?.bosBear);
  const ltfBull = (result.m15?.bos?.bosBull || result.m5?.sweep?.sweepBull || result.m1?.fvgR?.fvgReactionBull);
  const ltfBear = (result.m15?.bos?.bosBear || result.m5?.sweep?.sweepBear || result.m1?.fvgR?.fvgReactionBear);

  const mtfAlignedBull = htfBull && ltfBull;
  const mtfAlignedBear = htfBear && ltfBear;

  // Entry quality score (0-10)
  const totalSignals = bullSignals + bearSignals || 1;
  const bullPct = bullSignals / totalSignals;
  const entryQuality = Math.min(Math.max(bullSignals, bearSignals) / 10, 1);

  return {
    timeframes: result,
    bullSignals,
    bearSignals,
    mtfAlignedBull,
    mtfAlignedBear,
    htfBull, htfBear,
    ltfBull, ltfBear,
    entryQuality,
    // Current price context from h1
    h1Premium:  result.h1?.pd?.inPremium,
    h1Discount: result.h1?.pd?.inDiscount,
    h1Equilibrium: result.h1?.pd?.equilibrium,
    // Best entry zones from h4
    h4KeySupport:    result.h4?.keySupport,
    h4KeyResistance: result.h4?.keyResistance,
    // Most recent liquidity sweeps (high conviction signals)
    recentSweepBull: result.m5?.sweep?.sweepBull || result.m15?.sweep?.sweepBull,
    recentSweepBear: result.m5?.sweep?.sweepBear || result.m15?.sweep?.sweepBear,
    // FVG reactions on entry TFs
    fvgEntryBull: result.m5?.fvgR?.fvgReactionBull || result.m15?.fvgR?.fvgReactionBull,
    fvgEntryBear: result.m5?.fvgR?.fvgReactionBear || result.m15?.fvgR?.fvgReactionBear,
  };
}

// â”€â”€ FAIR VALUE GAPS (legacy close-only version, kept for backwards compat) â”€â”€â”€â”€
function detectFairValueGaps(history) {
  const fvgs = { bullish: [], bearish: [], nearBullishFVG: false, nearBearishFVG: false };
  if (history.length < 5) return fvgs;
  const bars = buildBars(history.slice(-100));
  const { bullish, bearish } = detectFVGsFromBars(bars);
  fvgs.bullish = bullish;
  fvgs.bearish = bearish;
  const last = history[history.length - 1];
  const zone = last * 0.0015;
  fvgs.nearBullishFVG = bullish.some(g => last >= g.bottom - zone && last <= g.top + zone);
  fvgs.nearBearishFVG = bearish.some(g => last >= g.bottom - zone && last <= g.top + zone);
  return fvgs;
}

// â”€â”€ SUPPORT / RESISTANCE (enhanced with daily/4H pivots) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function computeSRLevels(price, history) {
  if (history.length < 20) return { nearSupport: false, nearResistance: false, srStrength: 0 };

  const recent = history.slice(-50);
  const highs = [], lows = [];
  for (let i = 2; i < recent.length - 2; i++) {
    if (recent[i] > recent[i-1] && recent[i] > recent[i-2] && recent[i] > recent[i+1] && recent[i] > recent[i+2]) highs.push(recent[i]);
    if (recent[i] < recent[i-1] && recent[i] < recent[i-2] && recent[i] < recent[i+1] && recent[i] < recent[i+2]) lows.push(recent[i]);
  }

  // HTF Pivot Points
  const htfPivots = [];
  const sliceSizes = [288, 144, 48];
  for (const sz of sliceSizes) {
    if (history.length >= sz) {
      const slice = history.slice(-sz);
      const hi = Math.max(...slice), lo = Math.min(...slice), cl = slice[slice.length - 1];
      const pp = (hi + lo + cl) / 3;
      htfPivots.push(pp, 2*pp - lo, 2*pp - hi, pp + (hi - lo), pp - (hi - lo));
    }
  }

  const allResistance = [...highs, ...htfPivots.filter(p => p > price)];
  const allSupport    = [...lows,  ...htfPivots.filter(p => p < price)];
  const ZONE = price * 0.001;
  const nearSupport    = allSupport.some(l => Math.abs(price - l) < ZONE);
  const nearResistance = allResistance.some(h => Math.abs(price - h) < ZONE);
  const srStrength = nearSupport || nearResistance
    ? Math.min(
        (nearSupport    ? allSupport.filter(l => Math.abs(price - l) < ZONE * 2).length    : 0) +
        (nearResistance ? allResistance.filter(h => Math.abs(price - h) < ZONE * 2).length : 0), 5)
    : 0;

  const nearestSupport    = allSupport.length    ? allSupport.reduce((a, b) => Math.abs(b - price) < Math.abs(a - price) ? b : a)    : null;
  const nearestResistance = allResistance.length ? allResistance.reduce((a, b) => Math.abs(b - price) < Math.abs(a - price) ? b : a) : null;

  return { nearSupport, nearResistance, srStrength, highs, lows, htfPivots, nearestSupport, nearestResistance };
}

// â”€â”€ VOLUME (with price-direction confirmation) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function computeVolume(history) {
  if (history.length < 20) return { volumeScore: 0, highVolume: false, lowVolume: false, volumeTrend: 'neutral' };

  const recent20 = history.slice(-20);
  const recent5  = history.slice(-5);
  const recent10 = history.slice(-10);
  const atr20 = recent20.slice(1).reduce((sum, p, i) => sum + Math.abs(p - recent20[i]), 0) / 19;
  const atr5  = recent5.slice(1).reduce((sum, p, i)  => sum + Math.abs(p - recent5[i]),  0) / 4;
  const atr10 = recent10.slice(1).reduce((sum, p, i) => sum + Math.abs(p - recent10[i]), 0) / 9;
  const volumeRatio  = atr5 / (atr20 || 0.001);
  const priceChange5 = recent5[recent5.length - 1] - recent5[0];
  const recentVolHigh = atr5 > atr10;
  const recentVolLow  = atr5 < atr10 * 0.7;

  let volumeTrend = 'neutral', risingWithPrice = false, fallingWithPrice = false, divergingFromPrice = false;
  if (priceChange5 > 0) {
    if (recentVolHigh)     { volumeTrend = 'confirming_bull'; risingWithPrice = true; }
    else if (recentVolLow) { volumeTrend = 'diverging_bull';  divergingFromPrice = true; }
  } else if (priceChange5 < 0) {
    if (recentVolHigh)     { volumeTrend = 'confirming_bear'; fallingWithPrice = true; }
    else if (recentVolLow) { volumeTrend = 'diverging_bear';  divergingFromPrice = true; }
  }

  return { volumeScore: volumeRatio, highVolume: volumeRatio > 1.5, lowVolume: volumeRatio < 0.5,
           atr20, atr5, atr10, volumeTrend, risingWithPrice, fallingWithPrice, divergingFromPrice,
           priceChange5, priceChange10: history[history.length-1] - history[Math.max(0, history.length-10)] };
}

// â”€â”€ MULTI-TIMEFRAME (HTF bias) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// HTF windows are built from REAL 5-minute bars (Yahoo GC=F, refreshed every 5 min).
// Before Dec 7 2026 they were counted in ticks assuming one tick per 20s, but priceTick
// runs every 5s, so "H4" was really ~1 hour and "H1" ~15 minutes (htfHigh-htfLow was ~$5).
// Fallback when bars are unavailable: ticks, counted with the real tick interval.
const TICK_SEC = parseFloat(process.env.PRICE_TICK_SECONDS || 5);
const HTF_BARS_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=5m&range=5d';
let htfBars = { closes: [], highs: [], lows: [], fetchedAt: 0, lastBarTs: 0 };
async function refreshHTFBars(force = false) {
  if (!force && Date.now() - htfBars.fetchedAt < 5 * 60 * 1000) return htfBars;
  try {
    const r = await fetch(HTF_BARS_URL, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' }, timeout: 8000 });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const res = d?.chart?.result?.[0];
    const q = res?.indicators?.quote?.[0] || {};
    const ts = res?.timestamp || [];
    const closes = [], highs = [], lows = [];
    let lastBarTs = 0;
    for (let i = 0; i < ts.length; i++) {
      const c = q.close?.[i], h = q.high?.[i], l = q.low?.[i];
      if (c > 1800 && c < 7000 && h > 1800 && l > 1800) { closes.push(c); highs.push(h); lows.push(l); lastBarTs = ts[i] * 1000; }
    }
    if (closes.length >= 60) htfBars = { closes, highs, lows, fetchedAt: Date.now(), lastBarTs };
    else htfBars.fetchedAt = Date.now();
  } catch (e) { console.log(`[HTF] bars: ${e.message}`); htfBars.fetchedAt = Date.now() - 4 * 60 * 1000; } // retry in ~1 min
  return htfBars;
}
function htfBarsUsable() { return htfBars.closes.length >= 60 && Date.now() - htfBars.fetchedAt < 30 * 60 * 1000; }

function computeHTF(price, history) {
  const avg = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
  let h1_closes, h4_closes, d1_closes, h4High, h4Low, dHigh, dLow, source;
  if (htfBarsUsable()) {
    const C = htfBars.closes, H = htfBars.highs, L = htfBars.lows;   // 5-minute bars
    h1_closes = C.slice(-12); h4_closes = C.slice(-48); d1_closes = C.slice(-288);
    h4High = Math.max(...H.slice(-48), price);  h4Low = Math.min(...L.slice(-48), price);
    dHigh  = Math.max(...H.slice(-288), price); dLow  = Math.min(...L.slice(-288), price);
    source = 'bars5m';
  } else {
    if (history.length < 40) return { htfBull: null, htfBear: null, confirmed: false, source: 'warming' };
    const n = sec => Math.max(2, Math.round(sec / TICK_SEC));
    h1_closes = history.slice(-n(3600)); h4_closes = history.slice(-n(4 * 3600)); d1_closes = history.slice(-n(24 * 3600));
    h4High = Math.max(...h4_closes); h4Low = Math.min(...h4_closes);
    dHigh  = Math.max(...d1_closes); dLow  = Math.min(...d1_closes);
    source = 'ticks';
  }
  const h1_ma = avg(h1_closes), h4_ma = avg(h4_closes);
  const d1_ma = d1_closes.length >= 10 ? avg(d1_closes) : null;
  const h1_bull = price > h1_ma, h4_bull = price > h4_ma;
  const d1_bull = d1_ma ? price > d1_ma : null;
  const r = [...h1_closes, price];
  let g = 0, l = 0, gc = 0, lc = 0;
  for (let i = 1; i < r.length; i++) {
    const d = r[i] - r[i-1];
    if (d > 0) { g += d; gc++; } else { l += Math.abs(d); lc++; }
  }
  const h1_rsi = 100 - (100 / (1 + (gc ? g/gc : 0) / (lc ? l/lc : 0.001)));
  const htfHigh = h4High, htfLow = h4Low, htfMid = (htfHigh + htfLow) / 2;
  const d1High = dHigh, d1Low = dLow;
  const d1Mid  = (d1High + d1Low) / 2;
  const htfZone = price * 0.001;  // tightened: was 0.002 (~$7), now ~$3.60 — avoids mid-range dual-fire
  const rawNearSupport    = [htfLow, d1Low].some(lvl => Math.abs(price - lvl) < htfZone && price >= lvl);
  const rawNearResistance = [htfHigh, d1High].some(lvl => Math.abs(price - lvl) < htfZone && price <= lvl);
  // Mutual exclusion: if both fire, prefer whichever level is closer
  const supportDist    = rawNearSupport    ? Math.min(...[htfLow, d1Low].map(l => Math.abs(price - l)))    : Infinity;
  const resistanceDist = rawNearResistance ? Math.min(...[htfHigh, d1High].map(h => Math.abs(price - h))) : Infinity;
  const nearHTFSupport    = rawNearSupport    && (!rawNearResistance || supportDist <= resistanceDist);
  const nearHTFResistance = rawNearResistance && (!rawNearSupport    || resistanceDist < supportDist);
  const htfBull = h1_bull && h4_bull && h1_rsi < 65;
  const htfBear = !h1_bull && !h4_bull && h1_rsi > 35;
  const fullBullAlign = d1_bull === true  && h4_bull && h1_bull;
  const fullBearAlign = d1_bull === false && !h4_bull && !h1_bull;
  return { htfBull, htfBear, h1_bull, h4_bull, d1_bull, h1_rsi, confirmed: htfBull || htfBear,
           fullBullAlign, fullBearAlign, htfHigh, htfLow, htfMid, d1High, d1Low, d1Mid,
           nearHTFSupport, nearHTFResistance, source,
           htfRange: +(htfHigh - htfLow).toFixed(2), barsAgeMin: htfBars.fetchedAt ? Math.round((Date.now() - htfBars.fetchedAt) / 60000) : null };
}

// â”€â”€ SPREAD MONITOR â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
let spreadHistory = [];
function updateSpread(bid, ask) {
  if (!bid || !ask) return;
  spreadHistory.push(ask - bid);
  if (spreadHistory.length > 50) spreadHistory.shift();
}
function getSpreadScore(currentSpread) {
  if (spreadHistory.length < 5) return { spreadOk: true, spreadRatio: 1 };
  const avg = spreadHistory.reduce((a, b) => a + b, 0) / spreadHistory.length;
  const ratio = currentSpread / (avg || 0.001);
  return { spreadOk: ratio < 2.0, spreadRatio: ratio, avgSpread: avg };
}

const LOT_PROGRESSION = [0.01, 0.02, 0.04, 0.08, 0.16, 0.32];
const BASE_LOT = 0.01;
function getLotSize(w) { return LOT_PROGRESSION[Math.min(w, LOT_PROGRESSION.length - 1)]; }

const TRADE_TARGETS = {
  scalp: { pips_tp: 3,   pips_sl: 0.75 },
  day:   { pips_tp: 10,  pips_sl: 3    },
  swing: { pips_tp: 100, pips_sl: 50   },
};

const MAX_LOSS_PER_TRADE    = 15;
const MARKET_CLOSE_HOUR_UTC = 21;
const MARKET_OPEN_HOUR_UTC  = 22;
const MAX_HISTORY = 20000; // ~28hrs @ 5s ticks (fallback only; HTF uses 5m bars) â€” real D1 HTF window
let priceHistory   = [];
let _lastLossPauseTime = 0;  // tracks when loss-pause started for auto-reset
let lastKnownPrice = 4289.68;

let pushCount = 0;
function pushPrice(p) { priceHistory.push(p); pushCount++; if (priceHistory.length > MAX_HISTORY) priceHistory.shift(); }
function getPushCount() { return pushCount; }
function getHistory() { return [...priceHistory]; }

const fetch = require('node-fetch');

// â”€â”€ PRICE FETCH â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function fetchLivePrice() {
  try {
    const r = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1m&range=1d',
      { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' }, timeout: 5000 }
    );
    if (r.ok) {
      const d = await r.json();
      const p = parseFloat(d?.chart?.result?.[0]?.meta?.regularMarketPrice);
      if (p > 1800 && p < 7000) { lastKnownPrice = p; console.log(`[Price] Yahoo Finance â†’ $${p}`); return { price: p, source: 'Yahoo Finance' }; }
    }
  } catch (e) { console.log(`[Price] Yahoo: ${e.message}`); }

  try {
    const key = process.env.TWELVE_DATA_KEY;
    if (key) {
      const r = await fetch(`https://api.twelvedata.com/price?symbol=XAU/USD&apikey=${key}`, { timeout: 5000 });
      if (r.ok) {
        const d = await r.json();
        const p = parseFloat(d?.price);
        if (p > 1800 && p < 7000) { lastKnownPrice = p; return { price: p, source: 'Twelve Data' }; }
      }
    }
  } catch (e) { console.log(`[Price] Twelve Data: ${e.message}`); }

  try {
    const apiKey = process.env.OANDA_API_KEY;
    if (apiKey) {
      const accR = await fetch('https://api-fxtrade.oanda.com/v3/accounts', { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 5000 });
      if (accR.ok) {
        const accD = await accR.json();
        const accountId = accD?.accounts?.[0]?.id;
        if (accountId) {
          const r = await fetch(`https://api-fxtrade.oanda.com/v3/accounts/${accountId}/pricing?instruments=XAU_USD`, { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 5000 });
          if (r.ok) {
            const d = await r.json();
            const priceData = d?.prices?.[0];
            if (priceData) {
              const bid = parseFloat(priceData.bids?.[0]?.price);
              const ask = parseFloat(priceData.asks?.[0]?.price);
              updateSpread(bid, ask);
              const mid = parseFloat(((bid + ask) / 2).toFixed(2));
              if (mid > 1800 && mid < 7000) { lastKnownPrice = mid; return { price: mid, source: 'OANDA Live', bid, ask, spread: ask - bid }; }
            }
          }
        }
      }
    }
  } catch (e) { console.log(`[Price] OANDA: ${e.message}`); }

  try {
    const r = await fetch('https://data-asg.goldprice.org/dbXRates/USD', { headers: { Accept: 'application/json' }, timeout: 5000 });
    if (r.ok) {
      const d = await r.json();
      const p = parseFloat(d?.items?.[0]?.xauPrice);
      if (p > 1800 && p < 7000) { lastKnownPrice = p; return { price: p, source: 'goldprice.org' }; }
    }
  } catch (_) {}

  const drift = (Math.random() - 0.48) * 0.5;
  return { price: parseFloat((lastKnownPrice + drift).toFixed(2)), source: 'simulated' };
}

// â”€â”€ INDICATORS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function computeIndicators(price, history) {
  const len = history.length;
  if (len < 5) return null;
  const slice = n => history.slice(-Math.min(n, len));
  const avg   = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
  const ma5 = avg(slice(5)), ma14 = avg(slice(14)), ma21 = avg(slice(21));
  const r14 = slice(14);
  let g = 0, l = 0, gc = 0, lc = 0;
  for (let i = 1; i < r14.length; i++) {
    const d = r14[i] - r14[i-1];
    if (d > 0) { g += d; gc++; } else { l += Math.abs(d); lc++; }
  }
  const rsi   = 100 - (100 / (1 + (gc ? g/gc : 0) / (lc ? l/lc : 0.001)));
  const st    = slice(14), hi = Math.max(...st), lo = Math.min(...st);
  const stoch = hi !== lo ? ((price - lo) / (hi - lo)) * 100 : 50;
  const macd  = avg(slice(12)) - avg(slice(26));
  const momentum = len >= 5 ? price - history[len-5] : 0;
  const s14 = slice(14);
  const diffs = s14.slice(1).map((v, i) => Math.abs(v - s14[i]));
  const vol = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0.5;
  return { rsi, stoch, macd, momentum, vol, ma5, ma14, ma21, trend: price > ma14 ? 'bull' : 'bear', ema_align: ma5 > ma14 && ma14 > ma21 };
}

// â”€â”€ SESSION QUALITY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function isGoodSession() {
  const h = new Date().getUTCHours();
  return (h >= 7 && h <= 10) || (h >= 12 && h <= 16);
}

// â”€â”€ ICC PATTERN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function detectICC(history) {
  if (history.length < 15) return { iccBull: false, iccBear: false };
  const recent = history.slice(-15);
  const mid    = Math.floor(recent.length / 2);
  const firstHalf  = recent.slice(0, mid);
  const secondHalf = recent.slice(mid);
  const firstMove  = firstHalf[firstHalf.length - 1] - firstHalf[0];
  const secondMove = secondHalf[secondHalf.length - 1] - secondHalf[0];
  const pullback   = recent[mid] - firstHalf[firstHalf.length - 1];
  const iccBull = firstMove > 0 && pullback < 0 && Math.abs(pullback) < firstMove * 0.618 && secondMove > 0;
  const iccBear = firstMove < 0 && pullback > 0 && Math.abs(pullback) < Math.abs(firstMove) * 0.618 && secondMove < 0;
  return { iccBull, iccBear, firstMove, pullback, secondMove };
}

// â”€â”€ SWING REENTRY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function checkSwingReentry(price, history, direction, htf, vol) {
  if (!direction || !htf) return { shouldReenter: false };
  const aligned = direction === 'buy' ? htf.htfBull : htf.htfBear;
  const hasVol  = vol && vol.highVolume;
  const shouldReenter = aligned && hasVol;
  return { shouldReenter, reason: shouldReenter ? 'HTF aligned + volume confirmed reentry' : 'Conditions not met' };
}

// â”€â”€ DECISION ENGINE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function decide(price, indicators, hourUTC, consecutiveWins, tradeType = 'scalp', extraData = {}) {
  // Adaptive TP/SL from ATR â€” smarter targets based on current volatility
  const adaptiveTarget = getAdaptiveTargets(tradeType, priceHistory);
  const target = adaptiveTarget;
  const lots   = getLotSize(consecutiveWins);

  // Refresh market context in background (news + DXY) â€” non-blocking
  refreshMarketContext(price).catch(() => {});

  const now        = new Date();
  const hourUTCnow = now.getUTCHours();
  const dayUTC     = now.getUTCDay();

  const isSaturdayClosed = dayUTC === 6;
  const isSundayPreOpen  = dayUTC === 0 && hourUTCnow < 23;
  const isDailyBreak     = hourUTCnow >= 21 && hourUTCnow < 22;
  const isFridayClose    = dayUTC === 5 && hourUTCnow >= 21;

  const isMarketClosed = isSaturdayClosed || isSundayPreOpen || isDailyBreak || isFridayClose;
  if (isMarketClosed) {
    return { action:'wait', tradeType, reason:`Market closed â€” ${isSaturdayClosed?'Saturday':isSundayPreOpen?'Sunday pre-open':isDailyBreak?'Daily break 5-6pm EST':'Friday close'}`, confidence:0, bullScore:0, bearScore:0 };
  }

  const { spread } = extraData;
  if (spread) {
    const sc = getSpreadScore(spread);
    if (!sc.spreadOk) return { action:'wait', tradeType, reason:`Spread too wide (${sc.spreadRatio.toFixed(1)}x)`, confidence:0, bullScore:0, bearScore:0 };
  }

  const sizeM = getSizeMultiplier(0.5, tradeType);
  if (sizeM === 0) return { action:'wait', tradeType, reason:`Paused â€” ${performance.consecutiveLosses} straight losses (${tradeType} limit)`, confidence:0, bullScore:0, bearScore:0 };

  const makeDecision = (action, reason, conf, conditions) => {
    const sl_dist = Math.min(target.pips_sl, MAX_LOSS_PER_TRADE / (lots * 100));
    const tp = action === 'buy' ? parseFloat((price + target.pips_tp).toFixed(2)) : parseFloat((price - target.pips_tp).toFixed(2));
    const sl = action === 'buy' ? parseFloat((price - sl_dist).toFixed(2))         : parseFloat((price + sl_dist).toFixed(2));
    return { action, tradeType, reason, confidence: conf, bullScore: bull, bearScore: bear, tp, sl, lots, conditions };
  };

  if (!indicators) return makeDecision(Math.random() > 0.5 ? 'buy' : 'sell', 'Building history', 0.5, []);

  const { rsi, stoch, macd, momentum, trend, ema_align } = indicators;
  const isBest  = YOUR_PATTERNS.bestHoursUTC.includes(hourUTC);
  const isWorst = YOUR_PATTERNS.worstHoursUTC.includes(hourUTC);
  let bull = 0, bear = 0;
  const log = [], activeConditions = [];

  // Live directional bias from recent performance
  const dominantDir = getDominantDirection();
  const liveWR = getLiveWinRate();
  if (dominantDir === 'buy'  && liveWR > YOUR_PATTERNS.breakEvenWinRate) { bull += 0.5; log.push(`Live bias: buy (${(liveWR*100).toFixed(0)}%WR)`); }
  if (dominantDir === 'sell' && liveWR > YOUR_PATTERNS.breakEvenWinRate) { bear += 0.5; log.push(`Live bias: sell (${(liveWR*100).toFixed(0)}%WR)`); }

  // â”€â”€ HTF Bias â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const htf = extraData.htf || computeHTF(price, priceHistory);
  if (htf.htfBull)       { bull += getConditionWeight('htf_confirmed', 2); log.push('HTF bull'); activeConditions.push('htf_confirmed'); }
  else if (htf.htfBear)  { bear += getConditionWeight('htf_confirmed', 2); log.push('HTF bear'); activeConditions.push('htf_confirmed'); }
  else                   { bull -= 0.5; bear -= 0.5; log.push('HTF conflicted'); activeConditions.push('htf_conflicted'); }
  if (htf.fullBullAlign) { bull += 1.5; log.push('D1+H4+H1 bull'); }
  if (htf.fullBearAlign) { bear += 1.5; log.push('D1+H4+H1 bear'); }
  if (htf.nearHTFSupport)    { bull += getConditionWeight('htf_sr_support', 1.5);    log.push('Near HTF S'); activeConditions.push('htf_sr_support'); }
  if (htf.nearHTFResistance) { bear += getConditionWeight('htf_sr_resistance', 1.5); log.push('Near HTF R'); activeConditions.push('htf_sr_resistance'); }

  // â”€â”€ MTF Structure (the new engine) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const mtf = extraData.mtf || computeMTFStructure(price, priceHistory);

  // MTF alignment (HTF + LTF agree = highest conviction entry)
  if (mtf.mtfAlignedBull) {
    bull += getConditionWeight('mtf_aligned_bull', 3);
    log.push('MTF aligned BULL');
    activeConditions.push('mtf_aligned_bull');
  }
  if (mtf.mtfAlignedBear) {
    bear += getConditionWeight('mtf_aligned_bear', 3);
    log.push('MTF aligned BEAR');
    activeConditions.push('mtf_aligned_bear');
  }

  // Break of Structure signals
  if (mtf.timeframes.h1?.bos?.bosBull || mtf.timeframes.h4?.bos?.bosBull) {
    bull += getConditionWeight('bos_bull', 2);
    log.push('BOS bull (H1/H4)');
    activeConditions.push('bos_bull');
  }
  if (mtf.timeframes.h1?.bos?.bosBear || mtf.timeframes.h4?.bos?.bosBear) {
    bear += getConditionWeight('bos_bear', 2);
    log.push('BOS bear (H1/H4)');
    activeConditions.push('bos_bear');
  }

  // Liquidity sweeps = strong reversal signals
  if (mtf.recentSweepBull) {
    bull += getConditionWeight('liquidity_sweep_bull', 2.5);
    log.push('Liq sweep bull (stops cleared)');
    activeConditions.push('liquidity_sweep_bull');
  }
  if (mtf.recentSweepBear) {
    bear += getConditionWeight('liquidity_sweep_bear', 2.5);
    log.push('Liq sweep bear (stops cleared)');
    activeConditions.push('liquidity_sweep_bear');
  }

  // FVG reactions on entry timeframes (m5/m15)
  if (mtf.fvgEntryBull) {
    bull += getConditionWeight('fvg_reaction_bull', 2);
    log.push('FVG reaction bull (m5/m15)');
    activeConditions.push('fvg_reaction_bull');
  }
  if (mtf.fvgEntryBear) {
    bear += getConditionWeight('fvg_reaction_bear', 2);
    log.push('FVG reaction bear (m5/m15)');
    activeConditions.push('fvg_reaction_bear');
  }

  // Premium/Discount context from H1 (Sci's key concept: buy discount, sell premium)
  if (mtf.h1Discount) {
    bull += getConditionWeight('discount_zone', 1.5);
    log.push('H1 discount zone (buy bias)');
    activeConditions.push('discount_zone');
  }
  if (mtf.h1Premium) {
    bear += getConditionWeight('premium_zone', 1.5);
    log.push('H1 premium zone (sell bias)');
    activeConditions.push('premium_zone');
  }

  // Counter-bias: don't buy in premium, don't sell in discount
  if (mtf.h1Premium  && bull > bear) { bull -= 1; log.push('Caution: buying in premium'); }
  if (mtf.h1Discount && bear > bull) { bear -= 1; log.push('Caution: selling in discount'); }

  // â”€â”€ 30-Day Swing Bias (chart-projection: bull toward new highs, Nov 14 â€“ Dec 14) â”€â”€
  const swingBias = getSwingBias(price);
  if (swingBias.biasActive && swingBias.biasDir === 'bull') {
    bull += swingBias.biasWeight;
    log.push(`30d swing bias bull (+${swingBias.biasWeight.toFixed(1)}, ${swingBias.daysRemaining}d left)`);
    activeConditions.push('bias_bull');
    if (swingBias.inDiscountZone) {
      bull += 1.5; // extra weight when in the chart's identified discount zone
      log.push(`In swing discount zone â†’ next target ~${swingBias.nextTarget}`);
      activeConditions.push('discount_zone');
    }
  } else if (swingBias.invalidated) {
    bear += 1; // structure broke below 3799 â€” flip to caution
    log.push('âš  Swing bias invalidated (below 3799)');
  }
  // After bias expires: MTF confirmation carries full weight (already scored above)

  // â”€â”€ S/R Levels â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const sr = extraData.sr || computeSRLevels(price, priceHistory);
  if (sr.nearSupport)    { bull += getConditionWeight('near_support', 1.5) * (sr.srStrength / 3); log.push(`Near S (str:${sr.srStrength})`); activeConditions.push('near_support'); }
  if (sr.nearResistance) { bear += getConditionWeight('near_resistance', 1.5) * (sr.srStrength / 3); log.push(`Near R (str:${sr.srStrength})`); activeConditions.push('near_resistance'); }
  if (!sr.nearSupport && !sr.nearResistance) { bull -= 0.5; bear -= 0.5; log.push('Mid-range'); }

  // â”€â”€ Volume Analysis â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const vol = extraData.vol || computeVolume(priceHistory);
  if (vol.highVolume) {
    const w = getConditionWeight('high_volume', 1.5); bull += w; bear += w;
    log.push(`Hi vol (${vol.volumeScore.toFixed(1)}x)`); activeConditions.push('high_volume');
  } else if (vol.lowVolume) {
    bull -= 1; bear -= 1; log.push(`Lo vol (${vol.volumeScore.toFixed(1)}x)`); activeConditions.push('low_volume');
  }
  if (vol.risingWithPrice)  { bull += getConditionWeight('volume_confirming', 1.5); log.push('Vol confirms bull'); activeConditions.push('volume_confirming'); }
  if (vol.fallingWithPrice) { bear += getConditionWeight('volume_confirming', 1.5); log.push('Vol confirms bear'); activeConditions.push('volume_confirming'); }
  if (vol.divergingFromPrice) {
    if (vol.priceChange5 > 0) { bull -= 1.5; log.push('Vol divergingâ†‘'); activeConditions.push('volume_diverging'); }
    else                      { bear -= 1.5; log.push('Vol divergingâ†“'); activeConditions.push('volume_diverging'); }
  }

  // â”€â”€ Legacy FVG (near gap) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const fvgData = extraData.fvg || detectFairValueGaps(priceHistory);
  if (fvgData.nearBullishFVG) { bull += getConditionWeight('fvg_bullish', 1.5); log.push('In bullish FVG'); activeConditions.push('fvg_bullish'); }
  if (fvgData.nearBearishFVG) { bear += getConditionWeight('fvg_bearish', 1.5); log.push('In bearish FVG'); activeConditions.push('fvg_bearish'); }

  // â”€â”€ Standard Indicators â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (rsi < 40)        { const w = getConditionWeight('rsi_oversold_bull', 2);    bull += w; log.push(`RSI bull ${rsi.toFixed(0)}`); activeConditions.push('rsi_oversold_bull'); }
  else if (rsi > 60)   { const w = getConditionWeight('rsi_overbought_bear', 2);  bear += w; log.push(`RSI bear ${rsi.toFixed(0)}`); activeConditions.push('rsi_overbought_bear'); }
  if (stoch < 30)      { const w = getConditionWeight('stoch_oversold_bull', 2);  bull += w; log.push('Stoch OS'); activeConditions.push('stoch_oversold_bull'); }
  else if (stoch > 70) { const w = getConditionWeight('stoch_overbought_bear', 2);bear += w; log.push('Stoch OB'); activeConditions.push('stoch_overbought_bear'); }
  if (macd > 0)        { const w = getConditionWeight('macd_bull', 1); bull += w; log.push('MACD bull'); activeConditions.push('macd_bull'); }
  else                 { const w = getConditionWeight('macd_bear', 1); bear += w; log.push('MACD bear'); activeConditions.push('macd_bear'); }
  if (ema_align)       { const w = getConditionWeight('ema_bull_align', 2); bull += w; log.push('EMA bull'); activeConditions.push('ema_bull_align'); }
  else                 { const w = getConditionWeight('ema_bear_align', 1); bear += w; log.push('EMA bear'); activeConditions.push('ema_bear_align'); }
  if (momentum > 0)    { const w = getConditionWeight('momentum_up', 1);   bull += w; activeConditions.push('momentum_up'); }
  else                 { const w = getConditionWeight('momentum_down', 1);  bear += w; activeConditions.push('momentum_down'); }

  if (isWorst) { bull -= 1.5; bear -= 1.5; log.push('âš  Worst hour'); activeConditions.push('worst_hour'); }
  if (isBest)  { bull += 1;   bear += 1;   log.push('âœ“ Best hour');  activeConditions.push('best_hour'); }

  // â”€â”€ Learned hour weight (from actual trade outcomes by UTC hour) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const hourAdj = getHourWeight(hourUTC);
  if (hourAdj !== 0) {
    bull += hourAdj; bear += hourAdj;
    log.push(`Hour ${hourUTC} adj: ${hourAdj > 0 ? '+' : ''}${hourAdj.toFixed(1)}`);
  }

  // â”€â”€ Price zone confidence â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const zoneAdj = getPriceZoneWeight(price);
  if (zoneAdj !== 0) {
    bull += zoneAdj; bear += zoneAdj;
    log.push(`Zone ~${Math.round(price/25)*25} adj: ${zoneAdj > 0 ? '+' : ''}${zoneAdj.toFixed(1)}`);
  }

  // â”€â”€ Combo bonuses (best condition pairs from history) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Check top combos: MTF + liquidity sweep, BOS + HTF, discount + sweep
  const comboPairs = [
    ['mtf_aligned_bull','liquidity_sweep_bull'],
    ['mtf_aligned_bear','liquidity_sweep_bear'],
    ['bos_bull','htf_confirmed'],
    ['bos_bear','htf_confirmed'],
    ['discount_zone','liquidity_sweep_bull'],
    ['premium_zone','liquidity_sweep_bear'],
  ];
  for (const [c1, c2] of comboPairs) {
    if (activeConditions.includes(c1) && activeConditions.includes(c2)) {
      const bonus = getComboBonus(c1, c2);
      if (bonus > 0) {
        if (c1.includes('bull') || c2.includes('bull') || c1 === 'discount_zone') bull += bonus;
        else bear += bonus;
        log.push(`Combo ${c1.split('_')[0]}+${c2.split('_')[0]}: +${bonus}`);
      }
    }
  }

  // â”€â”€ DXY Context (USD strength inversely correlates with gold) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const ctx = performance.marketContext;
  if (ctx.dxyBull === true)  {
    bear += 1.5; log.push('DXY bull â†’ gold bearish'); activeConditions.push('dxy_bull');
  } else if (ctx.dxyBull === false) {
    bull += 1.5; log.push('DXY bear â†’ gold bullish'); activeConditions.push('dxy_bear');
  }

  // â”€â”€ News Caution: raise the bar within 2hrs of high-impact events â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (ctx.newsWarning) {
    bull -= 1; bear -= 1;
    log.push(`âš  News event near: ${ctx.newsEvents.map(e=>e.title).slice(0,2).join(', ')}`);
    activeConditions.push('news_caution');
  }

  // â”€â”€ ATR volatility context â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (adaptiveTarget.atrRatio > 1.8) {
    // Very high volatility â€” require higher conviction
    log.push(`High volatility (ATR ${adaptiveTarget.atrRatio?.toFixed(1)}x)`);
    activeConditions.push('high_volatility');
  } else if (adaptiveTarget.atrRatio < 0.6) {
    log.push(`Low volatility (ATR ${adaptiveTarget.atrRatio?.toFixed(1)}x)`);
    activeConditions.push('low_volatility');
  }

  // Symmetric trend alignment
  if (trend === 'bull') { bull += 1; log.push('Trend bull'); }
  else                  { bear += 1; log.push('Trend bear'); }

  // Symmetric performance feedback
  const buyPerf = performance.byType[`${tradeType}_buy`];
  if (buyPerf && (buyPerf.wins + buyPerf.losses) >= 5) {
    const wr = buyPerf.wins / (buyPerf.wins + buyPerf.losses);
    if (wr > 0.5)  { bull += 1;   log.push(`AI: buy WR ${(wr*100).toFixed(0)}%âœ“`); }
    if (wr < 0.3)  { bull -= 1.5; log.push(`AI: buy WR ${(wr*100).toFixed(0)}%âœ—`); }
  }
  const sellPerf = performance.byType[`${tradeType}_sell`];
  if (sellPerf && (sellPerf.wins + sellPerf.losses) >= 5) {
    const wr = sellPerf.wins / (sellPerf.wins + sellPerf.losses);
    if (wr > 0.5)  { bear += 1;   log.push(`AI: sell WR ${(wr*100).toFixed(0)}%âœ“`); }
    if (wr < 0.3)  { bear -= 1.5; log.push(`AI: sell WR ${(wr*100).toFixed(0)}%âœ—`); }
  }

  // Higher bar when MTF structure is active â€” require stronger conviction
  const hasMTFSignal = mtf.mtfAlignedBull || mtf.mtfAlignedBear || mtf.recentSweepBull || mtf.recentSweepBear;
  const topScore   = Math.max(bull, bear);
  const confidence = Math.min(topScore / 10, 1);

  // Type-specific minimum score requirements:
  // - scalp: fires frequently, lower bar, escalates with losses
  // - intraday: requires good session quality (London/NY) and slightly higher score
  // - day: requires HTF alignment; medium-high score
  // - swing: requires full MTF alignment (D1+H4+H1); highest score threshold
  let minScore;
  if (tradeType === 'swing') {
    // Swing needs full multi-timeframe alignment â€” only the best setups
    if (!htf.fullBullAlign && !htf.fullBearAlign) {
      return { action:'wait', tradeType, reason:`Swing needs full HTF align (D1+H4+H1) | ${log.join(' Â· ')}`, confidence, bullScore:bull, bearScore:bear };
    }
    minScore = performance.consecutiveLosses >= 3 ? 8 : 7;
  } else if (tradeType === 'day') {
    // Day trades need at least basic HTF confirmation
    if (!htf.htfBull && !htf.htfBear) {
      return { action:'wait', tradeType, reason:`Day trade needs HTF confirmation | ${log.join(' Â· ')}`, confidence, bullScore:bull, bearScore:bear };
    }
    minScore = performance.consecutiveLosses >= 3 ? 7 : 5;
  } else if (tradeType === 'intraday') {
    // Intraday works best during London/NY sessions
    const goodSession = isGoodSession();
    if (!goodSession) {
      return { action:'wait', tradeType, reason:`Intraday: outside London/NY session (hour ${hourUTCnow} UTC) | ${log.join(' Â· ')}`, confidence, bullScore:bull, bearScore:bear };
    }
    minScore = performance.consecutiveLosses >= 3 ? 6 : 4;
  } else {
    // scalp â€” original logic
    minScore = performance.consecutiveLosses >= 3 ? 6 : hasMTFSignal ? 4 : 3;
  }

  if (topScore < minScore) return { action:'wait', tradeType, reason:`Score ${topScore.toFixed(1)} < ${minScore} [${tradeType}] | ${log.join(' Â· ')}`, confidence, bullScore:bull, bearScore:bear };

  const action = bull >= bear ? 'buy' : 'sell';
  return makeDecision(action, `[${action.toUpperCase()}] B${bull.toFixed(1)}/S${bear.toFixed(1)} | ${log.join(' Â· ')}`, confidence, activeConditions);
}

module.exports = {
  fetchLivePrice, pushPrice, getHistory, getPushCount, refreshHTFBars,
  computeIndicators, computeSRLevels, computeVolume, computeHTF,
  computeMTFStructure,
  detectFairValueGaps, detectBreakOfStructure, detectLiquiditySweep,
  decide, recordOutcome, resetLosses, getPerformanceSummary,
  detectICC, isGoodSession, checkSwingReentry,
  getLotSize, LOT_PROGRESSION, BASE_LOT,
  TRADE_TARGETS, YOUR_PATTERNS,
  MARKET_CLOSE_HOUR_UTC, MARKET_OPEN_HOUR_UTC,
  MAX_LOSS_PER_TRADE, updateSpread, getSpreadScore,
  getSwingBias, SWING_BIAS,
  seedPerformanceFromHistory, getPerformanceSnapshot, mergePerformanceSnapshot,
  getAdaptiveTargets, refreshMarketContext,
};
