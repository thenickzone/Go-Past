# Go Past — Project Management & Handoff Workbook (PMO)

A living control file for building **Go Past** across short, token-efficient sessions with Claude or AI Studio.
Read this file FIRST at the start of any new chat. Update it LAST before closing a milestone.

---

## 1. Quick Context Snapshot

- **Game**: **Go Past** — a 1–4 player traversal board game on a modified 40-space Monopoly board. First player to pass Go **10 times** wins.
- **Workspace Layout**: Isolated under `/go-past/` so *The Wilderness* remains untouched as a read-only reference for Phase 4 multiplayer, banner queues, compendium, and rulebook formatting.
- **Live URLs** (when server is running):
  - `/go-past` — Go Past Phase 1 Simulation Workbench
  - `/` (redirects to `/game32?party=1`) — *The Wilderness* 32-bit reference
  - `/wilderness-solo.html` — *The Wilderness* classic DOM reference

---

## 2. Token-Budget & Context-Hygiene Rules

1. **One milestone per chat.** When a milestone finishes (or thread context gets heavy — roughly 15–20+ turns or repeated large file reads), STOP, update Section 6 (Handoff Block), and start a fresh chat.
2. **Keep modules small & single-purpose.** Only read/edit the 1–2 files relevant to the current task:
   - `go-past/js/config.js` — tunable economy/pacing numbers & seeded PRNG
   - `go-past/js/data.js` — board spaces, decks, glossary, boons, silver tokens
   - `go-past/js/engine.js` — pure state machine, actions, banner/event queue
   - `go-past/js/ai.js` — Dumb / Smart / Aggressive AI + batch simulator
   - `go-past/js/app.js` — Phase 1 simulator & inspector UI
   - `go-past/index.html` + `go-past/styles.css` — Phase 1 shell & tokens
3. **No raster art before Phase 3 locks a style.** Use procedural/SVG/CSS placeholders and 2.5D CSS geometry until the designer picks a favorite visual direction.
4. **Never refactor *The Wilderness* files.** Reference only: `src/net.js`, `src/party.js`, `src/trade.js`, `cloud/room-worker.js`, `demo32/js/g32_host.js`, `demo32/js/g32_trade.js`.

---

## 3. Milestone Tracker

| Phase | Scope | Exit Criteria | Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | PMO workbook + modular headless rules engine + 3-tier AI sim + browser sim console | 500-game seeded batches finish with 0 crashes/hangs across all AI tiers; all 40 spaces, 4 decks, 6+2 boons, 10+10 tokens modeled; buyouts (`3×`/`5×`), blocks, Safe House, Bodega, Luxury Dev, Card Shop, Jail, Bankruptcy, Pass-Go catch-up active | **Complete** |
| **Phase 2** | Minimal playable board UI + banner/reaction queue + hoverable glossary + Rento-style trade & Bodega UI | Full local 1–4 player (human + AI) playable game on the 40-space board; animated banners with `(i)` footnotes; hoverable capitalized property terms; custom Bodega pricing; trade cash/properties/face-up offered & face-down requested cards; owned-properties drawer | Pending |
| **Phase 3** | Design Studio (4 styles) + 2.5D houses/effects + 20 bizarre silver tokens | Side-by-side Design Studio comparing **2 pixel-art** + **2 modern cynical Corporate Memphis** directions; 2.5D extruded houses/hotels & landing pop-up effects; jump-animation token showcase; lock 1 winning style before generating any raster assets | Pending |
| **Phase 4** | Online multiplayer + compendium + rulebook + balance pass | Host-authoritative netcode reusing *The Wilderness* `cloud/room-worker.js` pattern (`BroadcastChannel` local + WebRTC + Durable Object relay); hidden hand masking; reaction waits & AI disconnect takeover; rolling connection log; Wilderness-style compendium (with counts) & full rulebook | Pending |

---

## 4. Confirmed Rules Decisions Ledger

| ID | Rule / Decision | Source |
| :--- | :--- | :--- |
| **D-01** | Objective: first player to pass Go **10 times** wins (1–4 players). | Design brief |
| **D-02** | Starting cash: **$750** (`8×$25`, `5×$50`, `3×$100`). Moneybags boon starts with **$1,500**. | Design brief |
| **D-03** | Forced buyout multipliers: **Properties = 3×** (`base + all houses at cost`, houses destroyed on purchase). **Utilities & Trains = 5×** (`$500` each from `$100` base). | Confirmed Q&A |
| **D-04** | Typo fix: `"Pay $50 to black any space"` → **block** any space. Blocked spaces cannot be traveled to and skip effects on stop. | Confirmed chat |
| **D-05** | House stages (`X`): `districtSize + 1` max stages (0 houses = `1×`, up to Hotel = `4×` on standard 3-property districts or `3×` on 2-property districts). *Your Hood* and *Safe House* cannot hold houses/hotels. | Design brief |
| **D-06** | *Luxury Development* is the only property where opponents also benefit (`build 1 house for $100`), until a Hotel locks opponents out. | Design brief |
| **D-07** | *Safe House* (`$400`): on purchase, searches deck for a Safe House (free house on any property ignoring district monopoly). Visitor effect: nothing. | Design brief |
| **D-08** | *Jail*: same rules as Monopoly, **except** you can move on the turn you pay your way out. | Design brief |
| **D-09** | *Free Parking* → **Card Shop**: buy cards for `$100`, sell cards for `$50`. | Design brief |
| **D-10** | *Bankruptcy*: return to Go and gain `$200` (resetting cash rather than eliminating the player). | Design brief |
| **D-11** | *Pass Go catch-up*: whenever someone passes Go, the player with the fewest properties may buy 1 remaining unowned property for **2× base price**. | Design brief |
| **D-12** | *Movement cards*: special deck (`1–6`, plus rare `2×`). Max 1 movement card per turn unless holding *Construction Worker* boon. | Design brief |
| **D-13** | *Yellow `(i)` footnote* & *hoverable terms*: mirror *The Wilderness* style. Property terms capitalized & hoverable; general terms (like `Draw`) live in the glossary quietly without capitalization. | Design brief |
| **D-14** | *Trades*: Rento Fortune-style access & layout, plus trading cards in hand (offer any # face up; request any # face down = random cards). | Design brief |
| **D-15** | *Starting boons*: 6 defined + **2 TBD slots** awaiting completion (answer cut off). | Confirmed Q&A |

---

## 5. Open Designer Questions (Flagged — Resolve As We Go)

| ID | Question | Phase 1 Default | Blocking? |
| :--- | :--- | :--- | :--- |
| **Q-01** | What are **Boon #7** and **Boon #8**? (Your answer stopped at `"The 2 tbd slots will correspond to:"`.) | Placeholder slots `TBD Boon 7` / `TBD Boon 8` (no passive effect yet). | No (Phase 2) |
| **Q-02** | What are the remaining **10 silver token nouns** (roster of 20 total)? | 10 named tokens + 10 `TBD Token` slots. | No (Phase 3) |
| **Q-03** | Exact names & deck counts for the **11 extra control/utility cards** listed after `Visit` in Community Chest? (e.g., remove block `$50`, replay/double, copy played card, cancel card, Get Out of Jail, trigger owned property, peek/veto Chance, pay for extra turn, skip turn, force buyout, set dice roll.) | Modeled as distinct Community Chest entries with `count: 2` each (noted as provisional). | No (Phase 2) |
| **Q-04** | Exact deck counts for **Main Draw Pool** cards other than Block (`6×`) and Remove Block (`12×`), and how rare should `2×` be in the **Movement Deck**? | Provisional counts stored in `go-past/js/data.js` (`2×` = `2` copies per `30` numbered cards). | Balance |
| **Q-05** | Can **Go**, **Jail**, or **Free Parking / Card Shop** be blocked by Taxes / Block cards? | Safe default: corner spaces (Go, Jail, Card Shop, Go to Jail) are **unblockable** so lap traversal cannot stall. | Confirm |
| **Q-06** | *Bodega*: what is the owner's purchase price when landing on their own Bodega (`$100`?), and how many random cards appear in the shop (`X` or fixed pool)? | Owner pays `$100` for 1 of `X` random cards; visitors pay owner's custom price (default `$100`, AI adjusts dynamically). | Confirm |
| **Q-07** | *Pass Go catch-up*: if tied for fewest properties, who gets priority? | Lowest lap count, then lowest cash, then seat order. | Confirm |
| **Q-08** | When **Bankruptcy** triggers (cash `< 0` after unavoidable charge), do owned properties stay owned or liquidate first? | Player pays down to `$0`, goes back to Go, receives `$200`, keeps owned assets (matches fast traversal pacing). | Confirm |
| **Q-09** | *Construction* owner effect says `"Draw X movement cards"`; visitor effect says `"Reveal X, move that number of spaces back"`. Does a visitor reveal `X` cards and sum them, or take the highest? | Sum of `X` revealed movement cards (capped cleanly at board wrap so it moves backward). | Confirm |
| **Q-10** | *Taxes* spaces (`Income Tax`, `Super Tax`): are they pure free Block / Remove Block triggers, or do they also charge `$50`? | Block or remove a block on another space (free on Taxes space; `$50` when using cards). | Confirm |
| **Q-11** | Should `Force-buyout` Community Chest card discount the buyout or simply let you execute a standard `3×`/`5×` buyout immediately from anywhere? | Standard buyout cost (`3×`/`5×`) triggered remotely from anywhere. | Confirm |
| **Q-12** | *Cop* boon says `"Begin the game owning Mayfair (a safe house)"` — should Mayfair's Safe House bonus card draw trigger at game start too? | Cop starts owning Mayfair (Boardwalk slot #39, Safe House district) with Safe House protection applied. | Confirm |
| **Q-13** | *Default server route*: keep `/` opening *The Wilderness* reference and `/go-past` opening Go Past, or flip `/` to Go Past? | `/` stays *The Wilderness*; `/go-past` serves Go Past Phase 1. | Preference |

---

## 6. Reference Carry-Over Map (From *The Wilderness*)

| Pattern | Reference File(s) | Target Phase |
| :--- | :--- | :--- |
| Host-authoritative state + guest masked views (`NET_HIDDEN`) | `src/net.js`, `src/party.js` | Phase 4 |
| Free online relay (`BroadcastChannel` → WebRTC → Durable Object WS + TURN) | `cloud/room-worker.js`, `src/net.js` | Phase 4 |
| Banner / prompt / reaction queue & cancelable asks | `demo32/js/g32_host.js`, `src/net.js` | Phase 2 & 4 |
| Rolling connection diagnostics (`NLOG`, no hidden hand leaks) | `src/net.js` | Phase 4 |
| Rento-style trade offers & counteroffers | `src/trade.js`, `demo32/js/g32_trade.js` | Phase 2 |
| Compendium (with counts) & rulebook formatting | `demo32/js/g32_menus.js`, `inputs/wilderness.html` | Phase 4 |

---

## 7. Simulation Balance Log (Phase 1 Baseline — Verified)

- **Engine unit checks passed**: `3×` property buyout with 2 houses (`$100 + $100 -> $600`, houses destroyed), `5×` Train buyout (`$500`), `5×` Utility buyout (`$500`), and `getMaskedView` opponent hand privacy masking (`__HIDDEN_CARD__`).
- **500-game mixed 4-player batch (`seed=MIX`)**: `500/500` completed, `0` turn caps, avg **`139.0` turns** (`85–222` range).
  - Wins: `Smart (Moneybags)` **157** (31.4%), `Smart (Cop)` **126** (25.2%), `Dumb (Shop Owner)` **109** (21.8%), `Aggressive (Construction Worker)` **108** (21.6%).
  - Activity: `1,255` forced buyouts (`579` property `3×`, `676` asset `5×`), `2,144` blocks placed (`818` removed), `693` bankruptcies, `3,303` pass-Go catch-up purchases, `1,791` trades, `0` auctions.
- **200-game all-Aggressive batch (`seed=AGG`)**: `200/200` completed, `0` turn caps, avg **`141.5` turns**, `2,917` buyouts (`1,993` asset `5×`!), `Moneybags` 57 / `Cop` 52 / `Couchsurfer` 49 / `Shop Owner` 42.
- **100-game solo batch (`seed=SOLO`)**: `100/100` completed, `0` turn caps, avg **`52.3` turns**.
- **Balance notes for Phase 2**:
  1. Aggressive AI burns cash rapidly on `5×` Electric Company / Train buyouts without a lap-gain payoff guarantee — add smarter expected-value buyout scoring in Phase 2/4 once player feedback confirms pacing.
  2. `auctions` stayed `0` because the AI does not yet proactively play the `Auction` Community Chest card.
  3. **GitHub repo safety**: Copy `/go-past/` into your empty **`Go-Past`** GitHub repo (do **not** sync this combined workspace over `The-Wilderness`).

---

## 8. Next-Chat Handoff Template (Copy-Paste Into a Fresh Chat)

```text
We are building Go Past inside /go-past/ (Phase 1 is complete; The Wilderness remains untouched as reference).
Read /go-past/GO_PAST_PMO.md first.
Start Phase 2: minimal playable 1–4 player local board UI on /go-past, animated banner/reaction queue with (i) footnotes, hoverable capitalized property terms + glossary popover, Bodega custom pricing modal, and Rento-style trade modal (including face-up offered & face-down requested cards).
Only read /go-past/js/config.js, /go-past/js/data.js, and /go-past/js/engine.js to start—keep token use lean.
Open questions I want to answer right now: [paste answers to Q-01, Q-05, Q-06, etc. if ready]
```
