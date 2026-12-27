// Go Past headless deterministic rules engine.
// Designed for zero-DOM execution, seeded replay, animated banner records,
// and direct drop-in reuse behind Phase 4 host-authoritative multiplayer.

import { RULES_CONFIG, createRng, makeBillBreakdown } from './config.js';
import {
  BOARD_SPACES,
  DISTRICTS,
  CHANCE_CARDS,
  COMMUNITY_CHEST_CARDS,
  MAIN_POOL_CARDS,
  MOVEMENT_CARDS,
  CARD_BY_ID,
  BOONS,
  SILVER_TOKENS,
  expandDeck,
  ordinalWord,
} from './data.js';

export const NET_HIDDEN_CARD = '__HIDDEN_CARD__';

function createPlayerStats() {
  return {
    turns: 0,
    rolls: 0,
    buyoutsMade: 0,
    buyoutsSuffered: 0,
    propertyBuyouts: 0,
    assetBuyouts: 0,
    housesBuilt: 0,
    cardsPlayed: 0,
    moveCardsPlayed: 0,
    blocksPlaced: 0,
    blocksRemoved: 0,
    bankruptcies: 0,
    tradesCompleted: 0,
    catchupBuys: 0,
    cashEarned: 0,
    cashSpent: 0,
    bodegaRevenue: 0,
  };
}

export function isCorner(spaceIndex) {
  return RULES_CONFIG.cornerIndices.includes(spaceIndex);
}

export function getSpace(spaceIndex) {
  const n = RULES_CONFIG.boardSize;
  const idx = ((spaceIndex % n) + n) % n;
  return BOARD_SPACES[idx];
}

export function getDistrict(spaceIndex) {
  const sp = getSpace(spaceIndex);
  return sp.district ? DISTRICTS[sp.district] : null;
}

export function getPlayer(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

export function getOwnedSpaces(state, playerId) {
  const out = [];
  for (let i = 0; i < BOARD_SPACES.length; i++) {
    const slot = state.ownership[i];
    if (slot && slot.ownerId === playerId) out.push(i);
  }
  return out;
}

export function getDistrictSpaces(districtId) {
  return BOARD_SPACES.filter((s) => s.kind === 'property' && s.district === districtId).map((s) => s.index);
}

export function ownsFullDistrict(state, playerId, districtId) {
  const indices = getDistrictSpaces(districtId);
  return indices.length > 0 && indices.every((idx) => state.ownership[idx]?.ownerId === playerId);
}

export function getStageX(state, spaceIndex) {
  const slot = state.ownership[spaceIndex];
  if (!slot) return 1;
  const sp = getSpace(spaceIndex);
  if (sp.kind !== 'property') return 1;
  const maxStage = sp.maxHouses > 0 ? sp.maxHouses + 1 : 1;
  const extra = slot.houses + (slot.hasSafeHouse ? 1 : 0);
  return Math.min(maxStage, 1 + extra);
}

export function hasHotel(state, spaceIndex) {
  const sp = getSpace(spaceIndex);
  const slot = state.ownership[spaceIndex];
  if (!slot || sp.kind !== 'property' || sp.maxHouses <= 0) return false;
  return slot.houses >= sp.maxHouses;
}

export function getAssetValue(state, spaceIndex) {
  const sp = getSpace(spaceIndex);
  const slot = state.ownership[spaceIndex];
  if (!slot || sp.price <= 0) return 0;
  const dist = getDistrict(spaceIndex);
  const houseVal = dist ? slot.houses * dist.houseCost : 0;
  return sp.price + houseVal;
}

export function getBuyoutCost(state, spaceIndex, multiplierOverride = null) {
  const sp = getSpace(spaceIndex);
  const slot = state.ownership[spaceIndex];
  if (!slot || sp.price <= 0) return 0;
  if (sp.kind === 'property') {
    const mult = multiplierOverride ?? RULES_CONFIG.propertyBuyoutMultiplier;
    return getAssetValue(state, spaceIndex) * mult;
  }
  if (sp.kind === 'train' || sp.kind === 'utility') {
    const mult = multiplierOverride ?? RULES_CONFIG.assetBuyoutMultiplier;
    return sp.price * mult;
  }
  return 0;
}

export function canBuildOn(state, playerId, spaceIndex, allowSafeHouseToken = false) {
  const sp = getSpace(spaceIndex);
  const slot = state.ownership[spaceIndex];
  const dist = getDistrict(spaceIndex);
  if (!slot || slot.ownerId !== playerId || sp.kind !== 'property' || !dist || !dist.allowHouses) {
    return false;
  }
  if (slot.houses >= sp.maxHouses) return false;
  if (ownsFullDistrict(state, playerId, sp.district)) return true;
  if (allowSafeHouseToken) {
    const player = getPlayer(state, playerId);
    if (player && player.safeHouseTokens > 0 && !slot.hasSafeHouse) return true;
  }
  return false;
}

export function getBlockedIndices(state) {
  return Object.keys(state.blockedSpaces)
    .map(Number)
    .filter((idx) => Boolean(state.blockedSpaces[idx]));
}

export function isBlocked(state, spaceIndex) {
  return Boolean(state.blockedSpaces[spaceIndex]);
}

export function canBlockSpace(state, spaceIndex) {
  if (isBlocked(state, spaceIndex)) return false;
  if (!RULES_CONFIG.allowBlockOnCorners && isCorner(spaceIndex)) return false;
  return true;
}

export function pushBanner(state, banner) {
  const rec = {
    id: ++state.nextBannerId,
    turn: state.turnNumber,
    kind: banner.kind || 'event',
    title: banner.title,
    body: banner.body,
    footnote: banner.footnote || '',
    terms: banner.terms || [],
    actorId: banner.actorId ?? null,
    spaceIndex: banner.spaceIndex ?? null,
  };
  state.banners.push(rec);
  state.log.push({
    turn: state.turnNumber,
    id: rec.id,
    kind: rec.kind,
    actorId: rec.actorId,
    text: `${rec.title}: ${rec.body}`,
  });
  if (state.banners.length > 250) state.banners.shift();
  if (state.log.length > 600) state.log.shift();
  return rec;
}

export function drawFromDeck(state, deckKey) {
  const pile = state.decks[deckKey];
  const discard = state.discards[deckKey];
  if (!pile.length) {
    if (!discard.length) return null;
    state.decks[deckKey] = state.rng.shuffle(discard);
    state.discards[deckKey] = [];
  }
  return state.decks[deckKey].pop() || null;
}

function discardCardId(state, cardId) {
  const def = CARD_BY_ID[cardId];
  if (!def) return;
  if (state.discards[def.deck]) {
    state.discards[def.deck].push(cardId);
  }
}

function syncBills(player) {
  player.bills = makeBillBreakdown(player.cash);
}

export function adjustCash(state, player, delta, reason = '', sourcePlayer = null) {
  if (!player || delta === 0) return;
  player.cash += delta;
  if (delta > 0) {
    player.stats.cashEarned += delta;
  } else {
    player.stats.cashSpent += Math.abs(delta);
  }
  if (player.cash < 0) {
    // Bankruptcy rule: return to Go, reset cash to $200, keep traversal alive.
    player.stats.bankruptcies += 1;
    state.metrics.bankruptcies += 1;
    player.position = 0;
    player.cash = RULES_CONFIG.bankruptcyResetCash;
    syncBills(player);
    pushBanner(state, {
      kind: 'bankruptcy',
      title: 'Bankruptcy',
      body: `${player.name} went broke (${reason || 'charge'}), returned to Go, and gained $${RULES_CONFIG.bankruptcyResetCash}.`,
      actorId: player.id,
      spaceIndex: 0,
    });
    if (sourcePlayer) {
      sourcePlayer.cash += 0;
    }
    return;
  }
  syncBills(player);
}

export function transferCash(state, fromPlayer, toPlayer, amount, reason = '') {
  if (amount <= 0) return 0;
  const actualPaid = Math.min(Math.max(0, fromPlayer.cash), amount);
  if (toPlayer) {
    toPlayer.cash += actualPaid;
    toPlayer.stats.cashEarned += actualPaid;
    syncBills(toPlayer);
  }
  adjustCash(state, fromPlayer, -amount, reason, toPlayer);
  return actualPaid;
}

export function createGame(options = {}) {
  const seed = options.seed ?? 'GO-PAST-1';
  const rng = createRng(seed);
  const rawPlayers = options.players && options.players.length
    ? options.players.slice(0, RULES_CONFIG.maxPlayers)
    : [
        { name: 'Player 1', aiTier: 'dumb', boonId: 'shop_owner' },
        { name: 'Player 2', aiTier: 'smart', boonId: 'moneybags' },
        { name: 'Player 3', aiTier: 'aggressive', boonId: 'construction_worker' },
        { name: 'Player 4', aiTier: 'smart', boonId: 'the_homie' },
      ];

  const state = {
    seed: String(seed),
    rng,
    turnNumber: 0,
    activeIndex: 0,
    phase: 'READY',
    winnerId: null,
    capped: false,
    nextBannerId: 0,
    players: rawPlayers.map((p, idx) => {
      const boon = BOONS.find((b) => b.id === p.boonId) || BOONS[idx % 6];
      const token = SILVER_TOKENS[idx % SILVER_TOKENS.length];
      const startingCash = boon.id === 'moneybags' ? RULES_CONFIG.moneybagsCash : RULES_CONFIG.startingCash;
      return {
        id: p.id || `p${idx}`,
        name: p.name || `Seat ${idx + 1}`,
        aiTier: p.aiTier || 'smart',
        boonId: boon.id,
        tokenId: p.tokenId || token.id,
        position: 0,
        laps: 0,
        cash: startingCash,
        bills: makeBillBreakdown(startingCash),
        inJail: false,
        jailTurns: 0,
        skipNextTurn: false,
        extraTurnQueued: false,
        safeHouseTokens: 0,
        hand: [],
        moveHand: [],
        bodegaPrices: {},
        stats: createPlayerStats(),
      };
    }),
    ownership: {},
    blockedSpaces: {},
    decks: {
      chance: rng.shuffle(expandDeck(CHANCE_CARDS)),
      chest: rng.shuffle(expandDeck(COMMUNITY_CHEST_CARDS)),
      main: rng.shuffle(expandDeck(MAIN_POOL_CARDS)),
      movement: rng.shuffle(expandDeck(MOVEMENT_CARDS)),
    },
    discards: {
      chance: [],
      chest: [],
      main: [],
      movement: [],
    },
    pendingReactions: [],
    lastCardPlayed: null,
    banners: [],
    log: [],
    metrics: {
      totalBuyouts: 0,
      propertyBuyouts: 0,
      assetBuyouts: 0,
      bankruptcies: 0,
      blocksPlaced: 0,
      blocksRemoved: 0,
      trades: 0,
      auctions: 0,
      catchupPurchases: 0,
      chanceDrawn: 0,
    },
  };

  // Apply starting boons that modify initial ownership.
  for (const player of state.players) {
    if (player.boonId === 'cop') {
      state.ownership[39] = { ownerId: player.id, houses: 0, hasSafeHouse: true };
      pushBanner(state, {
        kind: 'boon',
        title: 'Cop Boon',
        body: `${player.name} starts owning Mayfair (Safe House).`,
        terms: ['Safe House'],
        actorId: player.id,
        spaceIndex: 39,
      });
    }
  }

  return state;
}

export function getMaskedView(state, viewerId) {
  // Mirrors The Wilderness NET_HIDDEN contract for Phase 4 online play.
  return {
    seed: state.seed,
    turnNumber: state.turnNumber,
    activeIndex: state.activeIndex,
    winnerId: state.winnerId,
    ownership: structuredClone(state.ownership),
    blockedSpaces: structuredClone(state.blockedSpaces),
    deckCounts: {
      chance: state.decks.chance.length,
      chest: state.decks.chest.length,
      main: state.decks.main.length,
      movement: state.decks.movement.length,
    },
    players: state.players.map((p) => {
      const isSelf = p.id === viewerId;
      return {
        id: p.id,
        name: p.name,
        boonId: p.boonId,
        tokenId: p.tokenId,
        position: p.position,
        laps: p.laps,
        cash: p.cash,
        inJail: p.inJail,
        hand: isSelf ? p.hand.slice() : p.hand.map(() => NET_HIDDEN_CARD),
        moveHand: isSelf ? p.moveHand.slice() : p.moveHand.map(() => NET_HIDDEN_CARD),
        bodegaPrices: structuredClone(p.bodegaPrices),
      };
    }),
  };
}

export function getBodegaPrice(owner, cardId) {
  if (!owner) return RULES_CONFIG.defaultBodegaPrice;
  const custom = owner.bodegaPrices[cardId];
  return typeof custom === 'number' && custom > 0 ? custom : RULES_CONFIG.defaultBodegaPrice;
}

export function setBodegaPrice(state, ownerId, cardId, price) {
  const owner = getPlayer(state, ownerId);
  if (!owner || !CARD_BY_ID[cardId]) return false;
  const cleanPrice = Math.max(25, Math.min(1000, Math.round(price / 25) * 25));
  owner.bodegaPrices[cardId] = cleanPrice;
  return true;
}

export function buyAsset(state, playerId, spaceIndex, priceMultiplier = 1) {
  const player = getPlayer(state, playerId);
  const sp = getSpace(spaceIndex);
  if (!player || !sp || sp.price <= 0 || state.ownership[spaceIndex]) return false;
  const cost = sp.price * priceMultiplier;
  if (player.cash < cost) return false;

  adjustCash(state, player, -cost, `Bought ${sp.name}`);
  state.ownership[spaceIndex] = { ownerId: player.id, houses: 0, hasSafeHouse: false };

  // Safe House special purchase trigger: grant a free Safe House token to place anywhere.
  if (sp.kind === 'property' && sp.district === 'darkblue') {
    player.safeHouseTokens += 1;
    pushBanner(state, {
      kind: 'property',
      title: 'Safe House Claimed',
      body: `${player.name} bought ${sp.name} and searched the deck for a Safe House (free house anywhere).`,
      terms: ['Safe House'],
      actorId: player.id,
      spaceIndex,
    });
  } else {
    pushBanner(state, {
      kind: 'buy',
      title: 'Asset Purchased',
      body: `${player.name} bought ${sp.name} for $${cost}.`,
      actorId: player.id,
      spaceIndex,
    });
  }
  return true;
}

export function forceBuyout(state, buyerId, spaceIndex, multiplierOverride = null) {
  const buyer = getPlayer(state, buyerId);
  const slot = state.ownership[spaceIndex];
  const sp = getSpace(spaceIndex);
  if (!buyer || !slot || slot.ownerId === buyerId || sp.price <= 0) return false;
  const seller = getPlayer(state, slot.ownerId);
  const cost = getBuyoutCost(state, spaceIndex, multiplierOverride);
  if (buyer.cash < cost) return false;

  const destroyedHouses = slot.houses;
  transferCash(state, buyer, seller, cost, `Forced buyout of ${sp.name}`);
  state.ownership[spaceIndex] = { ownerId: buyer.id, houses: 0, hasSafeHouse: false };

  buyer.stats.buyoutsMade += 1;
  if (seller) seller.stats.buyoutsSuffered += 1;
  state.metrics.totalBuyouts += 1;
  if (sp.kind === 'property') {
    buyer.stats.propertyBuyouts += 1;
    state.metrics.propertyBuyouts += 1;
  } else {
    buyer.stats.assetBuyouts += 1;
    state.metrics.assetBuyouts += 1;
  }

  const multLabel = sp.kind === 'property'
    ? `${multiplierOverride ?? RULES_CONFIG.propertyBuyoutMultiplier}x`
    : `${multiplierOverride ?? RULES_CONFIG.assetBuyoutMultiplier}x`;

  pushBanner(state, {
    kind: 'buyout',
    title: `Forced Buyout (${multLabel})`,
    body: `${buyer.name} bought out ${sp.name} from ${seller?.name || 'opponent'} for $${cost}${destroyedHouses > 0 ? ` (${destroyedHouses} house(s) destroyed)` : ''}.`,
    terms: ['Buyout'],
    actorId: buyer.id,
    spaceIndex,
  });
  return true;
}

export function buildHouse(state, playerId, spaceIndex, cost = RULES_CONFIG.luxuryBuildCost, useSafeHouseIfNeeded = true) {
  const player = getPlayer(state, playerId);
  const slot = state.ownership[spaceIndex];
  const sp = getSpace(spaceIndex);
  const dist = getDistrict(spaceIndex);
  if (!player || !slot || slot.ownerId !== playerId || !dist || !dist.allowHouses) return false;
  if (slot.houses >= sp.maxHouses) return false;

  const hasMonopoly = ownsFullDistrict(state, playerId, sp.district);
  if (!hasMonopoly) {
    if (useSafeHouseIfNeeded && player.safeHouseTokens > 0 && !slot.hasSafeHouse) {
      player.safeHouseTokens -= 1;
      slot.hasSafeHouse = true;
      player.stats.housesBuilt += 1;
      pushBanner(state, {
        kind: 'build',
        title: 'Safe House Placed',
        body: `${player.name} placed a free Safe House on ${sp.name}, bypassing district monopoly.`,
        terms: ['Safe House'],
        actorId: player.id,
        spaceIndex,
      });
      return true;
    }
    return false;
  }

  if (player.cash < cost) return false;
  adjustCash(state, player, -cost, `Built house on ${sp.name}`);
  slot.houses += 1;
  player.stats.housesBuilt += 1;
  const stageLabel = slot.houses >= sp.maxHouses ? 'Hotel' : `House ${slot.houses}`;
  pushBanner(state, {
    kind: 'build',
    title: 'Built Upgrade',
    body: `${player.name} built ${stageLabel} on ${sp.name} for $${cost} (now X=${getStageX(state, spaceIndex)}).`,
    actorId: player.id,
    spaceIndex,
  });
  return true;
}

export function applyBlock(state, actorId, spaceIndex, fee = 0) {
  const actor = getPlayer(state, actorId);
  if (!actor || !canBlockSpace(state, spaceIndex) || actor.cash < fee) return false;
  if (fee > 0) adjustCash(state, actor, -fee, 'Placed block');
  state.blockedSpaces[spaceIndex] = { ownerId: actorId, turnPlaced: state.turnNumber };
  actor.stats.blocksPlaced += 1;
  state.metrics.blocksPlaced += 1;
  pushBanner(state, {
    kind: 'block',
    title: 'Space Blocked',
    body: `${actor.name} blocked ${getSpace(spaceIndex).name}${fee > 0 ? ` for $${fee}` : ''}.`,
    terms: ['Block'],
    actorId,
    spaceIndex,
  });
  return true;
}

export function removeBlock(state, actorId, spaceIndex, fee = 0) {
  const actor = getPlayer(state, actorId);
  if (!actor || !isBlocked(state, spaceIndex) || actor.cash < fee) return false;
  if (fee > 0) adjustCash(state, actor, -fee, 'Removed block');
  delete state.blockedSpaces[spaceIndex];
  actor.stats.blocksRemoved += 1;
  state.metrics.blocksRemoved += 1;
  pushBanner(state, {
    kind: 'block',
    title: 'Block Removed',
    body: `${actor.name} removed the block on ${getSpace(spaceIndex).name}${fee > 0 ? ` for $${fee}` : ''}.`,
    terms: ['Block'],
    actorId,
    spaceIndex,
  });
  return true;
}

export function nearestOwnedSpaces(state, playerId, fromIndex, direction, maxCount) {
  const n = RULES_CONFIG.boardSize;
  const owned = new Set(getOwnedSpaces(state, playerId));
  if (!owned.size) return [];
  const results = [];
  const step = direction < 0 ? -1 : 1;
  for (let d = 1; d < n && results.length < maxCount; d++) {
    const idx = ((fromIndex + step * d) % n + n) % n;
    if (owned.has(idx) && !isBlocked(state, idx)) {
      results.push({ index: idx, distance: d, rank: results.length + 1 });
    }
  }
  return results;
}

function triggerPassGo(state, player, agentCallback) {
  player.laps += 1;
  pushBanner(state, {
    kind: 'lap',
    title: `Lap ${player.laps} Complete`,
    body: `${player.name} passed Go (${player.laps}/${RULES_CONFIG.lapTarget}).`,
    actorId: player.id,
    spaceIndex: 0,
  });

  if (player.laps >= RULES_CONFIG.lapTarget) {
    state.winnerId = player.id;
    state.phase = 'GAME_OVER';
    pushBanner(state, {
      kind: 'victory',
      title: 'Victory',
      body: `${player.name} passed Go ${RULES_CONFIG.lapTarget} times and won the game!`,
      actorId: player.id,
      spaceIndex: 0,
    });
    return true;
  }

  // Pass Go catch-up rule: player with fewest properties may buy 1 unowned asset for 2x price.
  const unowned = BOARD_SPACES.filter((s) => s.price > 0 && !state.ownership[s.index]);
  if (unowned.length && state.players.length > 1) {
    const ranked = state.players.slice().sort((a, b) => {
      const diff = getOwnedSpaces(state, a.id).length - getOwnedSpaces(state, b.id).length;
      if (diff !== 0) return diff;
      if (a.laps !== b.laps) return a.laps - b.laps;
      return a.cash - b.cash;
    });
    const catcher = ranked[0];
    const affordable = unowned.filter((s) => catcher.cash >= s.price * RULES_CONFIG.passGoCatchupMultiplier);
    if (affordable.length) {
      const pickIdx = agentCallback?.chooseCatchupBuy?.(state, catcher, affordable) ?? null;
      if (pickIdx !== null && affordable.some((s) => s.index === pickIdx)) {
        if (buyAsset(state, catcher.id, pickIdx, RULES_CONFIG.passGoCatchupMultiplier)) {
          catcher.stats.catchupBuys += 1;
          state.metrics.catchupPurchases += 1;
        }
      }
    }
  }
  return false;
}

export function movePlayerBy(state, player, steps, options = {}) {
  const n = RULES_CONFIG.boardSize;
  const start = player.position;
  let passedGoCount = 0;

  if (steps >= 0) {
    let dest = start;
    for (let i = 0; i < steps; i++) {
      dest = (dest + 1) % n;
      if (dest === 0) passedGoCount += 1;
    }
    player.position = dest;
  } else {
    player.position = ((start + steps) % n + n) % n;
  }

  if (passedGoCount > 0 && !options.ignorePassGo) {
    for (let k = 0; k < passedGoCount; k++) {
      if (triggerPassGo(state, player, options.agentCallback)) return true;
    }
  }
  return false;
}

function sendToJail(state, player, reason = 'Landed on Go to Jail') {
  player.position = 10;
  player.inJail = true;
  player.jailTurns = 0;
  pushBanner(state, {
    kind: 'jail',
    title: 'Sent to Jail',
    body: `${player.name} was sent to Jail (${reason}).`,
    terms: ['Jail'],
    actorId: player.id,
    spaceIndex: 10,
  });
}

function drawMainCardToHand(state, player) {
  const id = drawFromDeck(state, 'main');
  if (!id) return null;
  player.hand.push(id);
  return id;
}

function drawChestCardToHand(state, player) {
  const id = drawFromDeck(state, 'chest');
  if (!id) return null;
  player.hand.push(id);
  return id;
}

function drawMovementCardToHand(state, player) {
  const id = drawFromDeck(state, 'movement');
  if (!id) return null;
  player.moveHand.push(id);
  return id;
}

function resolveChanceCard(state, player, cardId) {
  const def = CARD_BY_ID[cardId];
  if (!def) return;
  state.metrics.chanceDrawn += 1;
  pushBanner(state, {
    kind: 'chance',
    title: `Chance: ${def.name}`,
    body: def.text,
    footnote: def.footnote,
    terms: def.terms,
    actorId: player.id,
    spaceIndex: player.position,
  });

  if (def.effect === 'all_pass_go') {
    for (const p of state.players) {
      if (p.laps < RULES_CONFIG.lapTarget - 1) {
        p.laps += 1;
      }
    }
  } else if (def.effect === 'all_gain_500') {
    for (const p of state.players) {
      adjustCash(state, p, RULES_CONFIG.chanceAllGain, 'Chance: Stimulus Drop');
    }
  } else if (def.effect === 'pay_each_100') {
    for (const other of state.players) {
      if (other.id !== player.id) {
        transferCash(state, player, other, RULES_CONFIG.chancePayEach, 'Chance: Split the Tab');
      }
    }
  }
  discardCardId(state, cardId);
}

function triggerOwnedPropertyBase(state, player, spaceIndex, agentCallback, isOwner = true) {
  const sp = getSpace(spaceIndex);
  const slot = state.ownership[spaceIndex];
  const X = getStageX(state, spaceIndex);
  const owner = slot ? getPlayer(state, slot.ownerId) : null;
  if (!sp || sp.kind !== 'property') return;

  switch (sp.district) {
    case 'brown':
      if (isOwner) {
        drawMainCardToHand(state, player);
        pushBanner(state, {
          kind: 'property',
          title: 'Your Hood',
          body: `${player.name} drew 1 card from ${sp.name}.`,
          terms: ['Your Hood'],
          actorId: player.id,
          spaceIndex,
        });
      }
      break;
    case 'lightblue': {
      // Bodega
      const offers = [];
      for (let i = 0; i < Math.max(1, X); i++) {
        const cid = drawFromDeck(state, 'main');
        if (cid) offers.push(cid);
      }
      if (!offers.length) break;
      const chosenId = isOwner ? offers[0] : offers[0];
      const price = isOwner ? RULES_CONFIG.defaultBodegaPrice : getBodegaPrice(owner, chosenId);
      const wantsBuy = agentCallback?.shouldBuyBodega?.(state, player, owner, chosenId, price, isOwner) ?? isOwner;
      if (wantsBuy && player.cash >= price) {
        if (isOwner) {
          adjustCash(state, player, -price, `Bodega purchase (${CARD_BY_ID[chosenId].name})`);
        } else {
          transferCash(state, player, owner, price, `Bodega fee (${CARD_BY_ID[chosenId].name})`);
          if (owner) owner.stats.bodegaRevenue += price;
        }
        player.hand.push(chosenId);
        for (const rest of offers) {
          if (rest !== chosenId) discardCardId(state, rest);
        }
        pushBanner(state, {
          kind: 'property',
          title: 'Bodega',
          body: `${player.name} bought ${CARD_BY_ID[chosenId].name} for $${price}${isOwner ? '' : ` from ${owner?.name}`}.`,
          terms: ['Bodega'],
          actorId: player.id,
          spaceIndex,
        });
      } else {
        offers.forEach((cid) => discardCardId(state, cid));
      }
      break;
    }
    case 'pink': {
      const amt = X * RULES_CONFIG.paidParkingPerStage;
      if (isOwner) {
        adjustCash(state, player, amt, `Appreciated ${sp.name}`);
        pushBanner(state, {
          kind: 'property',
          title: 'Empty Lot Paid Parking',
          body: `${player.name} gained $${amt} (X=${X}) at ${sp.name}.`,
          terms: ['Empty Lot Paid Parking'],
          actorId: player.id,
          spaceIndex,
        });
      } else {
        transferCash(state, player, owner, amt, `Paid Parking at ${sp.name}`);
        pushBanner(state, {
          kind: 'property',
          title: 'Empty Lot Paid Parking',
          body: `${player.name} paid $${amt} (X=${X}) to ${owner?.name}.`,
          terms: ['Empty Lot Paid Parking'],
          actorId: player.id,
          spaceIndex,
        });
      }
      break;
    }
    case 'orange': {
      if (isOwner) {
        for (let i = 0; i < X; i++) drawMovementCardToHand(state, player);
        pushBanner(state, {
          kind: 'property',
          title: 'Construction',
          body: `${player.name} drew ${X} movement card(s) at ${sp.name}.`,
          terms: ['Construction'],
          actorId: player.id,
          spaceIndex,
        });
      } else {
        let totalBack = 0;
        for (let i = 0; i < X; i++) {
          const mvId = drawFromDeck(state, 'movement');
          if (!mvId) break;
          const mvDef = CARD_BY_ID[mvId];
          totalBack += mvDef?.value || 2;
          discardCardId(state, mvId);
        }
        if (totalBack > 0) {
          movePlayerBy(state, player, -totalBack, { ignorePassGo: true });
        }
        pushBanner(state, {
          kind: 'property',
          title: 'Construction Penalty',
          body: `${player.name} revealed ${X} movement card(s) and moved back ${totalBack} space(s).`,
          terms: ['Construction'],
          actorId: player.id,
          spaceIndex,
        });
      }
      break;
    }
    case 'red': {
      if (isOwner) {
        const fwd = nearestOwnedSpaces(state, player.id, spaceIndex, 1, X);
        const back = nearestOwnedSpaces(state, player.id, spaceIndex, -1, X);
        const candidates = [...fwd, ...back];
        if (candidates.length) {
          const chosen = agentCallback?.chooseCouchsurf?.(state, player, candidates, true) ?? candidates[0].index;
          if (chosen !== null) {
            const target = candidates.find((c) => c.index === chosen) || candidates[0];
            player.position = target.index;
            pushBanner(state, {
              kind: 'property',
              title: "Your Homie's House",
              body: `${player.name} couchsurfed to their ${ordinalWord(target.rank)} property (${getSpace(target.index).name}).`,
              terms: ["Your Homie's House"],
              actorId: player.id,
              spaceIndex: target.index,
            });
          }
        }
      } else {
        const back = nearestOwnedSpaces(state, player.id, spaceIndex, -1, X);
        if (back.length) {
          const chosenRank = back[back.length - 1];
          player.position = chosenRank.index;
          pushBanner(state, {
            kind: 'property',
            title: "Your Homie's House",
            body: `${player.name} must travel backwards to their ${ordinalWord(chosenRank.rank)} owned property (${getSpace(chosenRank.index).name}).`,
            terms: ["Your Homie's House"],
            actorId: player.id,
            spaceIndex: chosenRank.index,
          });
        }
      }
      break;
    }
    case 'yellow': {
      if (isOwner) {
        for (let i = 0; i < X; i++) drawMainCardToHand(state, player);
        pushBanner(state, {
          kind: 'property',
          title: 'Comic Book Store',
          body: `${player.name} drew ${X} card(s) from the main pool.`,
          terms: ['Comic Book Store'],
          actorId: player.id,
          spaceIndex,
        });
      } else {
        const toDrop = Math.min(X, player.hand.length);
        for (let i = 0; i < toDrop; i++) {
          const dropped = player.hand.pop();
          discardCardId(state, dropped);
        }
        pushBanner(state, {
          kind: 'property',
          title: 'Comic Book Store',
          body: `${player.name} discarded ${toDrop} card(s).`,
          terms: ['Comic Book Store'],
          actorId: player.id,
          spaceIndex,
        });
      }
      break;
    }
    case 'green': {
      if (!isOwner && hasHotel(state, spaceIndex)) {
        pushBanner(state, {
          kind: 'property',
          title: 'Luxury Development Locked',
          body: `${sp.name} has a Hotel — opponents cannot use its build effect.`,
          terms: ['Luxury Development'],
          actorId: player.id,
          spaceIndex,
        });
        break;
      }
      const buildTarget = agentCallback?.chooseBuildTarget?.(state, player, RULES_CONFIG.luxuryBuildCost) ?? null;
      if (buildTarget !== null) {
        buildHouse(state, player.id, buildTarget, RULES_CONFIG.luxuryBuildCost, true);
      }
      break;
    }
    case 'darkblue':
      // Safe House visitor effect: nothing happens; owner perk triggers on purchase.
      break;
  }
}

export function resolveSpaceLanding(state, player, agentCallback) {
  const idx = player.position;
  const sp = getSpace(idx);

  // Blocked spaces do not trigger their effect when landed on.
  if (isBlocked(state, idx)) {
    pushBanner(state, {
      kind: 'block',
      title: 'Blocked Space',
      body: `${player.name} stopped on blocked ${sp.name}; effect skipped.`,
      terms: ['Block'],
      actorId: player.id,
      spaceIndex: idx,
    });
    return;
  }

  if (sp.kind === 'go' || sp.kind === 'jail') return;

  if (sp.kind === 'gotojail') {
    sendToJail(state, player, 'Go to Jail space');
    return;
  }

  if (sp.kind === 'chance') {
    const cid = drawFromDeck(state, 'chance');
    if (cid) resolveChanceCard(state, player, cid);
    return;
  }

  if (sp.kind === 'chest') {
    const cid = drawChestCardToHand(state, player);
    if (cid) {
      pushBanner(state, {
        kind: 'chest',
        title: 'Community Chest',
        body: `${player.name} drew ${CARD_BY_ID[cid].name} into hand.`,
        actorId: player.id,
        spaceIndex: idx,
      });
    }
    return;
  }

  if (sp.kind === 'tax') {
    const action = agentCallback?.chooseTaxBlockAction?.(state, player) ?? null;
    if (action?.type === 'remove') removeBlock(state, player.id, action.spaceIndex, 0);
    else if (action?.type === 'add') applyBlock(state, player.id, action.spaceIndex, 0);
    return;
  }

  if (sp.kind === 'cardshop') {
    const sellIdx = agentCallback?.chooseCardShopSell?.(state, player) ?? -1;
    if (sellIdx >= 0 && sellIdx < player.hand.length) {
      cardShopSell(state, player.id, sellIdx, RULES_CONFIG.cardShopSellPrice);
    }
    if (agentCallback?.shouldBuyCardShop?.(state, player) && player.cash >= RULES_CONFIG.cardShopBuyPrice) {
      cardShopBuy(state, player.id);
    }
    return;
  }

  // Ownable assets: properties, trains, utilities
  const slot = state.ownership[idx];
  if (!slot) {
    if (agentCallback?.shouldBuyAsset?.(state, player, sp) && player.cash >= sp.price) {
      buyAsset(state, player.id, idx, 1);
    }
    return;
  }

  const isOwner = slot.ownerId === player.id;
  if (!isOwner && sp.kind !== 'property' && agentCallback?.shouldForceBuyout?.(state, player, idx)) {
    if (forceBuyout(state, player.id, idx)) return;
  }
  if (!isOwner && sp.kind === 'property' && agentCallback?.shouldForceBuyout?.(state, player, idx)) {
    if (forceBuyout(state, player.id, idx)) return;
  }

  // Negotiate card nullifies negative visitor actions on spaces.
  if (!isOwner) {
    const negIdx = player.hand.findIndex((id) => CARD_BY_ID[id]?.effect === 'negotiate');
    if (negIdx >= 0 && agentCallback?.shouldNegotiate?.(state, player, sp)) {
      const [used] = player.hand.splice(negIdx, 1);
      discardCardId(state, used);
      player.stats.cardsPlayed += 1;
      pushBanner(state, {
        kind: 'card',
        title: 'Negotiate',
        body: `${player.name} nullified the negative effect of ${sp.name}.`,
        actorId: player.id,
        spaceIndex: idx,
      });
      return;
    }
  }

  if (sp.kind === 'utility') {
    if (sp.utilityType === 'electric') {
      if (isOwner) {
        player.extraTurnQueued = true;
        pushBanner(state, {
          kind: 'utility',
          title: 'Electric Company',
          body: `${player.name} earned an additional turn.`,
          terms: ['Utility'],
          actorId: player.id,
          spaceIndex: idx,
        });
      } else {
        player.skipNextTurn = true;
        pushBanner(state, {
          kind: 'utility',
          title: 'Electric Company',
          body: `${player.name} will skip their next turn.`,
          terms: ['Utility'],
          actorId: player.id,
          spaceIndex: idx,
        });
      }
    } else if (sp.utilityType === 'water') {
      if (isOwner) {
        drawMainCardToHand(state, player);
        pushBanner(state, {
          kind: 'utility',
          title: 'Water Works',
          body: `${player.name} drew 1 card.`,
          terms: ['Utility'],
          actorId: player.id,
          spaceIndex: idx,
        });
      } else if (player.hand.length) {
        const dropped = player.hand.pop();
        discardCardId(state, dropped);
        pushBanner(state, {
          kind: 'utility',
          title: 'Water Works',
          body: `${player.name} discarded 1 card.`,
          terms: ['Utility'],
          actorId: player.id,
          spaceIndex: idx,
        });
      }
    }
    return;
  }

  if (sp.kind === 'train') {
    const trains = [5, 15, 25, 35].filter((t) => !isBlocked(state, t));
    if (isOwner) {
      const target = trains.find((t) => t !== idx);
      if (target !== undefined) {
        const diff = ((target - idx) + 40) % 40;
        movePlayerBy(state, player, diff, { agentCallback });
        pushBanner(state, {
          kind: 'train',
          title: 'Train Travel',
          body: `${player.name} rode to ${getSpace(target).name}.`,
          terms: ['Train'],
          actorId: player.id,
          spaceIndex: target,
        });
      }
    } else {
      const owner = getPlayer(state, slot.ownerId);
      transferCash(state, player, owner, RULES_CONFIG.trainFare, `Train fare at ${sp.name}`);
      const nextTrain = trains.find((t) => t > idx) ?? trains[0];
      if (nextTrain !== undefined && nextTrain !== idx) {
        const diff = ((nextTrain - idx) + 40) % 40;
        movePlayerBy(state, player, diff, { agentCallback });
      }
      pushBanner(state, {
        kind: 'train',
        title: 'Train Fare',
        body: `${player.name} paid $${RULES_CONFIG.trainFare} to ${owner?.name} and moved forward 1 stop.`,
        terms: ['Train'],
        actorId: player.id,
        spaceIndex: player.position,
      });
    }
    return;
  }

  triggerOwnedPropertyBase(state, player, idx, agentCallback, isOwner);
}

export function cardShopBuy(state, playerId) {
  const player = getPlayer(state, playerId);
  if (!player || player.cash < RULES_CONFIG.cardShopBuyPrice) return null;
  const cid = drawFromDeck(state, 'main');
  if (!cid) return null;
  adjustCash(state, player, -RULES_CONFIG.cardShopBuyPrice, 'Card Shop purchase');
  player.hand.push(cid);
  pushBanner(state, {
    kind: 'shop',
    title: 'Card Shop',
    body: `${player.name} bought ${CARD_BY_ID[cid].name} for $${RULES_CONFIG.cardShopBuyPrice}.`,
    actorId: player.id,
    spaceIndex: 20,
  });
  return cid;
}

export function cardShopSell(state, playerId, handIndex, price = RULES_CONFIG.cardShopSellPrice) {
  const player = getPlayer(state, playerId);
  if (!player || handIndex < 0 || handIndex >= player.hand.length) return false;
  const [cid] = player.hand.splice(handIndex, 1);
  discardCardId(state, cid);
  adjustCash(state, player, price, `Sold ${CARD_BY_ID[cid]?.name || 'card'}`);
  pushBanner(state, {
    kind: 'shop',
    title: 'Card Sold',
    body: `${player.name} sold ${CARD_BY_ID[cid]?.name || 'card'} for $${price}.`,
    actorId: player.id,
  });
  return true;
}

// Rento-style trade contract (cash, properties, face-up offered cards, face-down random requested cards).
export function executeTrade(state, offer) {
  const from = getPlayer(state, offer.fromId);
  const to = getPlayer(state, offer.toId);
  if (!from || !to || from.id === to.id) return false;
  if (offer.cashFrom > from.cash || offer.cashTo > to.cash) return false;

  const giveProps = offer.propsFrom || [];
  const takeProps = offer.propsTo || [];
  if (giveProps.some((idx) => state.ownership[idx]?.ownerId !== from.id)) return false;
  if (takeProps.some((idx) => state.ownership[idx]?.ownerId !== to.id)) return false;

  const giveCards = offer.faceUpCardsFrom || [];
  const wantRandomCount = Math.max(0, offer.faceDownCardCountTo || 0);
  if (wantRandomCount > to.hand.length) return false;

  if (offer.cashFrom > 0) transferCash(state, from, to, offer.cashFrom, 'Trade cash');
  if (offer.cashTo > 0) transferCash(state, to, from, offer.cashTo, 'Trade cash');

  for (const idx of giveProps) state.ownership[idx].ownerId = to.id;
  for (const idx of takeProps) state.ownership[idx].ownerId = from.id;

  for (const cid of giveCards) {
    const pos = from.hand.indexOf(cid);
    if (pos >= 0) {
      from.hand.splice(pos, 1);
      to.hand.push(cid);
    }
  }
  for (let i = 0; i < wantRandomCount && to.hand.length; i++) {
    const rIdx = state.rng.int(0, to.hand.length - 1);
    const [stolen] = to.hand.splice(rIdx, 1);
    from.hand.push(stolen);
  }

  from.stats.tradesCompleted += 1;
  to.stats.tradesCompleted += 1;
  state.metrics.trades += 1;
  pushBanner(state, {
    kind: 'trade',
    title: 'Trade Completed',
    body: `${from.name} traded with ${to.name} (${giveProps.length} prop / ${giveCards.length} cards for ${takeProps.length} prop / ${wantRandomCount} random cards).`,
    actorId: from.id,
  });
  return true;
}

export function runAuction(state, spaceIndex, bids) {
  const sp = getSpace(spaceIndex);
  if (!sp || sp.price <= 0 || state.ownership[spaceIndex]) return false;
  const valid = bids
    .map((b) => ({ player: getPlayer(state, b.playerId), amount: Math.max(0, Math.round(b.amount)) }))
    .filter((b) => b.player && b.amount > 0 && b.player.cash >= b.amount)
    .sort((a, b) => b.amount - a.amount);
  if (!valid.length) return false;
  const winner = valid[0];
  adjustCash(state, winner.player, -winner.amount, `Won auction for ${sp.name}`);
  state.ownership[spaceIndex] = { ownerId: winner.player.id, houses: 0, hasSafeHouse: false };
  state.metrics.auctions += 1;
  pushBanner(state, {
    kind: 'auction',
    title: 'Auction Won',
    body: `${winner.player.name} won ${sp.name} for $${winner.amount}.`,
    actorId: winner.player.id,
    spaceIndex,
  });
  return true;
}

export function playUtilityCard(state, playerId, handIndex, opts = {}, agentCallback = null) {
  const player = getPlayer(state, playerId);
  if (!player || handIndex < 0 || handIndex >= player.hand.length) return false;
  const cardId = player.hand[handIndex];
  const def = CARD_BY_ID[cardId];
  if (!def) return false;

  // Check if an opponent has Objection (cancel_card) and chooses to counter.
  for (const opp of state.players) {
    if (opp.id === playerId) continue;
    const cancelIdx = opp.hand.findIndex((id) => CARD_BY_ID[id]?.effect === 'cancel_card');
    if (cancelIdx >= 0 && agentCallback?.shouldCancelCard?.(state, opp, player, def)) {
      const [used] = opp.hand.splice(cancelIdx, 1);
      discardCardId(state, used);
      player.hand.splice(handIndex, 1);
      discardCardId(state, cardId);
      opp.stats.cardsPlayed += 1;
      pushBanner(state, {
        kind: 'reaction',
        title: 'Card Canceled',
        body: `${opp.name} canceled ${player.name}'s ${def.name}.`,
        actorId: opp.id,
      });
      return true;
    }
  }

  player.hand.splice(handIndex, 1);
  discardCardId(state, cardId);
  player.stats.cardsPlayed += 1;
  state.lastCardPlayed = cardId;

  const repeat = opts.pumped ? 2 : 1;
  for (let r = 0; r < repeat; r++) {
    switch (def.effect) {
      case 'gain_100':
        adjustCash(state, player, RULES_CONFIG.winCardAmount, 'Win card');
        break;
      case 'draw_2':
        drawMainCardToHand(state, player);
        drawMainCardToHand(state, player);
        break;
      case 'draw_move':
        drawMovementCardToHand(state, player);
        break;
      case 'draw_chance': {
        const ch = drawFromDeck(state, 'chance');
        if (ch) resolveChanceCard(state, player, ch);
        break;
      }
      case 'build_house':
        if (opts.spaceIndex !== undefined) {
          buildHouse(state, player.id, opts.spaceIndex, RULES_CONFIG.buildCardCost, true);
        }
        break;
      case 'block_space':
        if (opts.spaceIndex !== undefined) {
          applyBlock(state, player.id, opts.spaceIndex, def.cost || RULES_CONFIG.blockCardFee);
        }
        break;
      case 'remove_block':
        if (opts.spaceIndex !== undefined) {
          removeBlock(state, player.id, opts.spaceIndex, def.cost || RULES_CONFIG.blockCardFee);
        }
        break;
      case 'tax_player':
      case 'rob': {
        const target = getPlayer(state, opts.targetId);
        if (target && target.id !== player.id) {
          const amt = def.effect === 'rob' ? RULES_CONFIG.robAmount : RULES_CONFIG.taxCardAmount;
          transferCash(state, target, def.effect === 'rob' ? player : null, amt, def.name);
        }
        break;
      }
      case 'arrest': {
        const target = getPlayer(state, opts.targetId);
        if (target && target.id !== player.id) sendToJail(state, target, `${player.name}'s Arrest`);
        break;
      }
      case 'get_out_of_jail':
        player.inJail = false;
        player.jailTurns = 0;
        break;
      case 'ride_next_train':
      case 'jetset': {
        const trains = [5, 15, 25, 35].filter((t) => !isBlocked(state, t));
        const dest = opts.spaceIndex && trains.includes(opts.spaceIndex)
          ? opts.spaceIndex
          : trains.find((t) => t > player.position) ?? trains[0];
        if (dest !== undefined) {
          const diff = ((dest - player.position) + 40) % 40;
          movePlayerBy(state, player, diff, { agentCallback });
        }
        break;
      }
      case 'couchsurf_silent': {
        const next = nearestOwnedSpaces(state, player.id, player.position, 1, 1);
        if (next.length) player.position = next[0].index;
        break;
      }
      case 'skip_to_owned': {
        const owned = getOwnedSpaces(state, player.id).filter((i) => !isBlocked(state, i));
        const dest = opts.spaceIndex !== undefined && owned.includes(opts.spaceIndex) ? opts.spaceIndex : owned[0];
        if (dest !== undefined) {
          const diff = ((dest - player.position) + 40) % 40;
          movePlayerBy(state, player, diff, { agentCallback });
        }
        break;
      }
      case 'scour':
        if (opts.spaceIndex !== undefined) {
          buyAsset(state, player.id, opts.spaceIndex, 2);
        }
        break;
      case 'card_buyout_4x':
        if (opts.spaceIndex !== undefined) {
          forceBuyout(state, player.id, opts.spaceIndex, 4);
        }
        break;
      case 'remote_buyout':
        if (opts.spaceIndex !== undefined) {
          forceBuyout(state, player.id, opts.spaceIndex, null);
        }
        break;
      case 'extra_turn':
        if (player.cash >= (def.cost || 100)) {
          adjustCash(state, player, -(def.cost || 100), 'Overtime extra turn');
          player.extraTurnQueued = true;
        }
        break;
      case 'trigger_owned_property':
      case 'trigger_owned_base': {
        const owned = getOwnedSpaces(state, player.id).filter((i) => {
          const s = getSpace(i);
          return s.kind === 'property' && s.district !== 'darkblue';
        });
        const targetIdx = opts.spaceIndex !== undefined && owned.includes(opts.spaceIndex) ? opts.spaceIndex : owned[0];
        if (targetIdx !== undefined) {
          triggerOwnedPropertyBase(state, player, targetIdx, agentCallback, true);
        }
        break;
      }
      case 'drop_sell': {
        const sellCount = Math.min(2, player.hand.length);
        for (let i = 0; i < sellCount; i++) cardShopSell(state, player.id, 0, RULES_CONFIG.cardShopSellPrice);
        break;
      }
      default:
        break;
    }
  }

  pushBanner(state, {
    kind: 'card',
    title: `Played ${def.name}`,
    body: `${player.name} played ${def.name}.`,
    footnote: def.footnote,
    terms: def.terms,
    actorId: player.id,
    spaceIndex: player.position,
  });
  return true;
}

export function playMovementCard(state, playerId, moveHandIndex, opts = {}, agentCallback = null) {
  const player = getPlayer(state, playerId);
  if (!player || moveHandIndex < 0 || moveHandIndex >= player.moveHand.length) return false;

  const limit = player.boonId === 'construction_worker' ? 99 : RULES_CONFIG.maxMovementCardsPerTurn;
  if ((opts.usedThisTurn || 0) >= limit) return false;

  const cardId = player.moveHand[moveHandIndex];
  const def = CARD_BY_ID[cardId];
  if (!def) return false;

  // Halt reaction check from opponents.
  for (const opp of state.players) {
    if (opp.id === playerId) continue;
    const haltIdx = opp.hand.findIndex((id) => CARD_BY_ID[id]?.effect === 'halt');
    if (haltIdx >= 0 && agentCallback?.shouldHalt?.(state, opp, player, def)) {
      const [used] = opp.hand.splice(haltIdx, 1);
      discardCardId(state, used);
      player.moveHand.splice(moveHandIndex, 1);
      discardCardId(state, cardId);
      opp.stats.cardsPlayed += 1;
      pushBanner(state, {
        kind: 'reaction',
        title: 'Halt!',
        body: `${opp.name} canceled ${player.name}'s ${def.name}.`,
        actorId: opp.id,
      });
      return true;
    }
  }

  player.moveHand.splice(moveHandIndex, 1);
  discardCardId(state, cardId);
  player.stats.moveCardsPlayed += 1;

  let value = def.value;
  if (def.isDouble) {
    const nextIdx = player.moveHand.findIndex((id) => !CARD_BY_ID[id]?.isDouble);
    if (nextIdx >= 0) {
      const [pairedId] = player.moveHand.splice(nextIdx, 1);
      discardCardId(state, pairedId);
      value = (CARD_BY_ID[pairedId]?.value || 3) * 2;
    } else {
      const drawn = drawFromDeck(state, 'movement');
      if (drawn) {
        discardCardId(state, drawn);
        value = (CARD_BY_ID[drawn]?.value || 3) * 2;
      }
    }
  }

  const direction = opts.reverse ? -1 : 1;
  const dist = direction * value;
  const destIdx = ((player.position + dist) % 40 + 40) % 40;
  if (isBlocked(state, destIdx)) {
    pushBanner(state, {
      kind: 'block',
      title: 'Movement Blocked',
      body: `${player.name} could not travel to blocked ${getSpace(destIdx).name}.`,
      terms: ['Block'],
      actorId: player.id,
      spaceIndex: destIdx,
    });
    return true;
  }

  const won = movePlayerBy(state, player, dist, { ignorePassGo: dist < 0, agentCallback });
  pushBanner(state, {
    kind: 'move',
    title: `Movement Card: ${def.name}`,
    body: `${player.name} moved ${dist >= 0 ? `forward ${dist}` : `backward ${Math.abs(dist)}`} to ${getSpace(player.position).name}.`,
    actorId: player.id,
    spaceIndex: player.position,
  });
  if (!won && !state.winnerId) {
    resolveSpaceLanding(state, player, agentCallback);
  }
  return true;
}

export function stepTurn(state, agentCallback) {
  if (state.winnerId || state.phase === 'GAME_OVER') return false;
  if (state.turnNumber >= RULES_CONFIG.safetyTurnCap) {
    state.capped = true;
    state.phase = 'GAME_OVER';
    pushBanner(state, {
      kind: 'warning',
      title: 'Safety Turn Cap Reached',
      body: `Match stopped at turn ${state.turnNumber} to prevent runaway loops.`,
    });
    return false;
  }

  const player = state.players[state.activeIndex];
  state.turnNumber += 1;
  player.stats.turns += 1;

  if (player.skipNextTurn) {
    player.skipNextTurn = false;
    pushBanner(state, {
      kind: 'turn',
      title: 'Turn Skipped',
      body: `${player.name} skipped their turn (Electric Company penalty).`,
      actorId: player.id,
    });
    advanceSeat(state, player);
    return true;
  }

  // Shop Owner boon: optional sell before turn.
  if (player.boonId === 'shop_owner' && agentCallback?.shouldShopOwnerSell?.(state, player)) {
    cardShopSell(state, player.id, 0, RULES_CONFIG.shopOwnerBoonSellPrice);
  }

  // Your Hood / The Homie boon: travel to owned Brown property (or any Brown with The Homie) & draw 1.
  if (agentCallback?.shouldReturnToHood?.(state, player)) {
    const brownTarget = player.boonId === 'the_homie'
      ? [1, 3].find((i) => !isBlocked(state, i))
      : [1, 3].find((i) => state.ownership[i]?.ownerId === player.id && !isBlocked(state, i));
    if (brownTarget !== undefined) {
      player.position = brownTarget;
      drawMainCardToHand(state, player);
      pushBanner(state, {
        kind: 'boon',
        title: player.boonId === 'the_homie' ? 'The Homie' : 'Your Hood',
        body: `${player.name} returned to ${getSpace(brownTarget).name} and drew 1 card.`,
        terms: ['Your Hood'],
        actorId: player.id,
        spaceIndex: brownTarget,
      });
    }
  }

  // Arrest check from opponents at start of turn.
  for (const opp of state.players) {
    if (opp.id === player.id || player.inJail) continue;
    const arrIdx = opp.hand.findIndex((id) => CARD_BY_ID[id]?.effect === 'arrest');
    if (arrIdx >= 0 && agentCallback?.shouldArrest?.(state, opp, player)) {
      playUtilityCard(state, opp.id, arrIdx, { targetId: player.id }, agentCallback);
    }
  }

  // Handle Jail (can move on the turn you pay bail!).
  if (player.inJail) {
    const goojIdx = player.hand.findIndex((id) => CARD_BY_ID[id]?.effect === 'get_out_of_jail');
    if (goojIdx >= 0) {
      playUtilityCard(state, player.id, goojIdx, {}, agentCallback);
    } else if (player.cash >= RULES_CONFIG.jailBailCost && (agentCallback?.shouldPayBail?.(state, player) ?? true)) {
      adjustCash(state, player, -RULES_CONFIG.jailBailCost, 'Jail bail');
      player.inJail = false;
      player.jailTurns = 0;
      pushBanner(state, {
        kind: 'jail',
        title: 'Bail Paid',
        body: `${player.name} paid $${RULES_CONFIG.jailBailCost} and may move this turn.`,
        terms: ['Jail'],
        actorId: player.id,
        spaceIndex: 10,
      });
    } else {
      const d1 = state.rng.int(1, 6);
      const d2 = state.rng.int(1, 6);
      player.jailTurns += 1;
      if (d1 === d2 || player.jailTurns >= RULES_CONFIG.maxJailTurns) {
        player.inJail = false;
        player.jailTurns = 0;
      } else {
        pushBanner(state, {
          kind: 'jail',
          title: 'Stayed in Jail',
          body: `${player.name} rolled ${d1}+${d2} and stayed in Jail.`,
          terms: ['Jail'],
          actorId: player.id,
          spaceIndex: 10,
        });
        advanceSeat(state, player);
        return true;
      }
    }
  }

  // Pre-roll utility card / strategic buyout hook.
  agentCallback?.playPreRollActions?.(state, player);
  if (state.winnerId) return true;

  // Roll two dice.
  let d1 = state.rng.int(1, 6);
  let d2 = state.rng.int(1, 6);
  player.stats.rolls += 1;

  // Couchsurfer boon: sell a house to re-roll.
  if (player.boonId === 'couchsurfer' && d1 + d2 <= 4 && agentCallback?.shouldCouchsurferReroll?.(state, player, d1 + d2)) {
    const withHouse = getOwnedSpaces(state, player.id).find((i) => state.ownership[i].houses > 0);
    if (withHouse !== undefined) {
      state.ownership[withHouse].houses -= 1;
      const dist = getDistrict(withHouse);
      adjustCash(state, player, dist ? dist.houseCost : 50, 'Couchsurfer sold house');
      d1 = state.rng.int(1, 6);
      d2 = state.rng.int(1, 6);
    }
  }

  // Loaded Dice / Mulligan checks.
  const riggedIdx = player.hand.findIndex((id) => CARD_BY_ID[id]?.effect === 'set_dice');
  if (riggedIdx >= 0 && agentCallback?.shouldRigDice?.(state, player, d1 + d2)) {
    const desired = agentCallback.chooseRiggedRoll?.(state, player) ?? 12;
    d1 = Math.min(6, Math.max(1, Math.floor(desired / 2)));
    d2 = Math.min(6, Math.max(1, desired - d1));
    const [used] = player.hand.splice(riggedIdx, 1);
    discardCardId(state, used);
    player.stats.cardsPlayed += 1;
  }

  const total = d1 + d2;
  const wonByMove = movePlayerBy(state, player, total, { agentCallback });
  pushBanner(state, {
    kind: 'roll',
    title: 'Dice Roll',
    body: `${player.name} rolled ${d1}+${d2} (${total}) and moved to ${getSpace(player.position).name}.`,
    actorId: player.id,
    spaceIndex: player.position,
  });

  if (!wonByMove && !state.winnerId) {
    resolveSpaceLanding(state, player, agentCallback);
  }

  // Post-roll movement card(s): max 1 per turn unless Construction Worker boon.
  if (!state.winnerId && player.moveHand.length) {
    const maxMoves = player.boonId === 'construction_worker' ? 3 : RULES_CONFIG.maxMovementCardsPerTurn;
    let used = 0;
    while (used < maxMoves && player.moveHand.length && !state.winnerId) {
      const choice = agentCallback?.chooseMovementCard?.(state, player, used);
      if (!choice) break;
      playMovementCard(state, player.id, choice.index, { reverse: choice.reverse, usedThisTurn: used }, agentCallback);
      used += 1;
    }
  }

  // Optional post-roll trades / builds / buyouts.
  if (!state.winnerId) {
    agentCallback?.playPostRollActions?.(state, player);
  }

  if (!state.winnerId) {
    advanceSeat(state, player);
  }
  return true;
}

function advanceSeat(state, currentPlayer) {
  if (currentPlayer.extraTurnQueued) {
    currentPlayer.extraTurnQueued = false;
    return;
  }
  state.activeIndex = (state.activeIndex + 1) % state.players.length;
}
