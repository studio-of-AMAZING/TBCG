# Knight vs Wizard — Turn-Based PvP (Website Game)

A simple 2D turn-based combat game for two players (multiplayer) using **Express + Socket.IO**.

## Features
- 2 players: **Knight** vs **Wizard**
- 1000 HP, 100 stamina each
- Turn timer (20 seconds). If time runs out: auto **Block**
- Status effects:
  - Bleed: 5 damage/turn for 3 turns (from Triple Slashes)
  - Burn: 10 damage/turn for 2 turns (from Fireball)
  - Stun: lose next turn (from Electric Shock)
- Weakness/resistance multipliers (basic)
- 2D canvas background: green field + mountains

## Run locally
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start server:
   ```bash
   npm start
   ```
3. Open:
   - http://localhost:3000 in TWO tabs (or two devices on same Wi‑Fi)

## Multiplayer
- Click **Create Room** → share the code
- Friend clicks **Join** and enters that code
- Or both click **Quick Match**
# TBCG
# TBCG
