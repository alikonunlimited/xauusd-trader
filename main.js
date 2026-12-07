'use strict';
require('dotenv').config();

const express = require('express');
const cron = require('node-cron');
const path = require('path');
const fetch = require('node-fetch');
const {
  fetchLivePrice, pushPrice, getHistory, getPushCount, refreshHTFBars,
  computeIndicators, computeSRLevels, computeVolume, computeHTF,
  decide, recordOutcome, getPerformanceSummary,
  detectICC, isGoodSession, checkSwingReentry,
  getLotSize, BASE_LOT, TRADE_TARGETS,
  MARKET_CLOSE_HOUR_UTC, MARKET_OPEN_HOUR_UTC, MAX_LOSS_PER_TRADE,
  updateSpread,
  seedPerformanceFromHistory, getPerformanceSnapshot, mergePerformanceSnapshot,
} = require('./engine');
const { ensureHeaders, logTrade, logDailySummary } = require('./sheets');
const setups = require('./setups');   // proven setups (2026-12-05)
// TRADER_MODE=proven (default): trade only the tested setups in setups.js, fixed risk, capped.
// TRADER_MODE=legacy: the old every-20-seconds scoring engine (kept, not erased).
const TRADER_MODE = (process.env.TRADER_MODE || 'proven').toLowerCase();
const { runWeeklyReview } = require('./weekly_review');
const {
  initDB, saveTrade, saveEquity, saveDailySummary,
  loadTrades, loadEquityHistory,
  saveEngineState, loadEngineState,
  savePriceHistory, loadPriceHistory,   // â† NEW: HTF persistence
} = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const STARTING_BALANCE = parseFloat(process.env.STARTING_BALANCE || 10000);
const ANALYSIS_INTERVAL_SEC = parseInt(process.env.ANALYSIS_INTERVAL_SECONDS || 20);
const DAILY_LOSS_LIMIT = parseFloat(process.env.DAILY_LOSS_LIMIT || 200);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const state = {
  balance: STARTING_BALANCE,
  trades: [],
  openTrades: [],
  currentPrice: 0,
  priceSource: 'unknown',
  currentSpread: 0,
  equityHistory: [STARTING_BALANCE],
  log: [],
  stats: { skipped:0, buys:0, sells:0, tpHits:0, slHits:0, manualCloses:0, scalps:0, intradays:0, days:0, swings:0 },
  startedAt: new Date().toISOString(),
  lastAnalysis: null,
  keepAliveHits: 0,
  dbConnected: false,
  consecutiveWins: 0,
  currentLotSize: BASE_LOT,
  dailyPL: 0,
  dailyPaused: false,
  dailyResetDate: new Date().toDateString(),
  performanceSummary: null,
  srLevels: null,
  volumeData: null,
  htfData: null,
  lastSwingTrade: null,
};

// Phone alert (ntfy) for proven-setup trades only — set NTFY_TOPIC on Render to turn it on; nothing is sent without it
async function notify(title, msg, tags = 'chart_with_upwards_trend') {
  const topic = process.env.NTFY_TOPIC; if (!topic) return;
  try { await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, { method: 'POST', body: msg, headers: { Title: title, Tags: tags } }); } catch (e) { console.log(`[ntfy] ${e.message}`); }
}

function addLog(msg, type = 'info') {
  const entry = { ts: new Date().toISOString(), msg, type };
  state.log.unshift(entry);
  if (state.log.length > 300) state.log.pop();
  console.log(`[${type.toUpperCase()}] ${msg}`);
}

function checkDailyReset() {
  const today = new Date().toDateString();
  if (today !== state.dailyResetDate) {
    state.dailyPL = 0;
    state.dailyPaused = false;
    state.dailyResetDate = today;
    addLog('New day â€” daily P&L reset. Trading resumed.', 'info');
  }
}

function openPosition(decision, price) {
  const trade = {
    id: state.trades.length + state.openTrades.length + 1,
    type: decision.action,
    tradeType: decision.tradeType,
    entry: price,
    tp: decision.tp,
    sl: decision.sl,
    lots: decision.lots,
    openTime: new Date().toISOString(),
    reason: decision.reason,
    confidence: decision.confidence,
    conditions: decision.conditions || [],
    rule: decision.rule, signalKey: decision.signalKey, expiresAt: decision.expiresAt, mode: TRADER_MODE,
  };
  state.openTrades.push(trade);
  if (decision.action === 'buy') state.stats.buys++;
  else state.stats.sells++;
  if (decision.tradeType === 'scalp') state.stats.scalps++;
  else if (decision.tradeType === 'intraday') state.stats.intradays++;
  else if (decision.tradeType === 'day') state.stats.days++;
  else state.stats.swings++;
  if (trade.rule) notify(`Paper trade: ${decision.action.toUpperCase()} gold (${setups.RULES[trade.rule].name})`, `Entry $${price} · stop $${decision.sl} · target $${decision.tp} · ${decision.lots} lots\n${String(decision.reason).replace(/ #key=\S+/, '')}\nPaper money only — forward test.`);
  addLog(`ENTER ${decision.tradeType.toUpperCase()} ${decision.action.toUpperCase()} @ $${price} | TP $${decision.tp} | SL $${decision.sl} | Lots ${decision.lots} | Conf ${(decision.confidence*100).toFixed(0)}%`, 'trade');
}

async function closePosition(trade, price, reason) {
  const pips = trade.type === 'buy' ? price - trade.entry : trade.entry - price;
  const pl = parseFloat((pips * 100 * trade.lots).toFixed(2));
  const isWin = pl > 0;
  const closed = { ...trade, exit: price, pl, isWin, closeTime: new Date().toISOString(), closeReason: reason };
  state.openTrades = state.openTrades.filter(t => t.id !== trade.id);
  state.trades.push(closed);
  state.balance = parseFloat((state.balance + pl).toFixed(2));
  state.dailyPL = parseFloat((state.dailyPL + pl).toFixed(2));
  state.equityHistory.push(state.balance);

  if (isWin) { state.consecutiveWins++; state.currentLotSize = TRADER_MODE === 'legacy' ? getLotSize(state.consecutiveWins) : BASE_LOT; }
  else { state.consecutiveWins = 0; state.currentLotSize = BASE_LOT; }

  recordOutcome(closed);
  state.performanceSummary = getPerformanceSummary();

  // Swing re-entry tracking
  if (closed.tradeType === 'swing' && closed.isWin) {
    state.lastSwingTrade = { direction: closed.type, closeTime: new Date(), closePrice: price };
    addLog('Swing TP hit â€” monitoring for re-entry (Mom+HTF+Vol required)', 'info');
  }

  if (state.dailyPL <= -DAILY_LOSS_LIMIT && !state.dailyPaused) {
    state.dailyPaused = true;
    addLog(`Daily loss limit -$${DAILY_LOSS_LIMIT} hit. Paused until tomorrow.`, 'error');
  }

  if (reason === 'TP') state.stats.tpHits++;
  else if (reason === 'SL') state.stats.slHits++;
  else state.stats.manualCloses++;

  if (trade.rule) notify(`Paper trade closed: ${isWin ? 'WIN' : 'LOSS'} ${pl >= 0 ? '+' : ''}$${pl}`, `${setups.RULES[trade.rule].name} ${trade.type.toUpperCase()} · ${reason} at $${price} · paper balance $${state.balance.toFixed(2)}`, isWin ? 'white_check_mark' : 'x');
  const selfNote = !isWin ? ` | AI recording loss: [${trade.conditions?.join(',')||''}]` : '';
  addLog(`EXIT ${closed.tradeType.toUpperCase()} ${closed.type.toUpperCase()} @ $${price} | ${reason} | P&L: ${pl>=0?'+':''}$${pl} | Daily: ${state.dailyPL>=0?'+':''}$${state.dailyPL}${selfNote}`, isWin ? 'win' : 'loss');
  await Promise.all([saveTrade(closed), saveEquity(state.balance), logTrade(closed)]);
}

async function priceTick() {
  const result = await fetchLivePrice();
  const { price, source } = result;
  state.currentPrice = price;
  state.priceSource = source;
  if (result.spread) state.currentSpread = result.spread;
  if (source === 'simulated') return;   // never move the price history or hit a stop/target on a made-up price (all feeds down)
  pushPrice(price);

  const hourUTC = new Date().getUTCHours();
  for (const trade of [...state.openTrades]) {
    if (!trade.rule) continue;
    const why = setups.mustClose(trade);
    if (why) await closePosition(trade, price, why);
  }
  if (hourUTC === MARKET_CLOSE_HOUR_UTC && state.openTrades.some(t => !t.rule)) {
    addLog(`Market close â€” force closing ${state.openTrades.length} trades`, 'info');
    for (const trade of [...state.openTrades]) if (!trade.rule) await closePosition(trade, price, 'MarketClose');
    return;
  }

  for (const trade of [...state.openTrades]) {
    if (trade.type === 'buy') {
      if (price >= trade.tp) await closePosition(trade, price, 'TP');
      else if (price <= trade.sl) await closePosition(trade, price, 'SL');
    } else {
      if (price <= trade.tp) await closePosition(trade, price, 'TP');
      else if (price >= trade.sl) await closePosition(trade, price, 'SL');
    }
  }
}

// ── PROVEN SETUPS cycle: looks for a tested setup only when a candle has just closed; otherwise waits ──
state.proven = { mode: TRADER_MODE, lastCheck: null, lastSignals: [], lastSkip: null, candleError: null };
async function provenCycle(price) {
  const now = Date.now();
  let candles;
  try { candles = await setups.getCandles(now); state.proven.candleError = setups._cache().error; }
  catch (e) { state.proven.candleError = e.message; addLog(`Proven setups: candle data unavailable (${e.message}) — no new trades`, 'wait'); return; }
  const signals = setups.findSignals(candles, now);
  state.proven.lastCheck = new Date(now).toISOString();
  state.proven.lastSignals = signals.map(s => `${s.rule} ${s.dir}: ${s.why}`);
  if (!signals.length) { state.stats.skipped++; return; }   // nothing set up — that is the normal state
  const today = new Date().toISOString().slice(0, 10);
  const all = [...state.trades, ...state.openTrades];
  // signal ids survive restarts inside the saved reason text ("#key=..."); the database has no column for them
  const keyOf = t => t.signalKey || ((String(t.reason || '').match(/#key=(\S+)/) || [])[1]);
  const takenKeys = new Set(all.map(keyOf).filter(Boolean));
  const isProven = t => t.rule || /#key=/.test(String(t.reason || ''));
  const dayOf = t => { const d = new Date(t.openTime); return isNaN(d) ? '' : d.toISOString().slice(0, 10); };
  const entriesToday = all.filter(t => isProven(t) && dayOf(t) === today).length;
  for (const sig of signals) {
    const p = setups.plan(sig, price, { priceSource: state.priceSource, openTrades: state.openTrades, takenKeys, entriesToday });
    if (p.skip) { const msg = `${sig.rule}: ${p.skip}`; if (state.proven.lastSkip !== msg) addLog(`SETUP ${sig.rule} ${sig.dir.toUpperCase()} seen but skipped — ${p.skip}`, 'wait'); state.proven.lastSkip = msg; continue; }   // log each skip once, not every 20 s
    openPosition(p.order, price);
    takenKeys.add(sig.key);
  }
}

async function analysisCycle() {
  try {
    checkDailyReset();
    await priceTick();
    if (state.dailyPaused) { addLog(`Paused â€” daily limit. P&L: $${state.dailyPL}`, 'wait'); return; }

    const price = state.currentPrice;
    const history = getHistory();
    const inds = computeIndicators(price, history);
    const hourUTC = new Date().getUTCHours();

    const sr = computeSRLevels(price, history);
    const vol = computeVolume(history);
    await refreshHTFBars();   // real 5m bars, cached 5 min
    const htf = computeHTF(price, history);
    state.srLevels = sr;
    state.volumeData = vol;
    state.htfData = htf;

    const extraData = { sr, vol, htf, spread: state.currentSpread };

    // â”€â”€ NEW: Persist price history every 5 minutes so HTF survives restarts â”€â”€
    if (!global.lastPriceSave || Date.now() - global.lastPriceSave > 120000) {
      global.lastPriceSave = Date.now();
      // Save only the ticks added since the last save (it used to re-insert the last 4500 every time,
      // filling the table with overlapping copies that came back out of order on restart).
      const historySnapshot = getHistory();
      const fresh = Math.min(getPushCount() - (global.lastSavedPushCount || 0), historySnapshot.length, 4500);
      if (fresh > 0) {
        global.lastSavedPushCount = getPushCount();
        savePriceHistory(historySnapshot.slice(-fresh)).catch(() => {});
      }
    }

    const runTradeType = async (tradeType) => {
      if (!state.openTrades.find(t => t.tradeType === tradeType)) {
        const dec = decide(price, inds, hourUTC, state.consecutiveWins, tradeType, extraData);
        if (dec.action !== 'wait') openPosition(dec, price);
        else { state.stats.skipped++; addLog(`${tradeType.toUpperCase()} WAIT | ${dec.reason}`, 'wait'); }
      } else {
        const t = state.openTrades.find(t => t.tradeType === tradeType);
        const u = t.type==='buy' ? (price-t.entry)*100*t.lots : (t.entry-price)*100*t.lots;
        addLog(`${tradeType.toUpperCase()} HOLD ${t.type.toUpperCase()} | Unreal ${u>=0?'+':''}$${u.toFixed(2)}`, 'hold');
      }
    };

    if (TRADER_MODE === 'proven') await provenCycle(price);
    else {
    await runTradeType('scalp');
    await runTradeType('intraday');
    await runTradeType('day');
    await runTradeType('swing');
    }

    // Swing re-entry check (legacy mode only)
    if (TRADER_MODE === 'legacy' && state.lastSwingTrade && !state.openTrades.find(t => t.tradeType === 'swing')) {
      const timeSinceClose = (Date.now() - state.lastSwingTrade.closeTime) / 1000 / 60;
      if (timeSinceClose < 60) {
        const reentry = checkSwingReentry(price, history, state.lastSwingTrade.direction, htf, vol);
        if (reentry.shouldReenter) {
          const dec = decide(price, inds, hourUTC, state.consecutiveWins, 'swing', extraData);
          if (dec.action === state.lastSwingTrade.direction) {
            addLog(`SWING RE-ENTRY â€” ${reentry.reason}`, 'trade');
            openPosition({ ...dec, reason: `[RE-ENTRY] ${dec.reason}` }, price);
            state.lastSwingTrade = null;
          }
        }
      } else {
        state.lastSwingTrade = null;
      }
    }

    state.lastAnalysis = {
      ts: new Date().toISOString(), price, hourUTC,
      priceSource: state.priceSource,
      consecutiveWins: state.consecutiveWins,
      currentLotSize: state.currentLotSize,
      dailyPL: state.dailyPL,
      dailyPaused: state.dailyPaused,
      sr: { nearSupport: sr.nearSupport, nearResistance: sr.nearResistance, srStrength: sr.srStrength },
      vol: { highVolume: vol.highVolume, lowVolume: vol.lowVolume, volumeScore: vol.volumeScore },
      htf: { htfBull: htf.htfBull, htfBear: htf.htfBear, h1_rsi: htf.h1_rsi },
      performance: state.performanceSummary,
    };

  } catch (err) { addLog(`Analysis error: ${err.message}`, 'error'); }
}

app.post('/api/test-trade', async (req, res) => {
  try {
    const price = state.currentPrice || 4289;
    const closed = {
      id: 99999, type: 'buy', tradeType: 'scalp',
      entry: price, exit: parseFloat((price+3).toFixed(2)),
      tp: parseFloat((price+3).toFixed(2)), sl: parseFloat((price-0.75).toFixed(2)),
      lots: 0.01, pl: 0.30, isWin: true,
      openTime: new Date().toISOString(), closeTime: new Date().toISOString(),
      closeReason: 'TEST', reason: 'TEST TRADE', confidence: 1.0, conditions: [],
    };
    state.trades.push(closed);
    state.balance = parseFloat((state.balance + 0.30).toFixed(2));
    state.equityHistory.push(state.balance);
    addLog('Test trade executed', 'info');
    await Promise.all([saveTrade(closed), saveEquity(state.balance), logTrade(closed)]);
    res.json({ ok: true, trade: closed });
  } catch (err) { res.json({ ok: false, error: err.message }); }
});

function startKeepAlive() {
  const pingUrl = process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL}/health` : null;
  if (!pingUrl) return;
  setInterval(async () => {
    try { await fetch(pingUrl, { timeout: 10000 }); state.keepAliveHits++; }
    catch (e) { console.warn(`[KeepAlive] ${e.message}`); }
  }, 4 * 60 * 1000);
}

function computeStats() {
  const t = state.trades;
  if (!t.length) return null;
  const wins=t.filter(x=>x.isWin), losses=t.filter(x=>!x.isWin);
  const totalPL=t.reduce((a,x)=>a+x.pl,0);
  const avgWin=wins.length?wins.reduce((a,x)=>a+x.pl,0)/wins.length:0;
  const avgLoss=losses.length?losses.reduce((a,x)=>a+x.pl,0)/losses.length:0;
  const grossW=wins.reduce((a,x)=>a+x.pl,0);
  const grossL=Math.abs(losses.reduce((a,x)=>a+x.pl,0));
  const pf=grossL>0?grossW/grossL:null;
  let peak=STARTING_BALANCE,mdd=0;
  state.equityHistory.forEach(e=>{if(e>peak)peak=e;const dd=(peak-e)/peak*100;if(dd>mdd)mdd=dd;});
  let maxWS=0,maxLS=0,curWS=0,curLS=0;
  t.forEach(x=>{if(x.isWin){curWS++;curLS=0;maxWS=Math.max(maxWS,curWS);}else{curLS++;curWS=0;maxLS=Math.max(maxLS,curLS);}});
  const scalps=t.filter(x=>x.tradeType==='scalp');
  const intradays=t.filter(x=>x.tradeType==='intraday');
  const days=t.filter(x=>x.tradeType==='day');
  const swings=t.filter(x=>x.tradeType==='swing');
  return {
    total:t.length,wins:wins.length,losses:losses.length,
    winRate:(wins.length/t.length*100).toFixed(1),
    totalPL:totalPL.toFixed(2),avgWin:avgWin.toFixed(2),avgLoss:avgLoss.toFixed(2),
    rr:avgLoss!==0?Math.abs(avgWin/avgLoss).toFixed(2):null,
    pf:pf?pf.toFixed(2):null,
    best:Math.max(...t.map(x=>x.pl)).toFixed(2),worst:Math.min(...t.map(x=>x.pl)).toFixed(2),
    mdd:mdd.toFixed(1),maxWinStreak:maxWS,maxLossStreak:maxLS,
    scalpsTotal:scalps.length,intradaysTotal:intradays.length,daysTotal:days.length,swingsTotal:swings.length,
    scalpWinRate:scalps.length?(scalps.filter(x=>x.isWin).length/scalps.length*100).toFixed(1):null,
    intradayWinRate:intradays.length?(intradays.filter(x=>x.isWin).length/intradays.length*100).toFixed(1):null,
    dayWinRate:days.length?(days.filter(x=>x.isWin).length/days.length*100).toFixed(1):null,
    swingWinRate:swings.length?(swings.filter(x=>x.isWin).length/swings.length*100).toFixed(1):null,
  };
}

app.get('/api/state', (req, res) => {
  res.json({
    balance:state.balance,currentPrice:state.currentPrice,priceSource:state.priceSource,
    currentSpread:state.currentSpread,
    openTrades:state.openTrades,equityHistory:state.equityHistory,
    recentLog:state.log.slice(0,60),stats:computeStats(),
    activityStats:state.stats,lastAnalysis:state.lastAnalysis,
    startedAt:state.startedAt,tradeCount:state.trades.length,
    keepAliveHits:state.keepAliveHits,dbConnected:state.dbConnected,
    consecutiveWins:state.consecutiveWins,currentLotSize:state.currentLotSize,
    dailyPL:state.dailyPL,dailyPaused:state.dailyPaused,dailyLossLimit:DAILY_LOSS_LIMIT,
    performanceSummary:state.performanceSummary,
    srLevels:state.srLevels,volumeData:state.volumeData,htfData:state.htfData,
    mode:TRADER_MODE, proven:state.proven,
  });
});

app.get('/api/trades',(req,res)=>{
  const page=parseInt(req.query.page||1),limit=parseInt(req.query.limit||50);
  res.json({trades:[...state.trades].reverse().slice((page-1)*limit,page*limit),total:state.trades.length,page,limit});
});

app.get('/api/performance',(req,res)=>res.json(getPerformanceSummary()));

app.post('/api/close',async(req,res)=>{
  const trade=req.body.id?state.openTrades.find(t=>t.id===req.body.id):state.openTrades[0];
  if(!trade)return res.json({ok:false,message:'No open position'});
  await closePosition(trade,state.currentPrice,'Manual');
  res.json({ok:true});
});

app.post('/api/closeAll',async(req,res)=>{
  for(const trade of [...state.openTrades])await closePosition(trade,state.currentPrice,'Manual');
  res.json({ok:true});
});

app.post('/api/resetLosses', (req, res) => {
  try {
    const { resetLosses } = require('./engine');
    resetLosses();
    state.performanceSummary = getPerformanceSummary();
    addLog('Consecutive loss counter reset â€” trading resumed', 'info');
    res.json({ ok: true, message: 'Loss counter reset to 0' });
  } catch(e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/health',(req,res)=>res.json({ok:true,uptime:process.uptime(),trades:state.trades.length,balance:state.balance,dailyPL:state.dailyPL,dailyPaused:state.dailyPaused,priceSource:state.priceSource}));

// â”€â”€ Weekly self-review: every Sunday at midnight UTC â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
cron.schedule('0 0 * * 0', async () => {
  await runWeeklyReview(null, addLog);
}, { timezone: 'UTC' });

cron.schedule('0 0 * * *',async()=>{
  const today=new Date().toLocaleDateString('en-US');
  const todayTrades=state.trades.filter(x=>new Date(x.closeTime).toLocaleDateString('en-US')===today);
  if(!todayTrades.length)return;
  const wins=todayTrades.filter(x=>x.isWin),losses=todayTrades.filter(x=>!x.isWin),pls=todayTrades.map(x=>x.pl);
  const data={
    date:new Date().toISOString().split('T')[0],trades:todayTrades.length,
    wins:wins.length,losses:losses.length,
    winRate:(wins.length/todayTrades.length*100).toFixed(1),
    grossPL:pls.reduce((a,b)=>a+b,0).toFixed(2),balance:state.balance.toFixed(2),
    avgWin:wins.length?(wins.reduce((a,x)=>a+x.pl,0)/wins.length).toFixed(2):0,
    avgLoss:losses.length?(losses.reduce((a,x)=>a+x.pl,0)/losses.length).toFixed(2):0,
    best:Math.max(...pls).toFixed(2),worst:Math.min(...pls).toFixed(2),
  };
  await Promise.all([saveDailySummary(data),logDailySummary(state)]);
  addLog(`Daily summary â€” ${todayTrades.length} trades, P&L: $${data.grossPL}`,'info');
},{timezone:'UTC'});

async function start() {
  console.log('XAU/USD AI Trader v4 â€” ICC Strategy (Trades By Sci) + Self-Learning');
  app.listen(PORT,'0.0.0.0',async()=>{
    console.log(`[Server] Port ${PORT}`);
    await initDB();
    state.dbConnected=true;
    const [savedTrades,savedEquity]=await Promise.all([loadTrades(),loadEquityHistory()]);
    if(savedTrades.length){
      state.trades=savedTrades;
      state.balance=savedTrades.reduce((a,t)=>a+t.pl,STARTING_BALANCE);
      let streak=0;
      for(let i=savedTrades.length-1;i>=0;i--){if(savedTrades[i].isWin)streak++;else break;}
      state.consecutiveWins=streak;
      state.currentLotSize=getLotSize(streak);
      savedTrades.forEach(t=>recordOutcome(t));
      state.performanceSummary=getPerformanceSummary();
      addLog(`Restored ${savedTrades.length} trades | $${state.balance.toFixed(2)} | AI re-learned`,'info');
    }
    if(savedEquity.length)state.equityHistory=[STARTING_BALANCE,...savedEquity];

    // Seed AI weights from 1,494 historical trades before live learning takes over
    seedPerformanceFromHistory(require('./historical_seed.json'));
    addLog('Historical seed loaded â€” AI pre-trained on 1,494 real trades', 'info');

    // Restore AI learning from previous live sessions (takes priority over seed)
    const savedState = await loadEngineState();
    if (savedState) {
      mergePerformanceSnapshot(savedState);
      addLog(`[Perf] Restored: ${savedState.totalTrades} trades, ${savedState.consecutiveLosses} consec losses`, 'info');
    }

    // â”€â”€ NEW: Reload price history so HTF is ready immediately after restart â”€â”€
    const savedPrices = await loadPriceHistory();
    if (savedPrices.length > 0) {
      savedPrices.forEach(p => pushPrice(p));
      global.lastSavedPushCount = getPushCount();   // these are already in the DB
      addLog(`[STARTUP] Loaded ${savedPrices.length} prices from DB â€” HTF ready (htfHighâ‰ htfLow)`, 'info');
    } else {
      addLog('[STARTUP] No saved price history â€” HTF will build over ~4hrs of live ticks', 'info');
    }

    await ensureHeaders();
    const {price,source}=await fetchLivePrice();
    state.currentPrice=price;state.priceSource=source;pushPrice(price);
    addLog(`Live | $${price} from ${source} | ICC Strategy active | Daily limit: $${DAILY_LOSS_LIMIT}`,'info');
    setInterval(priceTick,5000);
    setInterval(analysisCycle,ANALYSIS_INTERVAL_SEC*1000);
    analysisCycle();
    startKeepAlive();
  });
}

start().catch(err=>{console.error('Fatal:',err);process.exit(1);});
