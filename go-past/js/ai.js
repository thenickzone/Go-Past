// Three AI personalities (dumb, smart, aggressive) + headless batch simulator.
// All tiers act exclusively through engine.js legal actions so Phase 4 netcode
// and AI disconnect takeover reuse the exact same decision contract.

import { RULES_CONFIG } from './config.js';
import { BOARD_SPACES, CARD_BY_ID, DISTRICTS } from './data.js';
import {
  createGame,
  stepTurn,
  getOwnedSpaces,
  ownsFullDistrict,
  getBuyoutCost,
  canBuildOn,
  canBlockSpace,
  getBlockedIndices,
  buildHouse,
  forceBuyout,
  playUtilityCard,
  executeTrade,
  setBodegaPrice,
  getSpace,
} from './engine.js';

function getLeader(state, selfId) {
  return state.players
    .filter((p) => p.id !== selfId)
    .sort((a, b) => (b.laps !== a.laps ? b.laps - a.laps : b.position - a.position))[0] || null;
}

function scoreProperty(state, player, sp, tier) {
  if (tier === 'dumb') return state.rng.next();
  let score = 100;
  if (sp.kind === 'train') score += tier === 'aggressive' ? 120 : 80;
  if (sp.kind === 'utility') score += sp.utilityType === 'electric' ? 160 : 90;
  if (sp.kind === 'property') {
    const dist = DISTRICTS[sp.district];
    const ownedInDist = BOARD_SPACES.filter(
      (s) => s.district === sp.district && state.ownership[s.index]?.ownerId === player.id
    ).length;
    if (sp.district === 'darkblue') score += 170; // Safe House
    if (sp.district === 'green') score += 150;    // Luxury Dev
    if (sp.district === 'orange') score += 130;   // Construction (move cards = laps!)
    if (sp.district === 'red') score += 120;      // Homie's House (couchsurf)
    if (sp.district === 'pink') score += 110;
    if (sp.district === 'yellow') score += 100;
    if (sp.district === 'lightblue') score += 85;
    if (ownedInDist === dist.size - 1) score += 220; // Completes monopoly
    else if (ownedInDist > 0) score += 90;
  }
  return score;
}

function makeAgent(tier) {
  return {
    shouldBuyAsset(state, player, sp) {
      if (player.cash < sp.price) return false;
      if (tier === 'dumb') return state.rng.next() < 0.65;
      const reserve = tier === 'aggressive' ? 50 : 125;
      if (player.cash - sp.price < reserve && sp.kind === 'property' && sp.district === 'brown') return false;
      return scoreProperty(state, player, sp, tier) >= 100 || player.cash >= sp.price + reserve;
    },

    chooseCatchupBuy(state, catcher, affordable) {
      if (tier === 'dumb') return state.rng.next() < 0.5 ? state.rng.pick(affordable).index : null;
      const ranked = affordable.slice().sort((a, b) => scoreProperty(state, catcher, b, tier) - scoreProperty(state, catcher, a, tier));
      const best = ranked[0];
      if (!best) return null;
      return catcher.cash >= best.price * 2 + 100 ? best.index : null;
    },

    shouldBuyBodega(state, player, owner, cardId, price, isOwner) {
      if (isOwner) return player.cash >= price + 150;
      return tier !== 'dumb' && player.cash >= price + 200;
    },

    shouldForceBuyout(state, player, spaceIndex) {
      const slot = state.ownership[spaceIndex];
      if (!slot || slot.ownerId === player.id) return false;
      const cost = getBuyoutCost(state, spaceIndex);
      if (player.cash < cost) return false;
      if (tier === 'dumb') return false;

      const sp = getSpace(spaceIndex);
      const leader = getLeader(state, player.id);
      const targetIsLeader = leader && slot.ownerId === leader.id;

      if (tier === 'smart') {
        if (sp.kind === 'property' && ownsFullDistrict(state, slot.ownerId, sp.district) && player.cash >= cost + 300) {
          return true;
        }
        if (sp.kind === 'utility' && sp.utilityType === 'electric' && player.cash >= cost + 400) {
          return true;
        }
        return false;
      }

      // Aggressive tier aggressively disrupts leaders and monopoly builders.
      if (targetIsLeader && (leader.laps >= 5 || ownsFullDistrict(state, leader.id, sp.district))) {
        return player.cash >= cost + 125;
      }
      if (sp.kind === 'utility' && sp.utilityType === 'electric' && player.cash >= cost + 150) {
        return true;
      }
      if (sp.kind === 'property' && ownsFullDistrict(state, slot.ownerId, sp.district) && player.cash >= cost + 175) {
        return true;
      }
      return false;
    },

    chooseBuildTarget(state, player, cost) {
      const options = getOwnedSpaces(state, player.id).filter((idx) => canBuildOn(state, player.id, idx, true));
      if (!options.length) return null;
      if (player.safeHouseTokens > 0) return options[0];
      if (player.cash < cost) return null;
      if (tier === 'dumb') return state.rng.next() < 0.4 ? state.rng.pick(options) : null;
      const prefer = ['orange', 'red', 'pink', 'green', 'yellow', 'lightblue'];
      options.sort((a, b) => prefer.indexOf(getSpace(a).district) - prefer.indexOf(getSpace(b).district));
      return player.cash >= cost + (tier === 'aggressive' ? 75 : 150) ? options[0] : null;
    },

    chooseTaxBlockAction(state, player) {
      const blocked = getBlockedIndices(state);
      if (tier === 'dumb') {
        if (blocked.length && state.rng.next() < 0.5) return { type: 'remove', spaceIndex: state.rng.pick(blocked) };
        const open = BOARD_SPACES.filter((s) => canBlockSpace(state, s.index));
        return open.length ? { type: 'add', spaceIndex: state.rng.pick(open).index } : null;
      }
      const leader = getLeader(state, player.id);
      if (blocked.length) {
        const myBlocked = blocked.find((idx) => state.ownership[idx]?.ownerId === player.id);
        if (myBlocked !== undefined) return { type: 'remove', spaceIndex: myBlocked };
      }
      // Smart/Aggressive: block a valuable space right ahead of the leader.
      if (leader) {
        for (let step = 1; step <= 8; step++) {
          const targetIdx = (leader.position + step) % 40;
          if (canBlockSpace(state, targetIdx) && state.ownership[targetIdx]?.ownerId !== player.id) {
            return { type: 'add', spaceIndex: targetIdx };
          }
        }
      }
      return null;
    },

    chooseCouchsurf(state, player, candidates) {
      if (!candidates.length) return null;
      if (tier === 'dumb') return state.rng.pick(candidates).index;
      // Favor moving forward without wrapping backward past Go negatively.
      const best = candidates.slice().sort((a, b) => {
        const aWrap = a.index < player.position ? 100 : a.index;
        const bWrap = b.index < player.position ? 100 : b.index;
        return bWrap - aWrap;
      })[0];
      return best.index;
    },

    chooseCardShopSell(state, player) {
      if (!player.hand.length) return -1;
      if (player.cash < 150) return 0;
      return tier === 'dumb' && state.rng.next() < 0.35 ? 0 : -1;
    },

    shouldBuyCardShop(state, player) {
      return tier !== 'dumb' && player.cash >= 400 && player.hand.length < 4;
    },

    shouldShopOwnerSell(state, player) {
      return player.hand.length > 0 && player.cash < 125;
    },

    shouldReturnToHood(state, player) {
      if (tier === 'dumb') return false;
      if (player.hand.length > 0 || player.position < 12 || player.position > 24) return false;
      return player.boonId === 'the_homie' || [1, 3].some((i) => state.ownership[i]?.ownerId === player.id);
    },

    shouldPayBail(state, player) {
      if (tier === 'dumb') return state.rng.next() < 0.5;
      return player.cash >= RULES_CONFIG.jailBailCost;
    },

    shouldNegotiate(state, player, sp) {
      return tier !== 'dumb' && (sp.kind === 'utility' || sp.kind === 'property');
    },

    shouldArrest(state, opp, target) {
      if (tier === 'dumb') return state.rng.next() < 0.3;
      const leader = getLeader(state, opp.id);
      if (tier === 'aggressive') return leader && target.id === leader.id && leader.laps >= 3;
      return leader && target.id === leader.id && leader.laps >= 6;
    },

    shouldHalt(state, opp, target) {
      if (tier === 'dumb') return state.rng.next() < 0.25;
      const leader = getLeader(state, opp.id);
      return Boolean(leader && target.id === leader.id);
    },

    shouldCancelCard(state, opp, target, def) {
      if (tier === 'dumb') return state.rng.next() < 0.2;
      return ['buyout', 'card_buyout_4x', 'remote_buyout', 'arrest', 'rob', 'block_space'].includes(def.effect);
    },

    shouldRigDice(state, player, rolled) {
      return tier !== 'dumb' && rolled <= 6;
    },

    chooseRiggedRoll(state, player) {
      // Aim for 12 to sprint laps, or avoid blocked space ahead.
      for (let r = 12; r >= 2; r--) {
        if (!state.blockedSpaces[(player.position + r) % 40]) return r;
      }
      return 12;
    },

    chooseCouchsurferReroll(state, player, rolled) {
      return tier !== 'dumb' && rolled <= 4;
    },

    chooseMovementCard(state, player) {
      if (!player.moveHand.length) return null;
      if (tier === 'dumb') return state.rng.next() < 0.6 ? { index: 0, reverse: false } : null;
      const doubleIdx = player.moveHand.findIndex((id) => CARD_BY_ID[id]?.isDouble);
      if (doubleIdx >= 0 && player.moveHand.length >= 2) return { index: doubleIdx, reverse: false };
      let bestIdx = 0;
      let bestVal = -1;
      for (let i = 0; i < player.moveHand.length; i++) {
        const val = CARD_BY_ID[player.moveHand[i]]?.value || 0;
        if (val > bestVal) {
          bestVal = val;
          bestIdx = i;
        }
      }
      return { index: bestIdx, reverse: false };
    },

    playPreRollActions(state, player) {
      // AI sets Bodega prices proactively when owning Light Blue spaces.
      if (player.ownedBodegaChecked !== state.turnNumber && tier !== 'dumb') {
        const ownsBodega = getOwnedSpaces(state, player.id).some((i) => getSpace(i).district === 'lightblue');
        if (ownsBodega) {
          setBodegaPrice(state, player.id, 'mp_win', tier === 'aggressive' ? 175 : 125);
          setBodegaPrice(state, player.id, 'mp_move', tier === 'aggressive' ? 200 : 150);
          player.ownedBodegaChecked = state.turnNumber;
        }
      }

      // Play high-value cards before rolling.
      for (let i = player.hand.length - 1; i >= 0; i--) {
        const cid = player.hand[i];
        const def = CARD_BY_ID[cid];
        if (!def) continue;
        if (def.effect === 'gain_100' || def.effect === 'draw_2' || def.effect === 'draw_move') {
          playUtilityCard(state, player.id, i, {}, makeAgent(tier));
          continue;
        }
        if (tier === 'dumb') continue;
        if (def.effect === 'draw_chance' && player.cash >= 250) {
          playUtilityCard(state, player.id, i, {}, makeAgent(tier));
          continue;
        }
        if (def.effect === 'build_house') {
          const target = this.chooseBuildTarget(state, player, RULES_CONFIG.buildCardCost);
          if (target !== null) {
            playUtilityCard(state, player.id, i, { spaceIndex: target }, makeAgent(tier));
          }
          continue;
        }
        if (def.effect === 'rob' || def.effect === 'tax_player') {
          const leader = getLeader(state, player.id);
          if (leader) playUtilityCard(state, player.id, i, { targetId: leader.id }, makeAgent(tier));
          continue;
        }
        if (def.effect === 'block_space' && player.cash >= 250 && tier === 'aggressive') {
          const leader = getLeader(state, player.id);
          if (leader) {
            const ahead = (leader.position + 5) % 40;
            if (canBlockSpace(state, ahead)) {
              playUtilityCard(state, player.id, i, { spaceIndex: ahead }, makeAgent(tier));
            }
          }
          continue;
        }
        if (def.effect === 'remove_block' && player.cash >= 150) {
          const myBlocked = getBlockedIndices(state).find((idx) => state.ownership[idx]?.ownerId === player.id);
          if (myBlocked !== undefined) {
            playUtilityCard(state, player.id, i, { spaceIndex: myBlocked }, makeAgent(tier));
          }
        }
      }

      // Aggressive AI may execute remote buyouts when flush with cash to shatter a leader's monopoly.
      if (tier === 'aggressive' && player.cash >= 700) {
        const leader = getLeader(state, player.id);
        if (leader) {
          const targets = getOwnedSpaces(state, leader.id);
          for (const idx of targets) {
            const sp = getSpace(idx);
            const cost = getBuyoutCost(state, idx);
            if (
              player.cash >= cost + 200 &&
              ((sp.kind === 'property' && ownsFullDistrict(state, leader.id, sp.district)) ||
                (sp.kind === 'utility' && sp.utilityType === 'electric'))
            ) {
              forceBuyout(state, player.id, idx);
              break;
            }
          }
        }
      }
    },

    playPostRollActions(state, player) {
      // Opportunistic simple build if holding a Safe House token.
      if (player.safeHouseTokens > 0) {
        const target = this.chooseBuildTarget(state, player, 0);
        if (target !== null) buildHouse(state, player.id, target, 0, true);
      }

      // Occasional Smart/Aggressive cash-for-card trade to model trade activity in simulations.
      if (tier !== 'dumb' && player.cash >= 350 && state.turnNumber % 12 === 0) {
        const other = state.players.find((p) => p.id !== player.id && p.hand.length >= 2);
        if (other) {
          executeTrade(state, {
            fromId: player.id,
            toId: other.id,
            cashFrom: 100,
            cashTo: 0,
            propsFrom: [],
            propsTo: [],
            faceUpCardsFrom: [],
            faceDownCardCountTo: 1,
          });
        }
      }
    },
  };
}

export function getAgentForSeat(state) {
  const player = state.players[state.activeIndex];
  return makeAgent(player?.aiTier || 'smart');
}

export function simulateMatch(options = {}) {
  const state = createGame(options);
  while (!state.winnerId && state.phase !== 'GAME_OVER') {
    const agent = getAgentForSeat(state);
    stepTurn(state, agent);
  }
  return state;
}

export function runBatch(options = {}) {
  const runs = Math.max(1, Math.min(500, Number(options.runs) || 50));
  const baseSeed = options.seed || 'GO-PAST-BATCH';
  const playerTemplates = options.players;

  const summary = {
    runs,
    completed: 0,
    capped: 0,
    totalTurns: 0,
    avgTurns: 0,
    minTurns: Infinity,
    maxTurns: 0,
    winsBySeat: {},
    winsByTier: { dumb: 0, smart: 0, aggressive: 0 },
    seatsByTier: { dumb: 0, smart: 0, aggressive: 0 },
    winsByBoon: {},
    seatsByBoon: {},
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
    sampleSeed: `${baseSeed}-1`,
    cappedSeeds: [],
  };

  for (let i = 0; i < runs; i++) {
    const seed = `${baseSeed}-${i + 1}`;
    const state = simulateMatch({ seed, players: playerTemplates });
    if (state.capped) {
      summary.capped += 1;
      if (summary.cappedSeeds.length < 5) summary.cappedSeeds.push(seed);
    } else {
      summary.completed += 1;
    }

    summary.totalTurns += state.turnNumber;
    summary.minTurns = Math.min(summary.minTurns, state.turnNumber);
    summary.maxTurns = Math.max(summary.maxTurns, state.turnNumber);

    for (const p of state.players) {
      summary.seatsByTier[p.aiTier] = (summary.seatsByTier[p.aiTier] || 0) + 1;
      summary.seatsByBoon[p.boonId] = (summary.seatsByBoon[p.boonId] || 0) + 1;
      if (state.winnerId === p.id) {
        summary.winsBySeat[p.name] = (summary.winsBySeat[p.name] || 0) + 1;
        summary.winsByTier[p.aiTier] = (summary.winsByTier[p.aiTier] || 0) + 1;
        summary.winsByBoon[p.boonId] = (summary.winsByBoon[p.boonId] || 0) + 1;
      }
    }

    for (const key of Object.keys(summary.metrics)) {
      summary.metrics[key] += state.metrics[key] || 0;
    }
  }

  summary.avgTurns = Number((summary.totalTurns / runs).toFixed(1));
  if (summary.minTurns === Infinity) summary.minTurns = 0;
  return summary;
}
