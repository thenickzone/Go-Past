// Tunable game rules constants and deterministic seeded PRNG.
// Keep economy values here so balance sweeps never require editing engine logic.

export const RULES_CONFIG = {
  lapTarget: 10,
  minPlayers: 1,
  maxPlayers: 4,
  boardSize: 40,
  startingCash: 750,
  startingBills: {
    25: 8,   // $200
    50: 5,   // $250
    100: 3,  // $300 -> total $750
  },
  moneybagsCash: 1500,
  passGoCatchupMultiplier: 2,
  propertyBuyoutMultiplier: 3,
  assetBuyoutMultiplier: 5, // Utilities and Trains
  bankruptcyResetCash: 200,
  jailBailCost: 50,
  maxJailTurns: 3,
  cardShopBuyPrice: 100,
  cardShopSellPrice: 50,
  shopOwnerBoonSellPrice: 25,
  defaultBodegaPrice: 100,
  blockCardFee: 50,
  paidParkingPerStage: 100,
  luxuryBuildCost: 100,
  buildCardCost: 100,
  trainFare: 50,
  chanceAllGain: 500,
  chancePayEach: 100,
  robAmount: 100,
  winCardAmount: 100,
  taxCardAmount: 100,
  maxMovementCardsPerTurn: 1,
  safetyTurnCap: 1500,
  allowBlockOnCorners: false,
  allowBodegaCustomPrices: true,
  // Corner indices: Go, Jail/Just Visiting, Free Parking (Card Shop), Go to Jail
  cornerIndices: [0, 10, 20, 30],
};

export function hashSeed(seedInput) {
  const str = String(seedInput ?? 'GO-PAST-1');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedInput) {
  let state = hashSeed(seedInput);
  return {
    seed: String(seedInput ?? 'GO-PAST-1'),
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick(list) {
      if (!list.length) return undefined;
      return list[Math.floor(this.next() * list.length)];
    },
    shuffle(list) {
      const out = list.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    getState() {
      return state;
    },
    setState(s) {
      state = s >>> 0;
    },
  };
}

export function makeBillBreakdown(total) {
  let rem = Math.max(0, Math.round(total));
  const b100 = Math.floor(rem / 100);
  rem -= b100 * 100;
  const b50 = Math.floor(rem / 50);
  rem -= b50 * 50;
  const b25 = Math.floor(rem / 25);
  return { 25: b25, 50: b50, 100: b100 };
}
