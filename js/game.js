/* ============================================================
   Pontinho — lógica do jogo (HTML/CSS/JS puro)
   ------------------------------------------------------------
   Variação usada (regras da casa):
   - 2 baralhos (52 cada) + 4 coringas = 108 cartas
   - 9 cartas por jogador; 1 oponente = 1 IA
   - Turno: comprar (monte/descarte) -> descer/encaixar -> descartar
   - Jogos: trinca+ (mesmo valor) e sequência (mesmo naipe, 3+)
   - Coringa substitui qualquer carta (mínimo 2 cartas naturais)
   - Pontuação na mão: coringa 20, Ás 15, K/Q/J/10/9/8 10, resto 5
   - Bater = zerar a mão (0 pontos na rodada)
   - Chegou a 100 pontos = eliminado; último de pé vence
   ============================================================ */

"use strict";

/* ------------------ Constantes ------------------ */
const SUITS = ["S", "H", "D", "C"]; // espadas, copas, ouros, paus
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANKS = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];
const RANK_ORDER = {}; // A=1 ... K=13 (Ás também pode valer 14 em sequência)
RANKS.forEach((r, i) => (RANK_ORDER[r] = i + 1));

const HAND_SIZE = 9;
const ELIMINATION = 100;
const AI_NAMES = ["Antonella", "Carla", "Ana", "Valentina", "Vitoria", "Nina"];

/* ------------------ Estado global ------------------ */
let state = null;
let selected = new Set(); // ids de cartas selecionadas na mão
let busy = false; // trava interação durante a vez da IA

/* ------------------ Utilidades ------------------ */
function cardValue(card) {
  if (card.joker) return 20;
  if (card.rank === "A") return 15;
  if (["8", "9", "10", "J", "Q", "K"].includes(card.rank)) return 10;
  return 5;
}

function cardColor(card) {
  if (card.joker) return "black";
  return card.suit === "H" || card.suit === "D" ? "red" : "black";
}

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
  for (let d = 0; d < 2; d++) {
    for (const s of SUITS) {
      for (const r of RANKS) {
        deck.push({ id: id++, rank: r, suit: s, joker: false });
      }
    }
  }
  for (let j = 0; j < 4; j++) {
    deck.push({ id: id++, rank: "JK", suit: null, joker: true });
  }
  return shuffle(deck);
}

/* ============================================================
   VALIDAÇÃO DE JOGOS
   ============================================================ */

// Trinca: mesmo valor, 3 ou 4 cartas, naipes TODOS diferentes, SEM coringa.
// (naipe repetido não vale; como só há 4 naipes, o máximo é 4 cartas)
function isValidSet(cards) {
  if (cards.length < 3) return false;
  if (cards.some((c) => c.joker)) return false; // coringa proibido em trinca
  const rank = cards[0].rank;
  if (!cards.every((c) => c.rank === rank)) return false;
  const suits = new Set(cards.map((c) => c.suit));
  return suits.size === cards.length; // naipes todos diferentes
}

// Sequência: mesmo naipe, 3+, no máximo 1 coringa e sempre "prensado"
// (o coringa preenche exatamente 1 buraco interno, com naturais dos dois lados).
function isValidRun(cards) {
  if (cards.length < 3) return false;
  const naturals = cards.filter((c) => !c.joker);
  const jokers = cards.length - naturals.length;
  if (jokers > 1) return false; // no máximo 1 coringa por sequência
  if (naturals.length < 2) return false; // precisa de natural dos dois lados

  const suit = naturals[0].suit;
  if (!naturals.every((c) => c.suit === suit)) return false;

  // valores possíveis para o Ás: baixo (1) e alto (14)
  const aceOptions = naturals.some((c) => c.rank === "A") ? [1, 14] : [1];
  for (const aceHigh of aceOptions) {
    const vals = naturals.map((c) =>
      c.rank === "A" && aceHigh === 14 ? 14 : RANK_ORDER[c.rank],
    );
    const uniq = new Set(vals);
    if (uniq.size !== vals.length) continue; // valores repetidos -> inválido nesta opção
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min + 1; // janela do menor ao maior natural
    // sem coringa: naturais consecutivos; com coringa: preenche 1 buraco interno.
    // span === cards.length garante que o coringa fica prensado (nunca na ponta).
    if (span - naturals.length === jokers && span === cards.length) return true;
  }
  return false;
}

function isValidMeld(cards) {
  return isValidSet(cards) || isValidRun(cards);
}

function meldType(cards) {
  if (isValidSet(cards)) return "set";
  if (isValidRun(cards)) return "run";
  return null;
}

/* ============================================================
   INÍCIO / DISTRIBUIÇÃO
   ============================================================ */
function startGame(numOpponents, playerName) {
  busy = false;
  const players = [
    {
      id: 0,
      name: playerName || "Você",
      isHuman: true,
      hand: [],
      score: 0,
      out: false,
    },
  ];
  const names = shuffle([...AI_NAMES]);
  for (let i = 0; i < numOpponents; i++) {
    players.push({
      id: i + 1,
      name: names[i],
      isHuman: false,
      hand: [],
      score: 0,
      out: false,
    });
  }
  state = {
    players,
    deck: [],
    discard: [],
    melds: [],
    current: 0,
    phase: "draw",
    round: 1,
    meldSeq: 0,
    starter: 0,
    justDrewId: null, // carta recém-comprada (para destacar)
    pendingJokerId: null, // coringa pego da mesa que precisa ser baixado
  };
  dealRound();
  showScreen("game");
  renderAll();
  log(`Rodada 1 — sua vez! Compre uma carta.`);
}

function dealRound() {
  state.deck = buildDeck();
  state.discard = [];
  state.melds = [];
  state.phase = "draw";
  state.justDrewId = null;
  state.pendingJokerId = null;
  selected.clear();
  for (const p of state.players) p.hand = [];

  const active = state.players.filter((p) => !p.out);
  for (let i = 0; i < HAND_SIZE; i++) {
    for (const p of active) p.hand.push(state.deck.pop());
  }
  // vira a primeira carta para o descarte
  state.discard.push(state.deck.pop());
  sortHand(state.players[0]);

  // define quem começa (rotaciona a cada rodada, pulando eliminados)
  let start = state.starter;
  let guard = 0;
  while (state.players[start].out && guard++ < 10)
    start = (start + 1) % state.players.length;
  state.current = start;
}

function sortHand(player) {
  player.hand.sort((a, b) => {
    if (a.joker !== b.joker) return a.joker ? 1 : -1;
    if (a.joker) return 0;
    if (a.suit !== b.suit) return SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
    return RANK_ORDER[a.rank] - RANK_ORDER[b.rank];
  });
}

/* ============================================================
   AÇÕES DO JOGADOR HUMANO
   ============================================================ */
function humanDraw(from) {
  if (busy || state.phase !== "draw" || state.current !== 0) return;
  const me = state.players[0];
  let drawn;
  if (from === "stock") {
    if (state.deck.length === 0) reshuffleStock();
    if (state.deck.length === 0) return endRoundByExhaustion();
    drawn = state.deck.pop();
    me.hand.push(drawn);
    log("Você comprou do monte.");
  } else {
    if (state.discard.length === 0) return;
    drawn = state.discard.pop();
    me.hand.push(drawn);
    log("Você comprou do descarte.");
  }
  sortHand(me);
  state.phase = "act";
  state.justDrewId = drawn.id; // destaca a carta pescada
  selected.clear();
  renderAll();
}

function humanMeld() {
  if (busy || state.phase !== "act" || state.current !== 0) return;
  const me = state.players[0];
  const cards = me.hand.filter((c) => selected.has(c.id));
  const type = meldType(cards);
  if (!type) {
    flashHint("Seleção inválida para um jogo.");
    return;
  }
  me.hand = me.hand.filter((c) => !selected.has(c.id));
  state.melds.push({
    id: state.meldSeq++,
    owner: 0,
    type,
    cards: sortMeld(cards, type),
  });
  if (
    state.pendingJokerId &&
    cards.some((c) => c.id === state.pendingJokerId)
  ) {
    state.pendingJokerId = null; // cumpriu a obrigação de baixar o coringa pego
  }
  selected.clear();
  log(`Você desceu um jogo (${type === "set" ? "trinca" : "sequência"}).`);
  checkHumanWin();
  renderAll();
}

function humanAdd() {
  if (busy || state.phase !== "act" || state.current !== 0) return;
  const me = state.players[0];
  const cards = me.hand.filter((c) => selected.has(c.id));
  if (cards.length === 0) return;

  // encontra um jogo na mesa onde as cartas encaixem
  const target = state.melds.find((m) => isValidMeld([...m.cards, ...cards]));
  if (!target) {
    flashHint("Essas cartas não encaixam em nenhum jogo da mesa.");
    return;
  }
  target.cards = sortMeld(
    [...target.cards, ...cards],
    meldType([...target.cards, ...cards]),
  );
  me.hand = me.hand.filter((c) => !selected.has(c.id));
  selected.clear();
  log("Você encaixou carta(s) em um jogo da mesa.");
  checkHumanWin();
  renderAll();
}

function humanDiscard() {
  if (busy || state.phase !== "act" || state.current !== 0) return;
  if (state.pendingJokerId) {
    flashHint(
      "Desça um jogo com o coringa que você pegou da mesa antes de descartar.",
    );
    return;
  }
  if (selected.size !== 1) {
    flashHint("Selecione 1 carta para descartar.");
    return;
  }
  const me = state.players[0];
  const id = [...selected][0];
  const idx = me.hand.findIndex((c) => c.id === id);
  const [card] = me.hand.splice(idx, 1);
  state.discard.push(card);
  selected.clear();
  log(`Você descartou ${cardLabel(card)}.`);
  if (me.hand.length === 0) return finishRound(0);
  endTurn();
}

// Carta morta: mesmo valor E naipe de uma carta que já está numa trinca da mesa
function isBurnable(card) {
  if (!card || card.joker) return false;
  return state.melds.some(
    (m) =>
      m.type === "set" &&
      m.cards.some(
        (c) => !c.joker && c.rank === card.rank && c.suit === card.suit,
      ),
  );
}

// Queimar: descarte extra grátis (não encerra a vez) — a carta sai do jogo de vez
function humanBurn() {
  if (busy || state.phase !== "act" || state.current !== 0) return;
  if (selected.size !== 1) {
    flashHint("Selecione 1 carta duplicada para queimar.");
    return;
  }
  const me = state.players[0];
  const id = [...selected][0];
  const card = me.hand.find((c) => c.id === id);
  if (!isBurnable(card)) {
    flashHint(
      "Só dá para queimar uma carta igual (mesmo valor e naipe) a uma já presente numa trinca da mesa.",
    );
    return;
  }
  me.hand = me.hand.filter((c) => c.id !== id); // sai do jogo (não vai para o descarte)
  if (state.justDrewId === id) state.justDrewId = null;
  selected.clear();
  log(`Você queimou ${cardLabel(card)} (carta morta) — descarte grátis.`);
  checkHumanWin();
  renderAll();
}

function checkHumanWin() {
  const me = state.players[0];
  if (me.hand.length === 0) {
    // bateu ao descer/encaixar tudo (sem precisar descartar)
    finishRound(0);
  }
}

/* ---- Troca de coringa da mesa ----
   Se o coringa está prensado numa sequência e você tem a carta natural que
   ele representa, pode trocá-la pelo coringa — mas fica obrigado a descer um
   jogo com esse coringa nesta mesma vez (não pode guardá-lo). */

// Qual carta (rank+naipe) o coringa prensado representa nesta sequência
function jokerRepresents(meld) {
  if (meld.type !== "run") return null;
  const idx = meld.cards.findIndex((c) => c.joker);
  if (idx <= 0) return null; // precisa de um natural antes (prensado)
  const prev = meld.cards[idx - 1];
  if (prev.joker) return null;
  const val = RANK_ORDER[prev.rank] + 1;
  if (val < 2 || val > 13) return null; // coringa prensado nunca é Ás
  return { rank: RANKS[val - 1], suit: prev.suit };
}

// O humano tem a carta que libera pegar este coringa?
function humanCanGrabJoker(meld) {
  if (
    state.current !== 0 ||
    state.phase !== "act" ||
    busy ||
    state.pendingJokerId
  )
    return false;
  const rep = jokerRepresents(meld);
  if (!rep) return false;
  return state.players[0].hand.some(
    (c) => !c.joker && c.rank === rep.rank && c.suit === rep.suit,
  );
}

// Procura uma sequência válida (com o coringa prensado) dentro de um conjunto de cartas
function findRunWithJoker(cards) {
  const naturals = cards.filter((c) => !c.joker);
  const joker = cards.find((c) => c.joker);
  if (!joker) return null;
  for (const s of SUITS) {
    const list = naturals
      .filter((c) => c.suit === s)
      .sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank]);
    const uniq = [];
    const seen = new Set();
    for (const c of list)
      if (!seen.has(c.rank)) {
        uniq.push(c);
        seen.add(c.rank);
      }
    for (let i = 0; i < uniq.length; i++) {
      const run = [uniq[i]];
      let used = false;
      for (let j = i + 1; j < uniq.length; j++) {
        const prev = run[run.length - 1];
        const diff = RANK_ORDER[uniq[j].rank] - RANK_ORDER[prev.rank];
        if (diff === 1) run.push(uniq[j]);
        else if (diff === 2 && !used) {
          run.push(joker);
          run.push(uniq[j]);
          used = true;
        } else break;
      }
      if (used && run.length >= 3 && isValidRun(run)) return run;
    }
  }
  return null;
}

function trySwapJoker(meldId) {
  if (state.current !== 0 || state.phase !== "act" || busy) return;
  if (state.pendingJokerId) {
    flashHint("Primeiro desça o coringa que você já pegou.");
    return;
  }
  const meld = state.melds.find((m) => m.id === meldId);
  if (!meld) return;
  const rep = jokerRepresents(meld);
  if (!rep) return;

  const me = state.players[0];
  const repCard = me.hand.find(
    (c) => !c.joker && c.rank === rep.rank && c.suit === rep.suit,
  );
  if (!repCard) {
    flashHint(
      `Para pegar o coringa você precisa do ${rep.rank}${SUIT_SYMBOL[rep.suit]}.`,
    );
    return;
  }

  // Só pode pegar se conseguir descer uma sequência com o coringa depois
  const jokerCard = meld.cards.find((c) => c.joker);
  const handAfter = me.hand.filter((c) => c !== repCard).concat([jokerCard]);
  if (!findRunWithJoker(handAfter)) {
    flashHint(
      "Você seria obrigado a descer um jogo com o coringa, mas não tem cartas para isso.",
    );
    return;
  }

  // Executa a troca: a carta natural entra no lugar do coringa, o coringa vai pra mão
  const idx = meld.cards.findIndex((c) => c.joker);
  meld.cards[idx] = repCard;
  meld.cards = sortMeld(meld.cards, "run");
  me.hand = me.hand.filter((c) => c !== repCard);
  me.hand.push(jokerCard);
  sortHand(me);

  state.pendingJokerId = jokerCard.id;
  selected.clear();
  selected.add(jokerCard.id); // já deixa o coringa selecionado para facilitar
  log(
    `Você pegou o coringa (trocou pelo ${cardLabel(repCard)}). Agora desça um jogo com ele.`,
  );
  renderAll();
}

function sortMeld(cards, type) {
  if (type !== "run") return [...cards]; // trinca: sem coringa, ordem indiferente

  const naturals = cards
    .filter((c) => !c.joker)
    .sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank]);
  const jokers = cards.filter((c) => c.joker);
  if (jokers.length === 0) return naturals;

  // insere o coringa exatamente no buraco (onde a diferença é 2), deixando-o prensado
  const out = [];
  for (let i = 0; i < naturals.length; i++) {
    out.push(naturals[i]);
    if (jokers.length && i < naturals.length - 1) {
      const diff =
        RANK_ORDER[naturals[i + 1].rank] - RANK_ORDER[naturals[i].rank];
      if (diff === 2) out.push(jokers.shift());
    }
  }
  while (jokers.length) out.push(jokers.shift()); // segurança: nunca deveria sobrar
  return out;
}

/* ============================================================
   TURNOS
   ============================================================ */
function endTurn() {
  selected.clear();
  state.justDrewId = null;
  state.pendingJokerId = null;
  do {
    state.current = (state.current + 1) % state.players.length;
  } while (state.players[state.current].out);
  state.phase = "draw";
  renderAll();

  if (state.players[state.current].isHuman) {
    log("Sua vez — compre uma carta.");
  } else {
    busy = true;
    setTimeout(() => aiTurn(state.players[state.current]), 750);
  }
}

function reshuffleStock() {
  if (state.discard.length <= 1) return;
  const top = state.discard.pop();
  state.deck = shuffle(state.discard);
  state.discard = [top];
  log("Monte reembaralhado a partir do descarte.");
}

/* ============================================================
   IA DOS OPONENTES
   ============================================================ */
function aiTurn(ai) {
  // 1) Comprar: pega do descarte se ajudar, senão do monte
  const topDiscard = state.discard[state.discard.length - 1];
  let drewFrom = "stock";
  if (topDiscard && aiWantsDiscard(ai, topDiscard)) {
    ai.hand.push(state.discard.pop());
    drewFrom = "discard";
  } else {
    if (state.deck.length === 0) reshuffleStock();
    if (state.deck.length === 0) {
      busy = false;
      return endRoundByExhaustion();
    }
    ai.hand.push(state.deck.pop());
  }
  renderAll();

  setTimeout(() => {
    // 2) Descer todos os jogos que conseguir
    let melded = true;
    while (melded) {
      melded = false;
      const combo = findBestMeld(ai.hand);
      if (combo) {
        ai.hand = ai.hand.filter((c) => !combo.includes(c));
        const t = meldType(combo);
        state.melds.push({
          id: state.meldSeq++,
          owner: ai.id,
          type: t,
          cards: sortMeld(combo, t),
        });
        melded = true;
        log(
          `${ai.name} desceu ${t === "set" ? "uma trinca" : "uma sequência"}.`,
        );
      }
    }

    // 3) Encaixar cartas nos jogos da mesa
    let added = true;
    while (added && ai.hand.length > 0) {
      added = false;
      for (const m of state.melds) {
        for (const c of ai.hand) {
          if (isValidMeld([...m.cards, c])) {
            m.cards = sortMeld([...m.cards, c], meldType([...m.cards, c]));
            ai.hand = ai.hand.filter((x) => x !== c);
            added = true;
            log(`${ai.name} encaixou uma carta.`);
            break;
          }
        }
        if (added) break;
      }
    }
    renderAll();

    // Bateu sem descartar?
    if (ai.hand.length === 0) {
      busy = false;
      return finishRound(ai.id);
    }

    // 4) Descartar a carta menos útil
    setTimeout(() => {
      const card = aiChooseDiscard(ai);
      ai.hand = ai.hand.filter((c) => c !== card);
      state.discard.push(card);
      log(`${ai.name} descartou ${cardLabel(card)}.`);
      renderAll();
      if (ai.hand.length === 0) {
        busy = false;
        return finishRound(ai.id);
      }
      busy = false;
      endTurn();
    }, 550);
  }, 550);
}

// A IA compra do descarte se a carta completa/aproxima um jogo
function aiWantsDiscard(ai, card) {
  const test = [...ai.hand, card];
  if (findBestMeld(test) && !findBestMeld(ai.hand)) return true;
  // encaixa direto num jogo da mesa?
  for (const m of state.melds) if (isValidMeld([...m.cards, card])) return true;
  // ajuda a formar par do mesmo valor ou naipe próximo
  const sameRank = ai.hand.filter((c) => c.rank === card.rank).length;
  if (sameRank >= 2) return true;
  const seqHelp = ai.hand.some(
    (c) =>
      c.suit === card.suit &&
      Math.abs(RANK_ORDER[c.rank] - RANK_ORDER[card.rank]) <= 2,
  );
  return seqHelp && cardValue(card) <= 10;
}

// Procura o melhor jogo possível dentro de uma mão (trincas e sequências)
function findBestMeld(hand) {
  const naturals = hand.filter((c) => !c.joker);
  const jokers = hand.filter((c) => c.joker);

  // ---- trincas por valor (somente naturais; coringa nunca entra em trinca) ----
  const byRank = {};
  for (const c of naturals) (byRank[c.rank] ||= []).push(c);
  let best = null;
  for (const r in byRank) {
    // uma carta por naipe (trinca não pode ter naipe repetido)
    const oneEachSuit = [];
    const usedSuits = new Set();
    for (const c of byRank[r]) {
      if (!usedSuits.has(c.suit)) {
        oneEachSuit.push(c);
        usedSuits.add(c.suit);
      }
    }
    if (oneEachSuit.length >= 3 && isValidSet(oneEachSuit))
      best = pickBigger(best, oneEachSuit);
  }

  // ---- sequências por naipe (com no máx. 1 coringa, sempre prensado) ----
  for (const s of SUITS) {
    const cardsS = naturals
      .filter((c) => c.suit === s)
      .sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank]);
    // remove valores duplicados mantendo 1
    const uniq = [];
    const seen = new Set();
    for (const c of cardsS) {
      if (!seen.has(c.rank)) {
        uniq.push(c);
        seen.add(c.rank);
      }
    }
    // janelas deslizantes; permite 1 coringa preenchendo um único buraco (diff === 2)
    for (let i = 0; i < uniq.length; i++) {
      const run = [uniq[i]];
      let usedJoker = false;
      for (let j = i + 1; j < uniq.length; j++) {
        const prev = run[run.length - 1];
        const diff = RANK_ORDER[uniq[j].rank] - RANK_ORDER[prev.rank];
        if (diff === 1) {
          run.push(uniq[j]);
        } else if (diff === 2 && !usedJoker && jokers.length >= 1) {
          run.push(jokers[0]); // coringa prensado no buraco
          run.push(uniq[j]);
          usedJoker = true;
        } else break;
      }
      if (run.length >= 3 && isValidRun(run)) best = pickBigger(best, run);
    }
  }
  return best;
}

function pickBigger(a, b) {
  if (!a) return b;
  return b.length > a.length ? b : a;
}

// Descartar: prefere soltar cartas de maior pontuação e menos conectadas
function aiChooseDiscard(ai) {
  let worst = null;
  let worstScore = -Infinity;
  for (const c of ai.hand) {
    let s = cardValue(c); // pontuação pesa contra manter
    // penaliza descartar cartas conectadas (subtrai utilidade)
    const rankMates = ai.hand.filter(
      (x) => x !== c && x.rank === c.rank,
    ).length;
    const suitMates = ai.hand.filter(
      (x) =>
        x !== c &&
        x.suit === c.suit &&
        Math.abs(RANK_ORDER[x.rank] - RANK_ORDER[c.rank]) <= 2,
    ).length;
    s -= rankMates * 8 + suitMates * 5;
    if (c.joker) s -= 100; // nunca descarta coringa
    if (s > worstScore) {
      worstScore = s;
      worst = c;
    }
  }
  return worst;
}

/* ============================================================
   FIM DE RODADA / PONTUAÇÃO
   ============================================================ */
function endRoundByExhaustion() {
  busy = false;
  log("Cartas acabaram — rodada encerrada.");
  finishRound(-1);
}

function finishRound(winnerId) {
  busy = true;
  const rows = [];
  for (const p of state.players) {
    if (p.out) {
      rows.push({ p, pts: 0, skipped: true });
      continue;
    }
    const pts =
      p.id === winnerId ? 0 : p.hand.reduce((sum, c) => sum + cardValue(c), 0);
    p.score += pts;
    rows.push({ p, pts });
  }
  // marca eliminados
  for (const p of state.players) {
    if (!p.out && p.score >= ELIMINATION) p.out = true;
  }

  const alive = state.players.filter((p) => !p.out);
  const gameOver = alive.length <= 1;
  showResult(winnerId, rows, gameOver, alive[0]);
}

function nextRound() {
  hideModal("resultModal");
  const alive = state.players.filter((p) => !p.out);
  if (alive.length <= 1) {
    showScreen("start");
    return;
  }
  state.round++;
  state.starter = (state.starter + 1) % state.players.length;
  dealRound();
  renderAll();
  if (state.players[state.current].isHuman) {
    busy = false;
    log(`Rodada ${state.round} — sua vez!`);
  } else {
    busy = true;
    setTimeout(() => aiTurn(state.players[state.current]), 800);
  }
}

/* ============================================================
   RENDERIZAÇÃO
   ============================================================ */
function renderAll() {
  renderOpponents();
  renderPiles();
  renderMelds();
  renderHand();
  renderStatus();
  updateActionButtons();
}

function renderOpponents() {
  const wrap = document.getElementById("opponents");
  wrap.innerHTML = "";
  for (const p of state.players) {
    if (p.isHuman) continue;
    const el = document.createElement("div");
    el.className =
      "opponent" +
      (state.current === p.id ? " active" : "") +
      (p.out ? " out" : "");
    let mini = "";
    const n = Math.min(p.hand.length, 9);
    for (let i = 0; i < n; i++) mini += '<div class="mini-card"></div>';
    el.innerHTML = `
      <div class="opp-name">${p.out ? "&#128128; " : ""}${escapeHtml(p.name)}</div>
      <div class="opp-meta">${p.out ? "Eliminado" : p.hand.length + " cartas"} · ${p.score} pts</div>
      <div class="opp-cards">${mini}</div>`;
    wrap.appendChild(el);
  }
}

function renderPiles() {
  const stock = document.getElementById("stockPile");
  const discard = document.getElementById("discardPile");
  document.getElementById("stockCount").textContent = state.deck.length;

  const myTurnDraw = state.current === 0 && state.phase === "draw" && !busy;
  stock.classList.toggle("clickable", myTurnDraw);
  stock.classList.toggle("highlight", myTurnDraw);

  // descarte
  discard.querySelector(".card, .pile-empty")?.remove();
  const top = state.discard[state.discard.length - 1];
  if (top) {
    discard.insertBefore(cardEl(top), discard.firstChild);
  } else {
    const empty = document.createElement("div");
    empty.className = "pile-empty";
    empty.textContent = "Vazio";
    discard.insertBefore(empty, discard.firstChild);
  }
  const canTakeDiscard = myTurnDraw && state.discard.length > 0;
  discard.classList.toggle("clickable", canTakeDiscard);
  discard.classList.toggle("highlight", canTakeDiscard);
}

function renderMelds() {
  const wrap = document.getElementById("melds");
  wrap.innerHTML = "";
  const canAdd =
    state.current === 0 && state.phase === "act" && selected.size > 0 && !busy;
  for (const m of state.melds) {
    const el = document.createElement("div");
    el.className = "meld" + (canAdd ? " droppable" : "");
    const owner = state.players.find((p) => p.id === m.owner);
    const cardsHtml = document.createElement("div");
    cardsHtml.className = "meld-cards";
    const canGrab = humanCanGrabJoker(m);
    for (const c of m.cards) {
      const ce = cardEl(c);
      if (c.joker && canGrab) {
        ce.classList.add("swappable");
        ce.title =
          "Pegar este coringa (troca pela carta correspondente da sua mão)";
        ce.addEventListener("click", (ev) => {
          ev.stopPropagation();
          trySwapJoker(m.id);
        });
      }
      cardsHtml.appendChild(ce);
    }
    el.innerHTML = `<div class="meld-owner">${escapeHtml(owner ? owner.name : "")}</div>`;
    el.appendChild(cardsHtml);
    if (canAdd) el.addEventListener("click", () => tryAddToMeld(m.id));
    wrap.appendChild(el);
  }
}

function tryAddToMeld(meldId) {
  if (busy || state.phase !== "act" || state.current !== 0) return;
  const me = state.players[0];
  const cards = me.hand.filter((c) => selected.has(c.id));
  const m = state.melds.find((x) => x.id === meldId);
  if (!m || cards.length === 0) return;
  if (!isValidMeld([...m.cards, ...cards])) {
    flashHint("Não encaixa nesse jogo.");
    return;
  }
  m.cards = sortMeld([...m.cards, ...cards], meldType([...m.cards, ...cards]));
  me.hand = me.hand.filter((c) => !selected.has(c.id));
  selected.clear();
  log("Você encaixou carta(s).");
  checkHumanWin();
  renderAll();
}

function renderHand() {
  const wrap = document.getElementById("hand");
  wrap.innerHTML = "";
  const me = state.players[0];
  for (const c of me.hand) {
    const el = cardEl(c);
    if (selected.has(c.id)) el.classList.add("selected");
    if (c.id === state.justDrewId) el.classList.add("just-drew");
    if (isBurnable(c)) el.classList.add("burnable");
    el.addEventListener("click", () => toggleSelect(c.id));
    wrap.appendChild(el);
  }
}

function toggleSelect(id) {
  if (busy || state.current !== 0) return;
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  renderHand();
  renderMelds();
  updateActionButtons();
}

function renderStatus() {
  document.getElementById("roundNum").textContent = state.round;
  document.getElementById("humanName").textContent = state.players[0].name;
  document.getElementById("humanScore").textContent = state.players[0].score;
}

function updateActionButtons() {
  const me = state.players[0];
  const myAct = state.current === 0 && state.phase === "act" && !busy;
  const cards = me.hand.filter((c) => selected.has(c.id));

  const meldBtn = document.getElementById("meldBtn");
  const addBtn = document.getElementById("addBtn");
  const burnBtn = document.getElementById("burnBtn");
  const discardBtn = document.getElementById("discardBtn");

  meldBtn.disabled = !(myAct && meldType(cards));
  addBtn.disabled = !(
    myAct &&
    !state.pendingJokerId &&
    cards.length > 0 &&
    state.melds.some((m) => isValidMeld([...m.cards, ...cards]))
  );
  burnBtn.disabled = !(myAct && cards.length === 1 && isBurnable(cards[0]));
  discardBtn.disabled = !(
    myAct &&
    selected.size === 1 &&
    !state.pendingJokerId
  );

  const hint = document.getElementById("turnHint");
  if (busy || state.current !== 0) {
    hint.textContent = `Vez de ${state.players[state.current].name}...`;
  } else if (state.phase === "draw") {
    hint.textContent = "Sua vez — compre uma carta (monte ou descarte).";
  } else if (state.pendingJokerId) {
    hint.textContent =
      "Você pegou um coringa da mesa — desça um jogo com ele para poder descartar.";
  } else {
    hint.textContent =
      "Desça jogos, encaixe cartas e descarte 1 para encerrar.";
  }
}

/* ------------------ Render de carta ------------------ */
function cardEl(card) {
  const el = document.createElement("div");
  el.className = "card " + cardColor(card) + (card.joker ? " joker" : "");
  el.dataset.id = card.id;
  if (card.joker) {
    el.innerHTML = `<div class="pip">&#127183;</div><div class="jlabel">CORINGA</div>`;
  } else {
    const sym = SUIT_SYMBOL[card.suit];
    el.innerHTML = `
      <div class="rank"><span class="r">${card.rank}</span><span class="s">${sym}</span></div>
      <div class="pip">${sym}</div>
      <div class="rank br"><span class="r">${card.rank}</span><span class="s">${sym}</span></div>`;
  }
  return el;
}

function cardLabel(card) {
  if (card.joker) return "Coringa";
  return `${card.rank}${SUIT_SYMBOL[card.suit]}`;
}

/* ============================================================
   RESULTADO (modal)
   ============================================================ */
function showResult(winnerId, rows, gameOver, champion) {
  const title = document.getElementById("resultTitle");
  const body = document.getElementById("resultBody");
  const btn = document.getElementById("resultBtn");

  let html = "";
  if (gameOver) {
    title.textContent = "Fim de jogo!";
    const iWon = champion && champion.isHuman;
    html += `<div class="result-win">${iWon ? "&#127942; Você venceu!" : "&#127942; " + escapeHtml(champion ? champion.name : "—") + " venceu!"}</div>`;
  } else {
    title.textContent = "Fim da rodada";
    const w = state.players.find((p) => p.id === winnerId);
    if (w)
      html += `<div class="result-win">${w.isHuman ? "Você bateu!" : escapeHtml(w.name) + " bateu!"}</div>`;
    else html += `<div class="result-win">Rodada encerrada</div>`;
  }

  html += `<table class="result-table"><thead><tr>
    <th>Jogador</th><th class="num">Rodada</th><th class="num">Total</th><th>Status</th>
  </tr></thead><tbody>`;
  const ordered = [...rows].sort((a, b) => a.p.score - b.p.score);
  for (const row of ordered) {
    const cls = (row.p.isHuman ? "me " : "") + (row.p.out ? "out" : "");
    html += `<tr class="${cls}">
      <td>${escapeHtml(row.p.name)}${row.p.isHuman ? " (você)" : ""}</td>
      <td class="num">+${row.pts}</td>
      <td class="num">${row.p.score}</td>
      <td>${row.p.out ? "Eliminado" : "Ativo"}</td>
    </tr>`;
  }
  html += `</tbody></table>`;
  body.innerHTML = html;

  btn.textContent = gameOver ? "Jogar novamente" : "Próxima rodada";
  showModal("resultModal");
}

/* ============================================================
   HELPERS DE UI
   ============================================================ */
function showScreen(name) {
  document
    .getElementById("startScreen")
    .classList.toggle("hidden", name !== "start");
  document
    .getElementById("gameScreen")
    .classList.toggle("hidden", name !== "game");
}
function showModal(id) {
  document.getElementById(id).classList.remove("hidden");
}
function hideModal(id) {
  document.getElementById(id).classList.add("hidden");
}

let logLines = [];
function log(msg) {
  logLines.push(msg);
  logLines = logLines.slice(-5);
  const el = document.getElementById("log");
  el.innerHTML = logLines.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
}

let hintTimer = null;
function flashHint(msg) {
  const hint = document.getElementById("turnHint");
  const prev = hint.textContent;
  hint.textContent = msg;
  hint.style.color = "#ffcf6b";
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hint.style.color = "";
    updateActionButtons();
  }, 1800);
}

function escapeHtml(str) {
  return String(str).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

/* ============================================================
   LIGAÇÃO DE EVENTOS
   ============================================================ */
document.addEventListener("DOMContentLoaded", () => {
  // seletor de oponentes
  let numOpponents = 2;
  document.querySelectorAll("#opponentSeg .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document
        .querySelectorAll("#opponentSeg .seg-btn")
        .forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      numOpponents = parseInt(b.dataset.value, 10);
    });
  });

  document.getElementById("startBtn").addEventListener("click", () => {
    const name = document.getElementById("playerName").value.trim();
    startGame(numOpponents, name);
  });

  document
    .getElementById("rulesBtnStart")
    .addEventListener("click", () => showModal("rulesModal"));
  document
    .getElementById("rulesBtn")
    .addEventListener("click", () => showModal("rulesModal"));
  document
    .getElementById("closeRules")
    .addEventListener("click", () => hideModal("rulesModal"));
  document.getElementById("rulesModal").addEventListener("click", (e) => {
    if (e.target.id === "rulesModal") hideModal("rulesModal");
  });

  document.getElementById("menuBtn").addEventListener("click", () => {
    if (confirm("Voltar ao menu inicial? A partida atual será perdida."))
      showScreen("start");
  });

  // piles
  document
    .getElementById("stockPile")
    .addEventListener("click", () => humanDraw("stock"));
  document
    .getElementById("discardPile")
    .addEventListener("click", () => humanDraw("discard"));

  // ações
  document.getElementById("meldBtn").addEventListener("click", humanMeld);
  document.getElementById("addBtn").addEventListener("click", humanAdd);
  document.getElementById("burnBtn").addEventListener("click", humanBurn);
  document.getElementById("discardBtn").addEventListener("click", humanDiscard);
  document.getElementById("sortBtn").addEventListener("click", () => {
    sortHand(state.players[0]);
    renderHand();
  });

  document.getElementById("resultBtn").addEventListener("click", nextRound);
});
