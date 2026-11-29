# Future multiplayer support

## Current implementation boundary

The upcoming releases are single-player. The architecture should support a future persistent or session-based world for several dozen players through a separate server. Use scenarios with 16 and 32 players to establish the scale of future design tests. Online accounts, a server, rented hosting, and internet synchronization belong to that future stage. GitHub Pages continues to serve static files. The server would use its own budget and address. [GitHub Pages overview](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

Starting in P1, the player’s input is represented as an intent with a simulation tick number. The local simulation checks the current mode and applies the rules. The intent to board through the front door includes the character ID, door, and vehicle. The simulation validates the character’s location and assigns the position inside the vehicle. The key handler passes a small object to the simulation within the same process. Single-player requires neither a network protocol nor artificial delay.

## Entities and state ownership

| Now in single player mode | How this will simplify future server-side implementations |
| --- | --- |
| IDs of entities, routes, packages and seats in the cabin live independently of the scene and Three.js objects | The server can address the same location when players have different graphics levels |
| Fixed step, explicit simulation clock, separate random number generators | The server determines the order of events, clients smooth the mapping between the received states |
| Changing a driver and reserving a passenger seat goes through a single transition handler | Two simultaneous requests for a driver's seat give one driver and an understandable refusal to the second |
| Service, door, stop, and transfer events have stable IDs | Repeated delivery preserves one passenger, one boarding transition, and one audio event |
| Snapshot and input independent of DOM, audio and WebGL | Game logic can be run without a window on the test bench and later on the server |
| Saves have version, world space and origin | A portable single file remains a full-fledged user document regardless of the future server profile |

There is no need to promise bit-by-bit identical vehicle physics on different processors. For possible network transport, it is reasonable to provide server-acknowledged states and client interpolation. The player's influence on the flow, the driver's seat, the occupancy of passenger seats and the vehicle position along a service is determined by one owner of the state. The client is responsible for the camera, sound, weather in the frame, graphic detail and display quality. [Snapshot interpolation by the method's author](https://gafferongames.com/post/snapshot_interpolation/).

## Areas of interest and shared trips

Two players at the same stop need coordinated bus coordinates, door phase, people in line, and occupied seats. For a player in Berdsk, an aggregated service schedule going through Lenin Square is enough. The area of interest is based on neighborhood, player movement, and persistent connections. When boarding, the vehicle and all passengers in its cabin enter the area of interest even at the border of two cells. The server only transmits changing state and identifiers. The client receives façade geometry, models, and textures from its compatible version of the world via a regular static channel.

Before entering the general session, the parties check the protocol scheme and the release of the world. For a late client, there is an initial snapshot, then changes after the number of this snapshot. During a temporary break, the intention to get off at the next stop is retained only if the server has already accepted it. After recovery, the server returns the actual occupied space and clock cycle. A single Esc pauses the entire world; in a future general session, Esc opens the local menu, and the vehicle continues moving. The interface must distinguish between these modes.

Local import .nsk-save.json restores its own solo world. In a future general session, actions with the server profile are determined by the server. An edited value from a file does not automatically gain the right to take the driver's seat, move the train, or replace the time for others. If there is ever a transfer of achievements between modes, it will require a separate public contract. Single mode saves should not be associated with external authorization.

## Architecture checks before multiplayer implementation

On P2, a test with two local action sources should detect a conflict between two requests for the same location. On the P3, the second simulated camera does not create a new train or change the schedule of the first one. These checks also apply to regular NPCs and input replays. The presence of a WebSocket, the presence of a server, or the operation of two network clients are not included in the acceptance of single stages.

Agree on scope and cost before the multiplayer stage. Start by testing two clients on one bus. Then test 16 and 32 connected observers in the same area and across different districts. Measure server tick duration, updated entities per client, bytes per second, position correction frequency, and visible passenger displacement relative to the vehicle. Test latency of 50, 150, and 300 ms, connection loss, reconnection, driver changes, and loading a new regional package. The web client can use WebSocket. Choose the server transport and update rates from the measured results. [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket).
