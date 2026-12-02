# City pedestrian agents

The city carries small pedestrian records independently of their animated bodies. An agent has a session-stable ID, a walk target list, its current coordinate space, its trip intention and one action. The city adapter supplies real stop, vehicle and portal information. A bounded, lazy animation pool presents those records through the existing pedestrian skin and seating clips.

## The simulated trips

- Ambient walkers still use surveyed footway links and yield at signal-controlled crossings. The managed population makes short trips from sidewalks to public shelters or the mapped metro entrances. Stop agents wait in a FIFO order. One seat per shelter can be used by them. A person sitting when a carrier arrives rises before approaching the door.
- A bus trip chooses a live vehicle serving the physical shelter. It traverses an exterior curb path, the door plane, the steps and the interior aisle. The destination in this version is the next served stop on the same vehicle. The rider retains its original ID and cabin-local coordinates even outside the active camera range. It releases its seat before walking out and onto the destination curb.
- The metro adapter connects the mapped street entrance, the corresponding surveyed corridor and platform, the open train door, the coach seat and the other station's exit. The visible player service supplies door and arrival state when it matches the trip. An offscreen trip uses the route timetable. The player and agents use the same gate calibration, platform layout and coach transforms.

## Ownership and clocks

`people.ts` owns fixed-step motion, seated posture and reservations. `people-city.ts` owns trip progression and transfer conditions. `city-people.ts` owns selection and pooled model instances. The street, each station, each bus slot and each metro direction identify separate coordinate spaces. A transition changes space at the same physical seat, doorway or surveyed portal seam. The rendering adapter uses the live carrier scene node to bring the local pose and heading into the camera scene.

Queues are keyed by stop or station. A lease has an explicit owner and a scoped seat or door key. A metro coach seat is scoped to its departure visit, so a following train in the same direction cannot display or reserve passengers from the earlier departure. Concurrent requests to the same resource return false. Stand-up begins before the door lease, and the lease is released beyond the threshold. Bus slots expose occupied door keys to the scheduler for bounded dwell. Player seat prompts also read these reservations. Importing a player checkpoint clears the old session's transport reservations and agent records before the new observation begins.

The budget is 24 logical agents, at most ten seeded shelters and at most eight pooled rigs. The existing walkers share a total pool target of 16 distinct crossing, ambient and managed rig instances. Logical actors advance at 30 Hz nearby and 10 Hz remotely. Boarding and alighting use the closer cadence. The renderer allocates only against visible demand and keeps an existing model assignment slightly longer to avoid churn. The read-only test probe exposes live detailed counts, gross state size, animation pool occupancy, doorway holds and completed trip stages.

## Extension points

The motion and reservation layers have no dependency on Three.js or route 8. A bus stop provider can supply indexed berth IDs and visit IDs for an arbitrary mapped route. Another transport adapter can supply comparable space, door, route and seat keys, with its own schedule and coordinate transforms. Each extension needs a walkable seam in both coordinate spaces, a carrier visit identity and a release condition for its resources.

Authored or mapped links connect the spaces. Short street courses first test direct clearance, then search a bounded local grid for a detour. Every simulation step rechecks walkability. An obstructed approach waits or releases its door lease after a deadline. A whole-city multimodal router would need a connected sidewalk graph, crossing capabilities and route choice across timetables. Population demand here comes from nearby shelters and two public metro entrances. A larger deployment would want an indexed demand provider and per-district budgets. Save files carry the player's trip; managed NPC progress lasts for the live session. The schedule adapter does not model missed transfers, fares, player pushing, or carrier crashes.
