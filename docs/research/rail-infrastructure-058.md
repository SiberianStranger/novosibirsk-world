# Railway infrastructure, January 2022

The railway layer derives from the January 31, 2022 OSM snapshot in `data/research/rail-058`. It contains 3,522 active railway ways and 22 independently drawn narrow-gauge ways. The original way and node IDs survive the conversion. Track mileage includes parallel mains, yards and service tracks. It is not passenger line distance. Trams and metro remain under their respective systems.

The browser and Windows client use `world/rail-058/network.json.gz`. Track geometry, source electrification, station anchors, mapped platform outlines and source tags are derived from © OpenStreetMap contributors, ODbL-1.0. Platform decks use a mapped numeric height where available. The default height and inferred end ramps are game estimates. A shelter tag controls the generic canopy. A matching berth is an inference from distance, direction and platform outline, and should be checked against the train doors and applicable source before accepting a stop.

The data includes the two separate voltage categories where tagged. Overhead contact is drawn on `contact_line` ways. An untagged method remains unknown. The rail renderer partitions its continuous chainage into 256 m tiles and bounds detailed ties and web cross-sections to the two closest populated tiles. Long-view tiles retain rail head strips, ballast, poles and contact wire. Source-mapped tunnels remain in driving data and are omitted from the surface render. Legacy truss geometry owns the central Trans-Siberian bridge track where the models cover the same plan alignment.

The compiled longitudinal profile fits the published game terrain in its existing datum and bounds grades to 3.5% for standard game main lines and 6% for narrow gauge, apart from authored bridge profiles. Samples at shared track nodes resolve to the same elevation. This is an estimated civil profile. The Copernicus DSM contains trees and buildings and lacks verified rail deck elevations and earthwork geometry. The profile remains available independent of loaded scenery. A segment disconnected from all observed terrain retains an unknown sparse elevation profile. The city bridge callback substitutes the 0.5.8 Trans-Siberian deck height and matches the rail head rendered by its truss model.

## Integration

1. Create `loadCityRailInfrastructure(baseUrl, groundAt)` using the game base URL. Return `NaN` from the terrain provider when the required area has not streamed. The infrastructure's canonical rail profile remains independent of this provider. The ground callback is used for platform approaches and last-resort geometry.
2. Create `makeRailInfrastructure(infra, ownsCityRailTrack)`, add its root to the scene and call `update` with camera position and terrain revision. Hide superseded brown regional railway strokes only on way IDs present in `infra.ways`.
3. Use `infra.sample(wayId, s)` for the track centerline rail head. For boarding use `boardingPlatform(wayId, s, side)` and verify that the player's collision shape reaches the deck with `platformAt(x, z, feetLimit)`. The side sign is relative to increasing way chainage.
4. Pass shared way/node identities to the dispatcher. Invoke `setCrossingClosed`/`setSwitchRoute` only for present feature IDs. A missing crossing or unknown barrier type is a coverage gap.

## Reproduction and verification

Run `python tools/geo/build-rail-infrastructure.py data/research/rail-058/historical-topology.json apps/web/public/world/rail-058/network.json.gz --world-directory apps/web/public/world`. Projection of the historic platform relation requires `pyproj`. `--raw-directory` optionally imports tagged crossings already present in versioned Overpass payloads. The initial record found zero crossings in the broad railway exports because the normal query did not request them. Crossing source extraction requires a targeted follow-up.

`tests/routes/rail-infrastructure.test.ts` verifies source counts, exact conserved tile lengths, connected node heights after centi-metre packing, separated levels and ordinary Three geometry/instances at the main station, central Ob and Berdsk. This numeric check does not certify a historical structure appearance, the actual game street-to-platform walk or wheel contact in a streamed client.

[OpenStreetMap attribution](https://www.openstreetmap.org/copyright) · [Game regional terrain source](../../apps/web/public/world/region/manifest.json)
