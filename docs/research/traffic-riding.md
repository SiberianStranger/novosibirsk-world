# Jumping onto ambient cars

The ground jump reaches 1.06 m above the player's starting surface over its existing 0.72 s arc. A running jump from the side can land on the bonnet of a traffic car at low speed. Face the rear and jump again to reach the roof. Aim off either side and press Space to dismount. Landing requires descending onto the usable panel with a clear capsule above it. [Player simulation](../../packages/simulation/walk.ts) · [Vehicle riding](../../packages/simulation/traffic-riding.ts)

Each ambient traffic snapshot supplies the car's current heading, speed and position. The bonnet and roof heights use the same silhouette and scale as the rendered vehicle. The player's position follows a point in the car's local coordinates, with the capsule swept against world and other vehicle obstacles on each tick. [Shared body profile](../../packages/simulation/traffic-car-body.ts)

Footing can be lost above 8.2 m/s, with an absolute longitudinal acceleration above 3.25 m/s², a measured turning load above 2.75 m/s², or a lateral slip above 0.9 m/s. These are gameplay thresholds. The falling velocity points toward an available shoulder of the car. Both choices are checked against buildings and other vehicles. If both are blocked, the character stays attached until a clear exit is available.

A portable save made while attached preserves the player's coordinates and height as the start of a fall. Ambient traffic clears that position on restore. A save made during a jump or fall carries the exact flight origin and elapsed time. Existing files without the additional fields read as before. [Portable save validation](../../packages/simulation/save.ts)

The deterministic route test constructs a real background car with the same traffic solver used in the street scene. It runs the player's approach, makes both jumps, verifies that the car advances while carrying the same local contact, and triggers braking with a temporary lower route speed limit. A blocked shoulder forces the drop to the other side. Additional checks cover the body envelope and the speed, acceleration, turning and lateral slip thresholds. [Route checks](../../tests/routes/walking.test.ts)
