/* ============================================================
   Poker — Texas Hold'em (HTML/CSS/JS puro)
   ------------------------------------------------------------
   Regras:
   - 2 cartas fechadas por jogador; 5 comunitárias (flop 3, turn 1, river 1)
   - Rodadas de aposta: pré-flop, flop, turn, river, showdown
   - Blinds (small/big), ações: desistir, mesa, pagar, apostar/aumentar, all-in
   - Avaliação completa das mãos (carta alta -> royal flush)
   - Side pots quando há all-in com valores diferentes
   - IA com personalidades e blefe
   ============================================================ */

"use strict";

/* ------------------ Constantes ------------------ */
const SUITS = ["S", "H", "D", "C"];
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const RVAL = {};
RANKS.forEach((r, i) => (RVAL[r] = i + 2)); // 2..14 (A=14)

const START_CHIPS = 1000;
const SMALL_BLIND = 10;
const BIG_BLIND = 20;

// Personalidades da IA: aggr (agressividade), bluff (frequência de blefe), tight (quão exigente)
// Os três primeiros são os nomes pedidos (entram primeiro, em ordem); os demais
// completam mesas maiores. Cada um com uma personalidade diferente.
const AI_STYLES = [
  { name: "Neymar Jr", aggr: 1.35, bluff: 0.38, tight: 0.6 },                 // agressivo e blefador
  { name: "Luiz Inácio Lula da Silva", aggr: 1.0, bluff: 0.18, tight: 1.0 },  // equilibrado
  { name: "Carlos Vinício", aggr: 0.95, bluff: 0.1, tight: 1.1 },             // cauteloso
  { name: "Galvão Bueno", aggr: 1.1, bluff: 0.2, tight: 0.95 },               // empolgado
  { name: "Silvio Santos", aggr: 1.2, bluff: 0.3, tight: 0.8 },               // showman, arrisca
  { name: "Faustão", aggr: 0.9, bluff: 0.15, tight: 1.15 },                   // paciente
];

const CAT_NAMES = [
  "Carta alta", "Par", "Dois pares", "Trinca", "Sequência",
  "Flush", "Full house", "Quadra", "Straight flush",
];

/* ------------------ Estado ------------------ */
let P = null;
let busy = false;

/* ------------------ Utilidades ------------------ */
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildDeck() {
  const deck = [];
  let id = 0;
  for (const s of SUITS) for (const r of RANKS) {
    deck.push({ id: id++, rank: r, suit: s, v: RVAL[r], s: s });
  }
  return shuffle(deck);
}

function cardLabel(c) { return `${c.rank}${SUIT_SYMBOL[c.suit]}`; }

/* ============================================================
   AVALIAÇÃO DE MÃOS
   Retorna um array [categoria, ...desempates] comparável lexicograficamente.
   ============================================================ */
function evaluate5(cs) {
  const vs = cs.map((c) => c.v).sort((a, b) => b - a);
  const flush = cs.every((c) => c.s === cs[0].s);

  const cnt = {};
  vs.forEach((v) => (cnt[v] = (cnt[v] || 0) + 1));
  const groups = Object.keys(cnt)
    .map((v) => ({ v: +v, c: cnt[v] }))
    .sort((a, b) => b.c - a.c || b.v - a.v);

  // sequência (inclui roda A-2-3-4-5, onde o Ás vale 1)
  const uniq = [...new Set(vs)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq[0] === 14 && uniq[1] === 5 && uniq[4] === 2) straightHigh = 5;
  }

  if (flush && straightHigh) return [8, straightHigh];
  if (groups[0].c === 4) return [7, groups[0].v, groups[1].v];
  if (groups[0].c === 3 && groups[1].c === 2) return [6, groups[0].v, groups[1].v];
  if (flush) return [5, ...vs];
  if (straightHigh) return [4, straightHigh];
  if (groups[0].c === 3) return [3, groups[0].v, ...groups.slice(1).map((g) => g.v)];
  if (groups[0].c === 2 && groups[1].c === 2)
    return [2, Math.max(groups[0].v, groups[1].v), Math.min(groups[0].v, groups[1].v), groups[2].v];
  if (groups[0].c === 2) return [1, groups[0].v, ...groups.slice(1).map((g) => g.v)];
  return [0, ...vs];
}

function cmpScore(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

// combinações de 7 cartas tomadas 5 a 5 (índices)
const COMBOS_7_5 = (() => {
  const out = [];
  for (let a = 0; a < 7; a++)
    for (let b = a + 1; b < 7; b++)
      for (let c = b + 1; c < 7; c++)
        for (let d = c + 1; d < 7; d++)
          for (let e = d + 1; e < 7; e++) out.push([a, b, c, d, e]);
  return out;
})();

function evaluateBest(cards) {
  if (cards.length === 5) return evaluate5(cards);
  let best = null;
  for (const idx of COMBOS_7_5) {
    if (idx[4] >= cards.length) continue;
    const hand = idx.map((i) => cards[i]);
    const s = evaluate5(hand);
    if (!best || cmpScore(s, best) > 0) best = s;
  }
  return best;
}

function handName(score) {
  if (score[0] === 8 && score[1] === 14) return "Royal Flush";
  return CAT_NAMES[score[0]];
}

// Nomes das cartas em português (para explicar a mão)
const RANK_SING = {
  2: "Dois", 3: "Três", 4: "Quatro", 5: "Cinco", 6: "Seis", 7: "Sete",
  8: "Oito", 9: "Nove", 10: "Dez", 11: "Valete", 12: "Dama", 13: "Rei", 14: "Ás",
};
const RANK_PLUR = {
  2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
  11: "Valetes", 12: "Damas", 13: "Reis", 14: "Áses",
};
const rankPl = (v) => RANK_PLUR[v];

// Descrição didática da combinação a partir do score
function describeScore(score) {
  switch (score[0]) {
    case 8: return score[1] === 14 ? "Royal Flush" : "Straight Flush até " + RANK_SING[score[1]];
    case 7: return "Quadra de " + rankPl(score[1]);
    case 6: return "Full House (" + rankPl(score[1]) + " com " + rankPl(score[2]) + ")";
    case 5: return "Flush (carta alta " + RANK_SING[score[1]] + ")";
    case 4: return "Sequência até " + RANK_SING[score[1]];
    case 3: return "Trinca de " + rankPl(score[1]);
    case 2: return "Dois pares (" + rankPl(score[1]) + " e " + rankPl(score[2]) + ")";
    case 1: return "Par de " + rankPl(score[1]);
    default: return "Carta alta " + RANK_SING[score[1]];
  }
}

// Melhor mão de 5 cartas (de 5, 6 ou 7 cartas): retorna {score, cards}
function best5Of(cards) {
  if (cards.length < 5) return { score: null, cards: [] };
  const n = cards.length;
  let best = null, bestCards = null;
  const combo = [];
  const rec = (start) => {
    if (combo.length === 5) {
      const hand = combo.map((i) => cards[i]);
      const s = evaluate5(hand);
      if (!best || cmpScore(s, best) > 0) { best = s; bestCards = hand; }
      return;
    }
    for (let i = start; i < n; i++) { combo.push(i); rec(i + 1); combo.pop(); }
  };
  rec(0);
  return { score: best, cards: bestCards };
}

// Projetos: o que pode sair na próxima carta para melhorar a mão (só no flop/turn).
// Retorna [{cat, cards, count}] ordenado da melhor categoria para a menor.
function computeDraws(hole, community) {
  if (community.length < 3 || community.length >= 5) return [];
  const known = [...hole, ...community];
  const curCat = best5Of(known).score[0];
  const seen = new Set(known.map((c) => c.rank + c.suit));
  const buckets = {};
  for (const s of SUITS) for (const r of RANKS) {
    if (seen.has(r + s)) continue;
    const card = { rank: r, suit: s, v: RVAL[r], s };
    const newCat = best5Of([...known, card]).score[0];
    if (newCat > curCat && newCat >= 2) (buckets[newCat] = buckets[newCat] || []).push(card);
  }
  return Object.keys(buckets).map(Number).sort((a, b) => b - a)
    .map((cat) => ({ cat, cards: buckets[cat], count: buckets[cat].length }));
}

// Texto curto descrevendo quais cartas fecham aquela categoria
function describeDrawBucket(cat, cards) {
  if (cat === 5) {
    // flush: agrupa por naipe
    const suits = [...new Set(cards.map((c) => c.suit))];
    return suits.map((s) => `qualquer ${SUIT_SYMBOL[s]}`).join(" ou ");
  }
  if (cat >= 6) {
    // straight flush, quadra, full house: cartas específicas
    return cards.map((c) => c.rank + SUIT_SYMBOL[c.suit]).join(", ");
  }
  // sequência, trinca, dois pares: por valor
  const vals = [...new Set(cards.map((c) => c.v))].sort((a, b) => a - b);
  const names = vals.map((v) => RANK_SING[v]);
  return names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "");
}

/* ============================================================
   INÍCIO DO JOGO / MÃO
   ============================================================ */
function newGame(numOpponents, playerName) {
  busy = false;
  const n = Math.min(numOpponents, AI_STYLES.length); // nunca mais bots do que nomes
  const players = [
    { id: 0, name: playerName || "Você", isHuman: true, chips: START_CHIPS, style: null },
  ];
  for (let i = 0; i < n; i++) {
    players.push({ id: i + 1, name: AI_STYLES[i].name, isHuman: false, chips: START_CHIPS, style: AI_STYLES[i] });
  }
  players.forEach((p) => Object.assign(p, {
    hole: [], bet: 0, totalInvested: 0, inHand: false, allIn: false, acted: false, lastAction: "", out: false, revealed: false,
  }));

  P = {
    players,
    button: Math.floor(Math.random() * players.length),
    deck: [], community: [], stage: "preflop",
    currentBet: 0, minRaise: BIG_BLIND, toAct: -1,
    hand: 0, handOver: false, reveal: false, waitingHuman: false,
    preflopFirst: 0, flipId: null, revealStage: false,
  };
  showScreen("game");
  startHand();
}

function len() { return P.players.length; }
function activePlayers() { return P.players.filter((p) => p.inHand); }
function contenders() { return P.players.filter((p) => p.inHand && !p.allIn); }
function potTotal() { return P.players.reduce((s, p) => s + p.totalInvested, 0); }

// próximo índice (a partir de from+1) que satisfaça pred
function nextWith(from, pred) {
  for (let k = 1; k <= len(); k++) {
    const i = (from + k) % len();
    if (pred(P.players[i])) return i;
  }
  return -1;
}
// primeiro índice (a partir de start, inclusive) que satisfaça pred
function firstWith(start, pred) {
  for (let k = 0; k < len(); k++) {
    const i = (start + k) % len();
    if (pred(P.players[i])) return i;
  }
  return -1;
}
const canAct = (p) => p.inHand && !p.allIn;
const isAlive = (p) => !p.out;

function startHand() {
  // quem zerou as fichas sai
  P.players.forEach((p) => { if (p.chips <= 0) p.out = true; });
  const alive = P.players.filter(isAlive);
  if (alive.length <= 1) return gameOver(alive[0]);

  P.hand++;
  P.deck = buildDeck();
  P.community = [];
  P.stage = "preflop";
  P.currentBet = 0;
  P.minRaise = BIG_BLIND;
  P.handOver = false;
  P.reveal = false;
  P.waitingHuman = false;
  P.flipId = null;
  P.revealStage = false;
  P.players.forEach((p) => Object.assign(p, {
    hole: [], bet: 0, totalInvested: 0, inHand: !p.out, allIn: false, acted: false, lastAction: "", revealed: false, _winner: false,
  }));

  // botão vai para o próximo vivo
  P.button = nextWith(P.button, isAlive);

  // posições e blinds
  let sb, bb;
  if (alive.length === 2) {
    sb = P.button;                       // heads-up: botão é o small blind
    bb = nextWith(P.button, isAlive);
    P.preflopFirst = P.button;           // botão age primeiro no pré-flop
  } else {
    sb = nextWith(P.button, isAlive);
    bb = nextWith(sb, isAlive);
    P.preflopFirst = nextWith(bb, isAlive);
  }
  P.sb = sb; P.bb = bb;
  postBlind(P.players[sb], SMALL_BLIND);
  postBlind(P.players[bb], BIG_BLIND);
  P.currentBet = BIG_BLIND;
  P.minRaise = BIG_BLIND;

  // distribui 2 cartas para cada jogador na mão
  for (let n = 0; n < 2; n++) {
    let i = nextWith(P.button, (p) => p.inHand);
    for (let k = 0; k < alive.length; k++) {
      P.players[i].hole.push(P.deck.pop());
      i = nextWith(i, (p) => p.inHand);
    }
  }

  log(`--- Mão ${P.hand} --- Blinds ${SMALL_BLIND}/${BIG_BLIND}. ${P.players[bb].name} no big blind.`);
  beginBettingRound();
}

function postBlind(p, amount) {
  const pay = Math.min(amount, p.chips);
  putChips(p, pay);
  if (p.chips === 0) p.allIn = true;
  p.lastAction = (amount === SMALL_BLIND ? "SB " : "BB ") + p.bet;
}

function putChips(p, amt) {
  p.chips -= amt;
  p.bet += amt;
  p.totalInvested += amt;
}

/* ============================================================
   RODADA DE APOSTAS
   ============================================================ */
function beginBettingRound() {
  const start = P.stage === "preflop"
    ? P.preflopFirst
    : firstWith((P.button + 1) % len(), (p) => p.inHand);
  P.toAct = firstWith(start, canAct);
  processTurn();
}

function bettingComplete() {
  if (activePlayers().length <= 1) return true;
  for (const p of contenders()) {
    if (!p.acted || p.bet !== P.currentBet) return false;
  }
  return true;
}

function processTurn() {
  render();
  if (P.handOver) return;
  if (activePlayers().length <= 1) return awardToLast();
  if (bettingComplete()) return advanceStage();
  if (P.toAct < 0 || !canAct(P.players[P.toAct])) {
    P.toAct = nextWith(P.toAct < 0 ? P.button : P.toAct, canAct);
    if (P.toAct < 0) return advanceStage();
  }
  const p = P.players[P.toAct];
  if (p.isHuman) {
    P.waitingHuman = true;
    renderControls();
  } else {
    busy = true;
    renderControls();
    setTimeout(() => {
      const d = aiDecide(p);
      doAction(p, d.type, d.amount);
      logAction(p);
      busy = false;
      P.toAct = nextWith(P.toAct, canAct);
      processTurn();
    }, 700 + Math.random() * 700);
  }
}

function doAction(p, type, amount) {
  if (type === "fold") { p.inHand = false; p.lastAction = "Desistiu"; p.acted = true; return; }
  if (type === "check") { p.lastAction = "Mesa"; p.acted = true; return; }

  if (type === "call") {
    const need = Math.max(0, P.currentBet - p.bet);
    const pay = Math.min(need, p.chips);
    if (pay > 0) putChips(p, pay);
    if (p.chips === 0) p.allIn = true;
    p.lastAction = (p.allIn ? "All-in " : "Pagou ") + p.bet;
    p.acted = true;
    return;
  }

  // bet / raise — amount é o total "para" (valor final da aposta nesta rodada)
  let target = Math.max(amount, P.currentBet);       // no mínimo paga a aposta atual
  target = Math.min(target, p.bet + p.chips);         // no máximo all-in
  const pay = target - p.bet;
  if (pay > 0) putChips(p, pay);
  if (p.chips === 0) p.allIn = true;

  if (p.bet > P.currentBet) {
    P.minRaise = Math.max(P.minRaise, p.bet - P.currentBet);
    P.currentBet = p.bet;
    // qualquer aumento reabre a vez dos demais
    P.players.forEach((x) => { if (x !== p && canAct(x)) x.acted = false; });
    p.lastAction = (p.allIn ? "All-in " : "Aumentou p/ ") + p.bet;
  } else {
    p.lastAction = (p.allIn ? "All-in " : "Pagou ") + p.bet;
  }
  p.acted = true;
}

function humanAct(type, amount) {
  if (!P.waitingHuman) return;
  const p = P.players[0];
  if (P.players[P.toAct] !== p) return;
  P.waitingHuman = false;
  doAction(p, type, amount);
  logAction(p);
  P.toAct = nextWith(P.toAct, canAct);
  processTurn();
}

/* ============================================================
   AVANÇO DE ETAPA / CARTAS COMUNITÁRIAS
   ============================================================ */
function advanceStage() {
  if (activePlayers().length <= 1) return awardToLast();

  P.players.forEach((p) => { p.bet = 0; p.acted = false; });
  P.currentBet = 0;
  P.minRaise = BIG_BLIND;

  if (P.stage === "preflop") { P.stage = "flop"; dealCommunity(3); }
  else if (P.stage === "flop") { P.stage = "turn"; dealCommunity(1); }
  else if (P.stage === "turn") { P.stage = "river"; dealCommunity(1); }
  else return showdown();

  render();

  // se (quase) todos estão all-in, abre as próximas cartas sem apostas
  if (contenders().length <= 1) {
    setTimeout(advanceStage, 1000);
    return;
  }
  beginBettingRound();
}

function dealCommunity(n) {
  for (let i = 0; i < n; i++) P.community.push(P.deck.pop());
}

/* ============================================================
   FIM DA MÃO: desistência geral, side pots e showdown
   ============================================================ */
function awardToLast() {
  const w = activePlayers()[0];
  const pot = potTotal();
  w.chips += pot;
  w._winner = true;
  P.handOver = true;
  render(); // destaca o vencedor na mesa (cartas dos que desistiram ainda fechadas)

  // Transição clara: não jogar o painel na cara de uma vez.
  // Mostra um aviso sobre a mesa e só depois abre o resumo.
  const quem = w.isHuman ? "Você leva" : w.name + " leva";
  flashBanner(`${quem} o pote (${pot}) — os outros desistiram`);
  P.reveal = true; // no painel as cartas de todos aparecem (para aprender)
  setTimeout(() => {
    render();
    showResult(`${w.isHuman ? "Você levou" : w.name + " levou"} o pote (${pot}) — os outros desistiram.`,
      [{ winners: [w], amount: pot, hand: "ganhou sem showdown" }]);
  }, 1500);
}

// Monta os potes (principal + side pots) a partir do total investido por cada um
function buildPots() {
  const parts = P.players
    .filter((p) => p.totalInvested > 0)
    .map((p) => ({ p, amt: p.totalInvested, live: p.inHand }));
  const pots = [];
  while (parts.some((x) => x.amt > 0)) {
    const min = Math.min(...parts.filter((x) => x.amt > 0).map((x) => x.amt));
    let amount = 0;
    const eligible = [];
    for (const x of parts) {
      if (x.amt > 0) {
        amount += min;
        x.amt -= min;
        if (x.live) eligible.push(x.p);
      }
    }
    pots.push({ amount, eligible });
  }
  // une potes consecutivos com a MESMA lista de elegíveis (evita "side pot" falso,
  // ex.: quando alguém que desistiu colocou menos fichas no pote)
  const merged = [];
  for (const pot of pots) {
    const prev = merged[merged.length - 1];
    const same = prev && prev.eligible.length === pot.eligible.length &&
      prev.eligible.every((p) => pot.eligible.includes(p));
    if (same) prev.amount += pot.amount;
    else merged.push(pot);
  }
  return merged;
}

function showdown() {
  P.handOver = true;

  const scores = {};
  activePlayers().forEach((p) => { scores[p.id] = evaluateBest([...p.hole, ...P.community]); });

  const pots = buildPots();
  const results = [];
  pots.forEach((pot) => {
    const elig = pot.eligible.filter((p) => p.inHand);
    if (elig.length === 0) return;
    let best = null;
    elig.forEach((p) => { if (!best || cmpScore(scores[p.id], scores[best.id]) > 0) best = p; });
    const winners = elig.filter((p) => cmpScore(scores[p.id], scores[best.id]) === 0);
    const share = Math.floor(pot.amount / winners.length);
    const rem = pot.amount - share * winners.length;
    // sobra de fichas vai para o primeiro vencedor à esquerda do botão
    const ordered = orderFromButton(winners);
    ordered.forEach((w, i) => { w.chips += share + (i < rem ? 1 : 0); });
    results.push({ winners: ordered, amount: pot.amount, hand: handName(scores[best.id]) });
  });

  // Vira as cartas dos que foram ao showdown, uma a uma, e só então abre o painel.
  const title = pots.length > 1 ? "Showdown (com side pots)" : "Showdown";
  revealThenResult(title, results);
}

// Vira as cartas dos oponentes que ainda estão na mão (um por vez) antes do resumo.
function revealThenResult(title, results) {
  const opps = activePlayers().filter((p) => !p.isHuman && p.hole.length);
  if (opps.length === 0) { // nada a virar (ex.: só o humano continuou)
    P.reveal = true;
    render();
    setTimeout(() => showResult(title, results), 300);
    return;
  }
  P.revealStage = true;
  let i = 0;
  (function step() {
    if (i >= opps.length) {
      P.reveal = true;
      P.revealStage = false;
      P.flipId = null;
      render();
      setTimeout(() => showResult(title, results), 700); // respira antes do painel
      return;
    }
    const p = opps[i++];
    p.revealed = true;
    P.flipId = p.id;
    render();
    setTimeout(step, 700);
  })();
}

// Aviso flutuante sobre a mesa (transição suave para o fim da mão)
function flashBanner(text) {
  const g = document.getElementById("gameScreen");
  if (!g) return;
  const el = document.createElement("div");
  el.className = "table-banner";
  el.textContent = text;
  g.appendChild(el);
  setTimeout(() => el.remove(), 1600);
}

function orderFromButton(ps) {
  const order = [];
  for (let k = 1; k <= len(); k++) {
    const i = (P.button + k) % len();
    const found = ps.find((p) => p === P.players[i]);
    if (found) order.push(found);
  }
  return order.length ? order : ps;
}

/* ============================================================
   IA
   ============================================================ */
function aiDecide(p) {
  const s = estimateStrength(p);
  const toCall = Math.max(0, P.currentBet - p.bet);
  const pot = potTotal();
  const st = p.style;
  const wantBluff = Math.random() < st.bluff;

  if (toCall <= 0) {
    // pode dar mesa ou apostar
    const betThresh = 0.6 / st.aggr;
    if (s > betThresh || wantBluff) return aiRaise(p, pot);
    return { type: "check" };
  }

  const potOdds = toCall / (pot + toCall);
  const callThresh = potOdds * st.tight;

  if (s > 0.85 && Math.random() < 0.85) return aiRaise(p, pot);
  if (s > callThresh || wantBluff) {
    if ((s > 0.72 || wantBluff) && Math.random() < 0.3 * st.aggr) return aiRaise(p, pot);
    return { type: "call" };
  }
  // fraco: desiste (às vezes paga apostas pequenas)
  if (toCall <= pot * 0.08 && Math.random() < 0.4) return { type: "call" };
  return { type: "fold" };
}

function aiRaise(p, pot) {
  const add = Math.max(P.minRaise, Math.round(pot * (0.5 + Math.random() * 0.7)));
  let to = (P.currentBet || 0) + add;
  const maxTo = p.bet + p.chips;
  if (to >= maxTo) to = maxTo; // all-in
  return { type: P.currentBet > 0 ? "raise" : "bet", amount: to };
}

// Força da mão estimada (0..1)
function estimateStrength(p) {
  if (P.community.length === 0) return preflopStrength(p.hole);
  const score = evaluateBest([...p.hole, ...P.community]);
  const base = [0.12, 0.30, 0.52, 0.66, 0.75, 0.82, 0.90, 0.96, 1.0][score[0]];
  const kick = (score[1] || 0) / 14 * 0.05;
  return Math.min(0.99, base + kick);
}

function preflopStrength(hole) {
  const [a, b] = hole;
  const hi = Math.max(a.v, b.v), lo = Math.min(a.v, b.v);
  let s;
  if (a.v === b.v) {
    s = 0.5 + (a.v - 2) / 12 * 0.45;                 // par: 0.50..0.95
  } else {
    s = (hi - 2) / 12 * 0.35 + (lo - 2) / 12 * 0.1;
    if (a.suit === b.suit) s += 0.08;                 // suited
    const gap = hi - lo;
    if (gap === 1) s += 0.07;                         // conectadas
    else if (gap === 2) s += 0.03;
    if (hi === 14) s += 0.05;                         // Ás
  }
  return Math.max(0.05, Math.min(0.92, s));
}

/* ============================================================
   RENDERIZAÇÃO
   ============================================================ */
function cardInner(card) {
  const sym = SUIT_SYMBOL[card.suit];
  return `
    <div class="rank"><span class="r">${card.rank}</span><span class="s">${sym}</span></div>
    <div class="pip">${sym}</div>
    <div class="rank br"><span class="r">${card.rank}</span><span class="s">${sym}</span></div>`;
}

function cardEl(card, faceDown) {
  const el = document.createElement("div");
  if (faceDown) { el.className = "card card-back"; return el; }
  const red = card.suit === "H" || card.suit === "D";
  el.className = "card " + (red ? "red" : "black");
  el.innerHTML = cardInner(card);
  return el;
}

// versão HTML (string) — usada no modal de resultado
function cardHtml(card, extra) {
  const red = card.suit === "H" || card.suit === "D";
  return `<div class="card ${red ? "red" : "black"} ${extra || ""}">${cardInner(card)}</div>`;
}

function render() {
  if (!P) return;
  document.getElementById("handNum").textContent = P.hand;
  document.getElementById("stageLabel").textContent =
    ({ preflop: "Pré-flop", flop: "Flop", turn: "Turn", river: "River" }[P.stage]) || "Showdown";
  document.getElementById("potValue").textContent = potTotal();
  renderSeats();
  renderCommunity();
  renderMe();
  renderControls(); // mantém a área de ações coerente (limpa ao acabar a mão/showdown)
}

function seatMarkup(p, isMe) {
  const wrap = document.createElement("div");
  wrap.className = "seat" + (P.toAct === P.players.indexOf(p) && !P.handOver ? " active" : "")
    + (!p.inHand && !p.out ? " folded" : "") + (p._winner ? " winner" : "")
    + (P.flipId === p.id ? " revealing" : "");
  if (p.out) wrap.style.opacity = ".35";

  // dealer / blind marcadores
  const idx = P.players.indexOf(p);
  const extra = [];
  if (idx === P.button) extra.push('<div class="dealer-btn">D</div>');
  if (P.sb === idx) extra.push('<div class="blind-tag">SB</div>');
  else if (P.bb === idx) extra.push('<div class="blind-tag">BB</div>');

  // cartas
  const cards = document.createElement("div");
  cards.className = "seat-cards";
  const showFace = isMe || p.revealed || (P.reveal && p.hole.length > 0);
  if (p.hole.length) {
    const flip = showFace && P.flipId === p.id; // anima só a cadeira virada agora
    p.hole.forEach((c) => {
      const ce = cardEl(c, !showFace);
      if (flip) ce.classList.add("flip-reveal");
      cards.appendChild(ce);
    });
  }

  wrap.innerHTML = `
    ${extra.join("")}
    <div class="seat-name">${p.out ? "&#128128; " : ""}${escapeHtml(p.name)}</div>
    <div class="seat-chips">${p.chips} fichas</div>`;
  wrap.appendChild(cards);
  const act = document.createElement("div");
  act.className = "seat-action" + (/Aumentou|All-in|Apostou/.test(p.lastAction) ? " aggressive" : "");
  act.textContent = p.out ? "Fora" : p.lastAction;
  wrap.appendChild(act);
  if (p.bet > 0) {
    const chip = document.createElement("div");
    chip.className = "bet-chip";
    chip.textContent = p.bet;
    wrap.appendChild(chip);
  }
  return wrap;
}

function renderSeats() {
  const host = document.getElementById("seats");
  host.innerHTML = "";
  P.players.forEach((p) => { if (!p.isHuman) host.appendChild(seatMarkup(p, false)); });
}

function renderCommunity() {
  const host = document.getElementById("community");
  host.innerHTML = "";
  for (let i = 0; i < 5; i++) {
    if (P.community[i]) host.appendChild(cardEl(P.community[i], false));
    else { const s = document.createElement("div"); s.className = "slot"; host.appendChild(s); }
  }
}

function renderMe() {
  const me = P.players[0];
  const host = document.getElementById("meSeat");
  host.className = "me-seat" + (P.toAct === 0 && !P.handOver ? " active" : "") + (me._winner ? " winner" : "");
  host.innerHTML = "";

  const cards = document.createElement("div");
  cards.className = "me-cards";
  me.hole.forEach((c) => cards.appendChild(cardEl(c, false)));

  const info = document.createElement("div");
  info.className = "me-info";
  let strengthTxt = "";
  if (me.inHand && me.hole.length && P.community.length) {
    strengthTxt = "Sua melhor mão: <strong>" + handName(evaluateBest([...me.hole, ...P.community])) + "</strong>";
  } else if (me.inHand && me.hole.length) {
    strengthTxt = "Mão: " + me.hole.map(cardLabel).join(" ");
  } else if (!me.inHand) {
    strengthTxt = "Você desistiu desta mão.";
  }
  // Projetos: o que pode sair no turn/river para melhorar a mão
  let drawHtml = "";
  if (me.inHand && me.hole.length && !P.handOver && (P.community.length === 3 || P.community.length === 4)) {
    const draws = computeDraws(me.hole, P.community);
    if (draws.length) {
      const lines = draws.slice(0, 4).map((d) =>
        `<div class="dh-line"><b>${CAT_NAMES[d.cat]}</b>: ${describeDrawBucket(d.cat, d.cards)} <span class="dh-count">(${d.count})</span></div>`
      ).join("");
      drawHtml = `<div class="draw-hint"><div class="dh-title">🎯 O que te ajuda no ${P.community.length === 3 ? "turn/river" : "river"}</div>${lines}</div>`;
    }
  }

  info.innerHTML = `
    <div class="seat-name">${escapeHtml(me.name)} ${me.id === P.button ? '<span class="dealer-btn" style="position:static;display:inline-flex">D</span>' : ""}</div>
    <div class="seat-chips">${me.chips} fichas${me.bet > 0 ? " · aposta " + me.bet : ""}</div>
    <div class="me-hand-strength">${strengthTxt}</div>
    ${drawHtml}`;

  host.appendChild(cards);
  host.appendChild(info);
}

function renderControls() {
  const host = document.getElementById("controls");
  host.innerHTML = "";
  const me = P.players[0];

  if (P.handOver || P.toAct !== 0 || !P.waitingHuman) {
    const msg = document.createElement("div");
    msg.className = "wait-msg";
    if (P.handOver) msg.textContent = "";
    else if (!me.inHand) msg.textContent = "Você está fora desta mão.";
    else if (busy || P.toAct !== 0) msg.innerHTML = `<span>Vez de <strong>${escapeHtml(P.players[P.toAct] ? P.players[P.toAct].name : "")}</strong>...</span>`;
    host.appendChild(msg);
    return;
  }

  const toCall = Math.max(0, P.currentBet - me.bet);
  const maxTo = me.bet + me.chips;        // all-in (valor total)
  const row = document.createElement("div");
  row.className = "controls-row";

  // Desistir
  const fold = btn("Desistir", "btn-red", () => humanAct("fold"));
  row.appendChild(fold);

  // Mesa / Pagar
  if (toCall <= 0) {
    row.appendChild(btn("Mesa", "btn-ghost", () => humanAct("check")));
  } else {
    const allInCall = toCall >= me.chips;
    row.appendChild(btn(allInCall ? `All-in (${me.chips})` : `Pagar ${toCall}`, "btn-blue", () => humanAct("call")));
  }

  // Aumentar / Apostar
  const minTo = P.currentBet > 0 ? P.currentBet + P.minRaise : BIG_BLIND;
  const canRaise = maxTo > P.currentBet; // tem fichas além do call
  if (canRaise) {
    const lo = Math.min(minTo, maxTo);
    const raiseRow = document.createElement("div");
    raiseRow.className = "raise-row";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = lo; slider.max = maxTo; slider.step = SMALL_BLIND;
    slider.value = lo;
    const amt = document.createElement("span");
    amt.className = "raise-amount";
    amt.textContent = lo;
    slider.addEventListener("input", () => (amt.textContent = slider.value));
    const label = P.currentBet > 0 ? "Aumentar" : "Apostar";
    const go = btn(label, "btn-green", () => humanAct("raise", parseInt(slider.value, 10)));
    raiseRow.appendChild(slider);
    raiseRow.appendChild(amt);
    raiseRow.appendChild(go);

    const col = document.createElement("div");
    col.className = "controls-row";
    col.appendChild(raiseRow);
    col.appendChild(btn(`All-in (${me.chips})`, "btn-gold", () => humanAct("raise", maxTo)));

    host.appendChild(row);
    host.appendChild(col);
    return;
  }

  host.appendChild(row);
}

function btn(text, cls, onClick) {
  const b = document.createElement("button");
  b.className = "btn " + cls;
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

/* ============================================================
   RESULTADO
   ============================================================ */
function showResult(title, results) {
  P.players.forEach((p) => (p._winner = false));
  results.forEach((r) => r.winners.forEach((w) => (w._winner = true)));
  render();

  const body = document.getElementById("resultBody");
  const dealt = P.players.filter((p) => p.hole && p.hole.length);
  const isShowdown = activePlayers().length >= 2;
  let html = "";

  // ---- Banner da mão vencedora (didático) ----
  if (isShowdown) {
    let champScore = null, champ5 = null;
    activePlayers().forEach((p) => {
      const b = best5Of([...p.hole, ...P.community]);
      if (b.score && (!champScore || cmpScore(b.score, champScore) > 0)) { champScore = b.score; champ5 = b.cards; }
    });
    const champs = activePlayers().filter((p) => cmpScore(best5Of([...p.hole, ...P.community]).score, champScore) === 0);
    html += `<div class="win-banner">
      <div class="wb-title">\u{1F3C6} ${champs.map((p) => p.isHuman ? "Você" : escapeHtml(p.name)).join(" e ")} ${champs.length > 1 ? "empataram" : "venceu"} com <u>${describeScore(champScore)}</u></div>
      <div class="reveal-cards">${(champ5 || []).map((c) => cardHtml(c, "mini win-card")).join("")}</div>
      <div class="pr-tag">Essas são as 5 melhores cartas (das 2 da mão + 5 da mesa).</div>
    </div>`;
  } else {
    html += `<div class="win-banner"><div class="wb-title">\u{1F3C6} ${escapeHtml(title)}</div>
      <div class="pr-tag">Sem showdown — veja abaixo o que cada um tinha.</div></div>`;
  }

  // ---- Potes ----
  results.forEach((r, i) => {
    const each = Math.floor(r.amount / r.winners.length);
    html += `<div class="res-line"><span>${results.length > 1 ? "Pote " + (i + 1) : "Pote"} (${r.hand})</span><b>${r.winners.map((w) => (w.isHuman ? "Você" : escapeHtml(w.name)) + " +" + each).join(", ")}</b></div>`;
  });

  // ---- Cartas de todos (o aprendizado) ----
  html += `<h4 style="color:var(--gold);margin:14px 0 6px;font-size:.92rem">Cartas da rodada</h4>`;
  if (P.community.length) {
    html += `<div class="player-reveal"><span class="pr-name">Mesa</span><div class="reveal-cards">${P.community.map((c) => cardHtml(c, "mini")).join("")}</div></div>`;
  }
  dealt.forEach((p) => {
    const b = best5Of([...p.hole, ...P.community]);
    const combo = !p.inHand ? "desistiu" : (b.score ? describeScore(b.score) : "—");
    const cls = "player-reveal" + (p._winner ? " win" : "") + (!p.inHand ? " foldedp" : "");
    html += `<div class="${cls}">
      <span class="pr-name">${p.isHuman ? "Você" : escapeHtml(p.name)}</span>
      <div class="reveal-cards">${p.hole.map((c) => cardHtml(c, "mini")).join("")}</div>
      <span class="pr-combo">${combo}</span>
    </div>`;
  });

  // ---- Fichas ----
  html += `<h4 style="color:var(--gold);margin:14px 0 6px;font-size:.92rem">Fichas</h4>`;
  P.players.filter((p) => !p.out || p.chips > 0).forEach((p) => {
    html += `<div class="res-line"><span class="${p.isHuman ? "you" : ""}">${p.isHuman ? "Você" : escapeHtml(p.name)}</span><span>${p.chips}</span></div>`;
  });

  document.getElementById("resultTitle").textContent = isShowdown ? "Showdown" : "Fim da mão";
  body.innerHTML = html;

  const aliveAfter = P.players.filter((p) => p.chips > 0);
  document.getElementById("resultBtn").textContent = aliveAfter.length <= 1 ? "Novo jogo" : "Próxima mão";
  showModal("resultModal");
}

function nextHand() {
  hideModal("resultModal");
  const aliveAfter = P.players.filter((p) => p.chips > 0);
  if (aliveAfter.length <= 1) { showScreen("start"); return; }
  startHand();
}

function gameOver(winner) {
  document.getElementById("resultTitle").textContent =
    winner && winner.isHuman ? "\u{1F3C6} Você venceu o jogo!" : "\u{1F3C6} " + (winner ? winner.name : "—") + " venceu o jogo!";
  let html = `<p>Fim de jogo — só restou um jogador com fichas.</p>
    <h4 style="color:var(--gold);margin:12px 0 6px;font-size:.92rem">Fichas finais</h4>`;
  P.players.forEach((p) => {
    html += `<div class="res-line"><span class="${p.isHuman ? "you" : ""}">${p.isHuman ? "Você" : escapeHtml(p.name)}</span><span>${p.chips}</span></div>`;
  });
  document.getElementById("resultBody").innerHTML = html;
  document.getElementById("resultBtn").textContent = "Novo jogo";
  showModal("resultModal");
}

/* ============================================================
   HELPERS DE UI
   ============================================================ */
function showScreen(name) {
  document.getElementById("startScreen").classList.toggle("hidden", name !== "start");
  document.getElementById("gameScreen").classList.toggle("hidden", name !== "game");
}
function showModal(id) { document.getElementById(id).classList.remove("hidden"); }
function hideModal(id) { document.getElementById(id).classList.add("hidden"); }

let logLines = [];
function log(msg) {
  logLines.push(msg);
  logLines = logLines.slice(-5);
  const el = document.getElementById("log");
  if (el) el.innerHTML = logLines.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
}
function logAction(p) {
  log(`${p.isHuman ? "Você" : p.name}: ${p.lastAction}`);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

/* ============================================================
   EVENTOS
   ============================================================ */
document.addEventListener("DOMContentLoaded", () => {
  let numOpponents = 2;
  document.querySelectorAll("#opponentSeg .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#opponentSeg .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      numOpponents = parseInt(b.dataset.value, 10);
    });
  });

  document.getElementById("startBtn").addEventListener("click", () => {
    newGame(numOpponents, document.getElementById("playerName").value.trim());
  });
  document.getElementById("rulesBtnStart").addEventListener("click", () => showModal("rulesModal"));
  document.getElementById("rulesBtn").addEventListener("click", () => showModal("rulesModal"));
  document.getElementById("closeRules").addEventListener("click", () => hideModal("rulesModal"));
  document.getElementById("rulesModal").addEventListener("click", (e) => {
    if (e.target.id === "rulesModal") hideModal("rulesModal");
  });
  document.getElementById("menuBtn").addEventListener("click", () => {
    if (confirm("Voltar ao menu inicial? A partida atual será perdida.")) showScreen("start");
  });
  document.getElementById("resultBtn").addEventListener("click", nextHand);
});
