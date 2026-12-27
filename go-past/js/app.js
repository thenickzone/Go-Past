// Go Past Phase 1 interactive simulator, inspector, and PMO console.

import { RULES_CONFIG } from './config.js';
import {
  BOARD_SPACES,
  DISTRICTS,
  CHANCE_CARDS,
  COMMUNITY_CHEST_CARDS,
  MAIN_POOL_CARDS,
  MOVEMENT_CARDS,
  ALL_CARDS,
  GLOSSARY,
  BOONS,
  SILVER_TOKENS,
  deckCountsSummary,
} from './data.js';
import {
  createGame,
  stepTurn,
  getOwnedSpaces,
  getSpace,
} from './engine.js';
import { runBatch, getAgentForSeat } from './ai.js';

const DEFAULT_SEATS = [
  { name: 'Seat 1', aiTier: 'dumb', boonId: 'shop_owner' },
  { name: 'Seat 2', aiTier: 'smart', boonId: 'moneybags' },
  { name: 'Seat 3', aiTier: 'aggressive', boonId: 'construction_worker' },
  { name: 'Seat 4', aiTier: 'smart', boonId: 'the_homie' },
];

const HANDOFF_PROMPT = `We are building Go Past inside /go-past/ (Phase 1 is complete; The Wilderness remains untouched as reference).
Read /go-past/GO_PAST_PMO.md first.
Note: Remember this project will live in the empty GitHub repo Go-Past — never overwrite The-Wilderness.
Start Phase 2: minimal playable 1–4 player local board UI on /go-past, animated banner/reaction queue with (i) footnotes, hoverable capitalized property terms + glossary popover, Bodega custom pricing modal, and Rento-style trade modal (including face-up offered & face-down requested cards).
Only read /go-past/js/config.js, /go-past/js/data.js, and /go-past/js/engine.js to start—keep token use lean.`;

const PMO_MILESTONES = [
  { phase: 'Phase 1', scope: 'PMO workbook, modular rules engine, 3-tier AI sim, workbench console', status: 'Active' },
  { phase: 'Phase 2', scope: 'Minimal playable board, banners, glossary, Bodega pricing & Rento trades', status: 'Next (fresh chat)' },
  { phase: 'Phase 3', scope: 'Design Studio (2 pixel + 2 cynical Corporate Memphis), 2.5D houses, 20 tokens', status: 'Pending' },
  { phase: 'Phase 4', scope: 'Online multiplayer (Cloudflare Worker/WebRTC), compendium & rulebook', status: 'Pending' },
];

const PMO_DECISIONS = [
  'D-01 · Objective: first player to pass Go 10 times wins (1–4 players).',
  'D-02 · Starting cash: $750 (8×$25, 5×$50, 3×$100); Moneybags starts with $1,500.',
  'D-03 · Forced buyouts: Properties 3× (destroys houses); Utilities & Trains 5× ($500).',
  'D-04 · Block rule: "black" corrected to "block" — skips effects and prevents travel.',
  'D-05 · Jail: pay bail ($50) and still move on that same turn.',
  'D-06 · Card Shop (Free Parking): buy pool cards for $100, sell for $50.',
  'D-07 · Bankruptcy: return to Go and reset cash to $200.',
  'D-08 · Pass Go catch-up: player with fewest properties may buy 1 unowned asset for 2×.',
];

const PMO_QUESTIONS = [
  { id: 'Q-01', q: 'Last 2 starting boons (answer cut off)', def: 'TBD Boon 7 & 8 slots', gate: 'Phase 2' },
  { id: 'Q-02', q: 'Remaining 10 silver token nouns (of 20)', def: '10 named + 10 TBD', gate: 'Phase 3' },
  { id: 'Q-03', q: 'Names/counts for 11 extra Community Chest cards', def: 'Provisional 2× each', gate: 'Phase 2' },
  { id: 'Q-04', q: 'Final Main Pool counts & 2× Move rarity', def: 'Block 6×, Unblock 12×', gate: 'Balance' },
  { id: 'Q-05', q: 'Can corners (Go, Jail, Card Shop) be blocked?', def: 'No (prevents soft-locks)', gate: 'Confirm' },
  { id: 'Q-06', q: 'Bodega owner buy price & card count', def: '$100 default, X random cards', gate: 'Confirm' },
  { id: 'Q-07', q: 'Pass Go catch-up tie-breaker', def: 'Fewest props → lap → cash', gate: 'Confirm' },
  { id: 'Q-08', q: 'Do bankrupt players keep owned properties?', def: 'Yes, cash resets to $200', gate: 'Confirm' },
];

const uiState = {
  seatCount: 4,
  seats: DEFAULT_SEATS.map((s) => ({ ...s })),
  boardFilter: 'all',
  cardFilter: 'all',
  replayState: null,
};

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getActiveSeats() {
  return uiState.seats.slice(0, uiState.seatCount).map((s, idx) => ({
    id: `p${idx}`,
    name: s.name,
    aiTier: s.aiTier,
    boonId: s.boonId,
  }));
}

function renderSeatConfig() {
  const wrap = document.getElementById('seat-config');
  wrap.innerHTML = uiState.seats.slice(0, uiState.seatCount).map((seat, idx) => `
    <div class="seat-row">
      <div class="seat-row-head">
        <span>${esc(seat.name)}</span>
        <span class="meta-text">Seat ${idx + 1}</span>
      </div>
      <label>
        AI difficulty
        <select data-seat-tier="${idx}">
          <option value="dumb" ${seat.aiTier === 'dumb' ? 'selected' : ''}>Dumb</option>
          <option value="smart" ${seat.aiTier === 'smart' ? 'selected' : ''}>Smart</option>
          <option value="aggressive" ${seat.aiTier === 'aggressive' ? 'selected' : ''}>Aggressive</option>
        </select>
      </label>
      <label>
        Starting boon
        <select data-seat-boon="${idx}">
          ${BOONS.map((b) => `
            <option value="${esc(b.id)}" ${seat.boonId === b.id ? 'selected' : ''}>
              ${esc(b.name)}${b.status === 'tbd' ? ' (TBD)' : ''}
            </option>
          `).join('')}
        </select>
      </label>
    </div>
  `).join('');

  wrap.querySelectorAll('[data-seat-tier]').forEach((el) => {
    el.addEventListener('change', (e) => {
      uiState.seats[Number(e.target.dataset.seatTier)].aiTier = e.target.value;
    });
  });
  wrap.querySelectorAll('[data-seat-boon]').forEach((el) => {
    el.addEventListener('change', (e) => {
      uiState.seats[Number(e.target.dataset.seatBoon)].boonId = e.target.value;
    });
  });
}

function executeBatch() {
  const seed = document.getElementById('cfg-seed').value.trim() || 'GO-PAST-1';
  const runs = Number(document.getElementById('cfg-runs').value) || 100;
  const summary = runBatch({ seed, runs, players: getActiveSeats() });

  document.getElementById('batch-meta').textContent =
    `${summary.completed}/${summary.runs} completed · ${summary.capped} capped · Seed ${seed}`;

  const metrics = [
    { label: 'Average turns', value: summary.avgTurns, sub: `Range ${summary.minTurns}–${summary.maxTurns}` },
    { label: 'Forced buyouts', value: summary.metrics.totalBuyouts, sub: `${summary.metrics.propertyBuyouts} prop (3×) · ${summary.metrics.assetBuyouts} asset (5×)` },
    { label: 'Blocks placed', value: summary.metrics.blocksPlaced, sub: `${summary.metrics.blocksRemoved} removed` },
    { label: 'Bankruptcies', value: summary.metrics.bankruptcies, sub: `Resets to Go ($${RULES_CONFIG.bankruptcyResetCash})` },
    { label: 'Catch-up & trades', value: summary.metrics.catchupPurchases + summary.metrics.trades, sub: `${summary.metrics.catchupPurchases} catch-up · ${summary.metrics.trades} trades` },
  ];

  document.getElementById('batch-summary').innerHTML = metrics.map((m) => `
    <div class="metric-cell">
      <div class="metric-label">${esc(m.label)}</div>
      <div class="metric-value">${esc(m.value)}</div>
      <div class="metric-sub">${esc(m.sub)}</div>
    </div>
  `).join('');

  const tierEl = document.getElementById('tier-breakdown');
  tierEl.innerHTML = `<div class="bar-list">${['dumb', 'smart', 'aggressive'].map((tier) => {
    const seats = summary.seatsByTier[tier] || 0;
    const wins = summary.winsByTier[tier] || 0;
    const pct = summary.completed > 0 ? (wins / summary.completed) * 100 : 0;
    const label = tier[0].toUpperCase() + tier.slice(1);
    return `
      <div>
        <div class="bar-item-top">
          <span>${esc(label)} <span class="meta-text">· ${seats} seat(s)</span></span>
          <span class="bar-num">${wins} wins (${pct.toFixed(1)}%)</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="transform: scaleX(${Math.max(0, Math.min(1, pct / 100))})"></div></div>
      </div>
    `;
  }).join('')}</div>`;

  const boonEl = document.getElementById('boon-breakdown');
  const activeBoons = Object.keys(summary.seatsByBoon);
  boonEl.innerHTML = `<div class="bar-list">${activeBoons.map((id) => {
    const boon = BOONS.find((b) => b.id === id);
    const wins = summary.winsByBoon[id] || 0;
    const pct = summary.completed > 0 ? (wins / summary.completed) * 100 : 0;
    return `
      <div>
        <div class="bar-item-top">
          <span>${esc(boon ? boon.name : id)}</span>
          <span class="bar-num">${wins} wins (${pct.toFixed(1)}%)</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="transform: scaleX(${Math.max(0, Math.min(1, pct / 100))})"></div></div>
      </div>
    `;
  }).join('')}</div>`;
}

function resetReplay() {
  const seed = document.getElementById('cfg-seed').value.trim() || 'GO-PAST-1';
  uiState.replayState = createGame({ seed, players: getActiveSeats() });
  renderReplay();
}

function advanceReplay(turns) {
  if (!uiState.replayState) resetReplay();
  const s = uiState.replayState;
  for (let i = 0; i < turns && !s.winnerId && s.phase !== 'GAME_OVER'; i++) {
    stepTurn(s, getAgentForSeat(s));
  }
  renderReplay();
}

function renderReplay() {
  const s = uiState.replayState;
  if (!s) return;

  const status = document.getElementById('replay-status');
  if (s.winnerId) {
    const winner = s.players.find((p) => p.id === s.winnerId);
    status.textContent = `Finished on turn ${s.turnNumber} · Winner: ${winner?.name} (${winner?.aiTier})`;
  } else if (s.capped) {
    status.textContent = `Stopped at safety cap (${s.turnNumber} turns)`;
  } else {
    status.textContent = `Seed ${s.seed} · Turn ${s.turnNumber} · Next: ${s.players[s.activeIndex]?.name}`;
  }

  document.getElementById('replay-players').innerHTML = s.players.map((p, idx) => {
    const boon = BOONS.find((b) => b.id === p.boonId);
    const owned = getOwnedSpaces(s, p.id).length;
    const cls = s.winnerId === p.id ? 'winner' : s.activeIndex === idx && !s.winnerId ? 'active' : '';
    return `
      <div class="player-card ${cls}">
        <div class="player-title">
          <span>${esc(p.name)}</span>
          <span class="bar-num">${p.laps}/${RULES_CONFIG.lapTarget}</span>
        </div>
        <div class="player-stats">
          <span>$${p.cash} · ${esc(p.aiTier)} · ${esc(boon?.name || p.boonId)}</span>
          <span>Space ${p.position}: ${esc(getSpace(p.position).name)}</span>
          <span>Props: ${owned} · Hand: ${p.hand.length} · Move: ${p.moveHand.length}</span>
          <span>Buyouts: ${p.stats.buyoutsMade} · Broke: ${p.stats.bankruptcies}</span>
        </div>
      </div>
    `;
  }).join('');

  const recent = s.banners.slice().reverse().slice(0, 60);
  document.getElementById('replay-log').innerHTML = recent.length
    ? recent.map((b) => `
      <div class="log-row">
        <span class="log-turn">#${b.turn}</span>
        <span class="log-kind">${esc(b.title)}</span>
        <span>${esc(b.body)}${b.footnote ? ` <span class="footnote">${esc(b.footnote)}</span>` : ''}</span>
      </div>
    `).join('')
    : '<div class="log-row"><span class="log-turn">—</span><span class="log-kind">Ready</span><span>Click Step 1 Turn to watch events and banner records.</span></div>';

  const done = Boolean(s.winnerId || s.phase === 'GAME_OVER');
  document.getElementById('replay-step-1').disabled = done;
  document.getElementById('replay-step-10').disabled = done;
  document.getElementById('replay-finish').disabled = done;
}

function renderBoard() {
  const tbody = document.getElementById('board-tbody');
  const filtered = BOARD_SPACES.filter((sp) => {
    if (uiState.boardFilter === 'property') return sp.kind === 'property';
    if (uiState.boardFilter === 'asset') return sp.kind === 'train' || sp.kind === 'utility';
    if (uiState.boardFilter === 'special') return !['property', 'train', 'utility'].includes(sp.kind);
    return true;
  });

  tbody.innerHTML = filtered.map((sp) => {
    const dist = sp.district ? DISTRICTS[sp.district] : null;
    const typeLabel = dist
      ? `<span class="swatch" style="background:${dist.color}"></span>${esc(dist.label)}`
      : esc(sp.kind.toUpperCase());
    const buyout = sp.price > 0 ? `$${sp.price * sp.buyoutMultiplier} (${sp.buyoutMultiplier}×)` : '—';
    let ownerFx = '—';
    let visitorFx = '—';
    if (dist) {
      ownerFx = dist.ownerEffect;
      visitorFx = dist.visitorEffect;
    } else if (sp.kind === 'tax') {
      ownerFx = 'Block or remove a block on any non-corner space.';
      visitorFx = 'Same';
    } else if (sp.kind === 'train') {
      ownerFx = 'Travel between any of the 4 stations.';
      visitorFx = 'Move forward 1 stop & pay $50 fare.';
    } else if (sp.utilityType === 'electric') {
      ownerFx = 'Take an additional turn.';
      visitorFx = 'Skip your next turn.';
    } else if (sp.utilityType === 'water') {
      ownerFx = 'Draw 1 card.';
      visitorFx = 'Discard 1 card.';
    } else if (sp.kind === 'cardshop') {
      ownerFx = 'Buy pool card for $100 or sell for $50.';
      visitorFx = 'Same';
    } else if (sp.kind === 'jail') {
      ownerFx = 'Pay $50 bail and move on the same turn.';
      visitorFx = 'Just visiting.';
    } else if (sp.kind === 'gotojail') {
      ownerFx = 'Go straight to Jail.';
      visitorFx = 'Same';
    }

    return `
      <tr>
        <td class="num">${sp.index}</td>
        <td><strong>${esc(sp.name)}</strong></td>
        <td>${typeLabel}</td>
        <td class="num">${sp.price > 0 ? `$${sp.price}` : '—'}</td>
        <td class="num">${buyout}</td>
        <td class="num">${sp.maxHouses > 0 ? sp.maxHouses + 1 : '—'}</td>
        <td>${esc(ownerFx)}</td>
        <td>${esc(visitorFx)}</td>
      </tr>
    `;
  }).join('');
}

function renderCards() {
  const counts = deckCountsSummary();
  document.getElementById('cards-meta').textContent =
    `${counts.total} total cards (${counts.chance} Chance · ${counts.chest} Chest · ${counts.main} Main · ${counts.movement} Move) · ${GLOSSARY.length} glossary terms`;

  const container = document.getElementById('cards-container');
  const f = uiState.cardFilter;

  if (f === 'glossary') {
    container.innerHTML = `
      <table class="data-table">
        <thead><tr><th>Term</th><th>Kind</th><th>Inline Hover?</th><th>Definition</th></tr></thead>
        <tbody>
          ${GLOSSARY.map((g) => `
            <tr>
              <td><strong>${esc(g.term)}</strong></td>
              <td>${esc(g.kind)}</td>
              <td>${g.hoverable ? 'Capitalized & hoverable' : 'Quiet glossary only'}</td>
              <td>${esc(g.definition)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    return;
  }

  if (f === 'roster') {
    container.innerHTML = `
      <table class="data-table">
        <thead><tr><th>Category</th><th>Name</th><th>Status</th><th>Details</th></tr></thead>
        <tbody>
          ${BOONS.map((b) => `
            <tr>
              <td>Starting Boon</td>
              <td><strong>${esc(b.name)}</strong></td>
              <td class="${b.status === 'tbd' ? 'tbd-note' : ''}">${b.status === 'tbd' ? 'TBD' : 'Confirmed'}</td>
              <td>${esc(b.text)}</td>
            </tr>
          `).join('')}
          ${SILVER_TOKENS.map((t) => `
            <tr>
              <td>Silver Token</td>
              <td>${esc(t.name)}</td>
              <td class="${t.status === 'tbd' ? 'tbd-note' : ''}">${t.status === 'tbd' ? 'TBD' : 'Confirmed'}</td>
              <td>${t.status === 'tbd' ? 'Awaiting noun (PMO Q-02)' : 'Heavy silver token slot'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    return;
  }

  const list = f === 'all'
    ? ALL_CARDS
    : f === 'chance'
      ? CHANCE_CARDS
      : f === 'chest'
        ? COMMUNITY_CHEST_CARDS
        : f === 'main'
          ? MAIN_POOL_CARDS
          : MOVEMENT_CARDS;

  container.innerHTML = `
    <table class="data-table">
      <thead><tr><th>Card</th><th>Deck</th><th class="num">Count</th><th>Effect &amp; footnote</th><th>Capitalized terms</th></tr></thead>
      <tbody>
        ${list.map((c) => `
          <tr>
            <td><strong>${esc(c.name)}</strong>${c.provisional ? ' <span class="tbd-note">· Provisional</span>' : ''}</td>
            <td>${esc(c.deck)}</td>
            <td class="num">${c.count}×</td>
            <td>${esc(c.text)}${c.footnote ? `<br><span class="footnote">(i) ${esc(c.footnote)}</span>` : ''}</td>
            <td>${c.terms?.length ? esc(c.terms.join(', ')) : '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderPMO() {
  document.getElementById('pmo-milestones').innerHTML = PMO_MILESTONES.map((m) => `
    <tr>
      <td><strong>${esc(m.phase)}</strong></td>
      <td>${esc(m.scope)}</td>
      <td>${esc(m.status)}</td>
    </tr>
  `).join('');

  document.getElementById('pmo-decisions').innerHTML = PMO_DECISIONS.map((d) => `<li>${esc(d)}</li>`).join('');
  document.getElementById('pmo-q-count').textContent = `${PMO_QUESTIONS.length} tracked items`;
  document.getElementById('pmo-questions').innerHTML = PMO_QUESTIONS.map((q) => `
    <tr>
      <td class="log-turn">${esc(q.id)}</td>
      <td>${esc(q.q)}</td>
      <td>${esc(q.def)}</td>
      <td>${esc(q.gate)}</td>
    </tr>
  `).join('');
  document.getElementById('handoff-text').textContent = HANDOFF_PROMPT;
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${tabName}`);
  });
}

function bindEvents() {
  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('cfg-count').addEventListener('change', (e) => {
    uiState.seatCount = Number(e.target.value);
    renderSeatConfig();
    resetReplay();
  });

  document.getElementById('run-batch-top').addEventListener('click', () => {
    switchTab('simulator');
    executeBatch();
  });

  document.getElementById('replay-reset').addEventListener('click', resetReplay);
  document.getElementById('replay-step-1').addEventListener('click', () => advanceReplay(1));
  document.getElementById('replay-step-10').addEventListener('click', () => advanceReplay(10));
  document.getElementById('replay-finish').addEventListener('click', () => advanceReplay(RULES_CONFIG.safetyTurnCap));

  document.querySelectorAll('[data-board-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.boardFilter = btn.dataset.boardFilter;
      document.querySelectorAll('[data-board-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      renderBoard();
    });
  });

  document.querySelectorAll('[data-card-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.cardFilter = btn.dataset.cardFilter;
      document.querySelectorAll('[data-card-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      renderCards();
    });
  });

  document.getElementById('copy-handoff').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(HANDOFF_PROMPT);
      document.getElementById('copy-feedback').textContent = 'Copied to clipboard';
    } catch {
      document.getElementById('copy-feedback').textContent = 'Select and copy the text box below';
    }
  });
}

renderSeatConfig();
renderBoard();
renderCards();
renderPMO();
bindEvents();
executeBatch();
resetReplay();
