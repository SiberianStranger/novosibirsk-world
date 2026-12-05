import type { RegionWay } from './regional-tile';

// OSM way 51547858 at 2022-01-31. This was the curbside boarding approach
// before the terminal moved out of the courtyard access in June 2022.
export const historicalTsvetnoyApproach: RegionWay = {
  id: 'way/51547858', kind: 'service', width: 4.3, oneway: 'yes', surface: 'asphalt',
  points: [[11340.76,20763.95], [11325.15,20775.96], [11323.47,20776.94], [11315.18,20784.03]],
};

// These outer outlines also have complete mapped parts with independent heights.
export const campusBuildingAggregates = new Set(['relation/6836799', 'way/463266521']);

// NSU records the first four openings in 2024 and the lecture hall in 2025.
// The bridge attaches that hall to the 2015 lecture building.
export const post2022CampusBuildings = new Set(['way/1023545310', 'way/1071823874',
  'way/1071823875', 'way/1071823876', 'way/1085563492', 'way/1579752301']);
