# Discordant Union

A turn-based squad tactics game for the browser, in the tradition of the late-90s mercenary classics:
deep simulation, mercs with personality, and an interface that shows its working.

## Status: step 1, the tactical combat prototype

One scenario, **Depot Raid**: four mercs against eight guards.

- Action points for everything: moving, stance, aiming, firing, reloading, turning
- Line of sight with a vision cone, fog of war, and last-known-position markers
- Three stances; low cover hides a prone soldier and protects a crouched one
- Chance to hit is shown before you fire, with every modifier itemised
- Missed bullets keep flying and can hit cover, walls or bystanders; cover can be destroyed
- Aimed shots at head, torso or legs; burst fire; grenades
- **Interrupts**: AP you hold back can let a merc act during the enemy turn, and the enemy can do the same to you
- Enemies guard, patrol, hear gunfire, shout for help, look for firing positions and hunt

## Run it

```
npm install
npm run dev      # play at the printed local address
npm test         # rules tests plus a difficulty gauge
npm run build    # single self-contained dist/index.html
```

## Layout

- `src/sim/` is the rules, with no browser code: map, line of sight, pathfinding, combat, AI, turn and interrupt flow
- `src/ui/` is the isometric canvas renderer, HUD and input
- `tests/` drives the simulation directly

## Design pillars

1. Turn-based with action points and interrupts, never real-time
2. Keep the depth, improve the interface
3. Simulated combat, not abstracted
4. Mercs are people first
5. An economy that bites
6. Grounded tone, dry humour
7. An open sector map

## Next

2. Mercs and inventory: traits, gear, wounds and healing, more voice
3. Strategic layer: sector map, hiring, income, counterattacks
4. Campaign content
