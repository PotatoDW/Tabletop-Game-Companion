# Tabletop Game Companion — English notes

A small companion app for playing **Monopoly (Hasbro C1009, classic US edition)** with a physical
board. It keeps the bank, property deeds, rent payments, mortgages, Chance/Community Chest draws and
the turn history on a laptop or phone, so the table only needs the board, tokens and dice.

> **Scope of this branch.** This branch does **not** change the app: the interface, game data and
> logic are exactly the upstream `main` version and stay in Chinese. What was added is
> (1) English code comments throughout the core modules and (2) this English overview.
> No string, identifier, save key or rule value was edited, so behaviour and existing saves are
> untouched.

## Running it

Requires Node.js 22 or newer (the in-browser app only needs Node.js to serve the files).

```sh
npm install
npm run build     # tsc --noEmit, then vite build into dist/
npm run app       # serves dist/ at http://127.0.0.1:4386 and opens the browser
```

`npm run dev` starts the Vite dev server instead, with the same API routes wired in
`vite.config.mjs`.

Optional: photo-based rule import. Copy `.env.example` to `.env.local` and set
`DEEPSEEK_API_KEY`; `scripts/deepseek-rules.mjs` then sends the photo to DeepSeek and maps the
answer onto the 8 supported rule fields.

## How the code is organised

| Path | What lives there |
| --- | --- |
| `src/game/table.ts` | The engine: token movement, landing settlement, rent, buying and auctions, houses/hotels, mortgage, transfers, undo. |
| `src/game/ledger.ts` | Double-entry-ish payment records: who paid whom, what it was for, and the running balance. |
| `src/game/game.ts` | Small state helpers shared by the engine and the UI. |
| `src/game/rules/rule-pack.ts` | The `RulePack` type: every edition-specific number and board event. |
| `src/storage/session.ts` | Save/load against `localStorage`, including a version guard and shape validation. |
| `src/data/boards/` | The C1009 edition: 40-tile board table, 32 Chance/Community Chest cards, the assembled profile. |
| `src/features/` | UI by feature: setup, board and panels, rules library, payment form, ledger, phone view, LAN invite, demos. |
| `src/components/`, `src/styles/` | Shared controls and the stylesheet split. |
| `scripts/` | `serve.mjs` (static server + API), `lan-sync.mjs` (LAN state bridge), `deepseek-rules.mjs` (photo extraction). |
| `docs/` | Original Chinese design notes and change log. |

## Data flow in one line

`rule pack` (numbers) + `board data` (tiles, decks) describe an edition; `table.ts` turns player
actions into a new session snapshot; `session.ts` persists that snapshot; `App.tsx` renders it and
forwards intents back into the engine. Every mutation returns a fresh commit so the UI can undo one
step at a time.

## Comment conventions used here

* Each core file opens with a short header saying what it owns and what it deliberately does not.
* Comments explain *why* (rules, invariants, sign conventions, ordering), not *what* the next line
  does.
* Chinese comments and strings were left untouched; English comments were added above them where
  they needed explaining.
* Money is stored as plain integer amounts; the currency symbol is only a display concern.

## Licence and origin

The app, its game data and its documentation were written by the upstream author. This branch only
adds commentary and an English overview; see `README.md` (Chinese) for the official project notes.
