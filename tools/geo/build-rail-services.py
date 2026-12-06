"""Compile continuous dated OSM alignments for the modelled regional rail runs."""

import argparse
import heapq
import json
import math
from pathlib import Path


class Builder:
    def __init__(self, root):
        load = lambda name: json.loads((root / (name + ".json")).read_bytes())
        self.topology = load("historical-topology")
        self.terminals = load("historical-terminal-connections")
        self.alignments = load("historical-corridor-alignments")
        self.corridors = load("corridors")["sequences"]
        self.nodes = {int(k): v[2:4] for k, v in self.topology["nodes"].items()}
        self.ways = {int(k): v[2:4] for k, v in self.topology["ways"].items()}
        self.edges = {}
        self.neighbours = {}
        for way, (tags, nodes) in self.ways.items():
            if tags.get("railway") != "rail":
                continue
            for i, (left, right) in enumerate(zip(nodes, nodes[1:])):
                if self.distance(left, right) < .03:
                    continue
                self.edges.setdefault((left, right), []).append((way, i, 1))
                self.edges.setdefault((right, left), []).append((way, i, -1))
                self.neighbours.setdefault(left, set()).add(right)
                self.neighbours.setdefault(right, set()).add(left)
        self.platforms = self.read_platforms()

    def distance(self, a, b):
        return math.dist(self.nodes[a], self.nodes[b])

    def read_platforms(self):
        platforms = []
        features = self.topology["features"]
        for platform_id, feature in features.items():
            if feature["tags"].get("railway") != "platform":
                continue
            if "nodes" in feature:
                vertices = feature["nodes"]
            elif "members" in feature:
                vertices = []
                for member in feature["members"]:
                    part = features.get(f'{member["type"]}/{member["ref"]}', {})
                    if member["role"] in ("outer", ""):
                        vertices += part.get("nodes", [])
            else:
                continue
            vertices = [self.nodes[node] for node in vertices if node in self.nodes]
            if len(vertices) < 2:
                continue
            platforms.append((platform_id, feature["tags"].get("name"), vertices))
        return platforms

    def terminals_for(self, family, count=None):
        return self.terminals[family][:count]

    def erase_backtracks(self, legs):
        nodes = []
        ways = set()
        seen = {}
        for leg in legs:
            alignment = leg["alignment"]
            ways.update(alignment["wayIds"])
            for node in alignment["nodeIds"]:
                if node in seen:
                    trim = seen[node] + 1
                    for old in nodes[trim:]:
                        del seen[old]
                    del nodes[trim:]
                else:
                    seen[node] = len(nodes)
                    nodes.append(node)
        return nodes, ways

    def edge(self, left, right, preferred):
        def cost(edge):
            way, _, direction = edge
            tags, _ = self.ways[way]
            return (way not in preferred, tags.get("usage") not in ("main", "branch"),
                    tags.get("oneway") == "yes" and direction == -1, way)
        return min(self.edges[left, right], key=cost)

    def extend(self, nodes, ways, minimum):
        total = 0
        while total < minimum:
            start, second = nodes[:2]
            x, z = self.nodes[start]
            sx, sz = self.nodes[second]
            forward = math.atan2(sx-x, sz-z)
            options = []
            for previous in self.neighbours[start].difference(nodes):
                px, pz = self.nodes[previous]
                angle = math.atan2(x-px, z-pz) - forward
                turn = abs(math.atan2(math.sin(angle), math.cos(angle)))
                edge = self.edge(previous, start, ways)
                tags, _ = self.ways[edge[0]]
                if turn > .50 or not self.electric_ok(tags):
                    continue
                options.append((turn + (0.06 if tags.get("service") else 0), previous))
            if not options:
                break
            _, previous = min(options)
            total += self.distance(previous, start)
            nodes.insert(0, previous)
        return total

    @staticmethod
    def electric_ok(tags):
        return (tags.get("voltage", "3000") == "3000" and tags.get("frequency", "0") == "0"
                and tags.get("electrified") not in ("no", "rail", "third_rail")
                and tags.get("gauge", "1520") in ("1520", "1524"))

    def chain(self, nodes, ways):
        distance = 0
        rows = []
        for left, right in zip(nodes, nodes[1:]):
            way, i, sign = self.edge(left, right, ways)
            tags, _ = self.ways[way]
            if not self.electric_ok(tags):
                raise ValueError(f"Incompatible DC edge {way}/{i}: {tags}")
            length = self.distance(left, right)
            rows.append((distance, distance + length, way, i, sign, left, right))
            distance += length
        return rows

    def project(self, chain, point, near=None):
        px, pz = point
        best = None
        for start, end, _, _, _, left, right in chain:
            if near is not None and (end < near - 400 or start > near + 400):
                continue
            x, z = self.nodes[left]
            rx, rz = self.nodes[right]
            dx, dz = rx - x, rz - z
            length = end - start
            along = min(length, max(0, ((px-x)*dx + (pz-z)*dz) / length))
            u = along / length
            error = math.hypot(px-x-u*dx, pz-z-u*dz)
            side = 1 if (px-x)*dz - (pz-z)*dx >= 0 else -1
            row = (error, start+along, side)
            if best is None or row < best:
                best = row
        return best

    def anchors(self, legs, names):
        anchors = {}
        for leg in legs:
            for key in ("from", "to"):
                anchor = leg.get(key + "Anchor")
                if anchor:
                    anchors[leg[key]] = anchor["worldXZ"]
        for leg in self.alignments.values():
            for key in ("from", "to"):
                anchor = leg.get(key + "Anchor")
                if anchor and leg[key] in names:
                    anchors.setdefault(leg[key], anchor["worldXZ"])
        return anchors

    def stops(self, chain, anchors, names):
        found = []
        for name in names:
            point = anchors.get(name)
            if point is None:
                print(f"  {name}: no period anchor")
                continue
            dist, berth, _ = self.project(chain, point)
            nearest = []
            for platform_id, platform_name, vertices in self.platforms:
                if platform_name and platform_name.casefold() != name.casefold():
                    continue
                if any(abs(point[dim] - sum(v[dim] for v in vertices)/len(vertices)) > 430 for dim in (0,1)):
                    continue
                projections = [p for vertex in vertices if (p := self.project(chain, vertex, berth)) and p[0] < 9]
                if len(projections) < 2:
                    continue
                side = 1 if sum(row[2] for row in projections) > 0 else -1
                projections = [row for row in projections if row[2] == side]
                if len(projections) < 2:
                    continue
                lo, hi = min(row[1] for row in projections), max(row[1] for row in projections)
                if hi - lo < 18:
                    continue
                center = (lo + hi) / 2
                error = sum(row[0] for row in projections) / len(projections)
                nearest.append((error + abs(center-berth) * .016, platform_id, center, lo, hi, side))
            if nearest:
                _, platform_id, center, lo, hi, side = min(nearest)
                # Berth the consist within mapped terminal track, keeping actual door bounds.
                s = min(chain[-1][1] - 165, max(165, center))
                found.append([name, platform_id, round(s,2), round(lo,2), round(hi,2), side])
            else:
                print(f"  {name}: candidate track {dist:.1f}m from anchor; no verified adjoining platform")
                # Keep the stop if its physical track anchor is clear. No passenger doors.
                if dist < 32:
                    s = min(chain[-1][1] - 165, max(165, berth))
                    found.append([name, None, round(s,2), round(s,2), round(s,2), 1])
        if not found or found[0][0] != names[0] or found[-1][0] != names[-1]:
            raise ValueError("A terminal must have a verified alignment")
        if any(a[2] >= b[2] for a,b in zip(found, found[1:])):
            raise ValueError(f"Stops out of order: {found}")
        return found

    def turn_angle(self, before, at, after):
        a, b, c = (self.nodes[node] for node in (before, at, after))
        incoming = math.atan2(b[0]-a[0], b[1]-a[1])
        outgoing = math.atan2(c[0]-b[0], c[1]-b[1])
        return abs(math.atan2(math.sin(outgoing-incoming), math.cos(outgoing-incoming)))

    def route(self, route_id, legs, names, evidence, through_start=None, truncate=False, mapped_path=None):
        nodes, preferred = mapped_path or self.erase_backtracks(legs)
        def platform_track(alternate, name):
            berth_nodes = []
            for way, section in alternate:
                segment = self.ways[way][1][section]
                if berth_nodes and berth_nodes[-1] != segment[0]:
                    raise ValueError(f"Disconnected mapped {name} platform track")
                berth_nodes.extend(segment[1:] if berth_nodes else segment)
            first, last = nodes.index(berth_nodes[0]), nodes.index(berth_nodes[-1])
            if first >= last:
                raise ValueError(f"{name} station track must follow the southern alignment")
            return nodes[:first] + berth_nodes + nodes[last+1:], preferred | {way for way, _ in alternate}

        if route_id in {"south-iskitim", "south-cherepanovo"}:
            # Use the dated rail alongside the existing platform polygon.
            nodes, preferred = platform_track([(597586446, slice(0, 3)), (597586445, slice(0, 2)),
                (374893129, slice(None, None, -1))], "Berdsk")
            evidence = evidence + ["osm:way/374893129", "osm:way/55562050"]
        if route_id == "south-cherepanovo":
            nodes, preferred = platform_track([(168197565, slice(47,45,-1)), (168197558, slice(None,None,-1)),
                (168197565, slice(42,20,-1))], "Posevnaya")
            evidence = evidence + ["osm:way/168197558", "osm:way/168197563"]
        if through_start is not None:
            # The station anchor of Главный selects a different siding. Use the
            # onward through platform alignment from this mapped yard junction.
            nodes = nodes[nodes.index(through_start):]
        if truncate:
            unconstrained = self.chain(nodes, preferred)
            anchor = self.anchors(legs,names)[names[-1]]
            _, berth, _ = self.project(unconstrained,anchor)
            cutoff = next(i for i, row in enumerate(unconstrained) if row[0] >= berth + 290)
            nodes = nodes[:cutoff+1]
        lead = self.extend(nodes, preferred, 230)
        nodes.reverse()
        tail = self.extend(nodes, preferred, 200)
        nodes.reverse()
        for before, at, after in zip(nodes,nodes[1:],nodes[2:]):
            if self.turn_angle(before,at,after) > .70:
                raise ValueError(f"{route_id}: unsupported reversal at OSM node {at}")
        chain = self.chain(nodes, preferred)
        stops = self.stops(chain, self.anchors(legs, names), names)
        ways = {row[2] for row in chain}
        unknown = [way for way in ways if self.ways[way][0].get("voltage") is None]
        edges = []
        for _, _, way, i, direction, _, _ in chain:
            tags, _ = self.ways[way]
            limit = tags.get("maxspeed", "")
            speed = int(limit) if limit.isdecimal() else 40 if tags.get("service") else None
            edges.append([way, i, direction, speed] if speed else [way, i, direction])
        print(f"{route_id}: {chain[-1][1]:.1f}m, {len(stops)} stops, {sum(s[1] is not None for s in stops)} platforms, "
              f"{len(edges)} edges, terminal extensions {lead:.1f}m/{tail:.1f}m, {len(unknown)} unknown voltages")
        return {"id":route_id,"edges":edges,"stops":stops,"evidence":evidence,"unknownVoltageWayIds":sorted(unknown)}

    def directional_path(self, first, last, preferred, travel_direction):
        def connect(start, target, previous=None, next_node=None):
            queue = [(0, previous or 0, start)]
            states = {(previous or 0, start): (0, None)}
            while queue:
                cost, before, at = heapq.heappop(queue)
                if cost != states[before,at][0]:
                    continue
                if at == target and (next_node is None or self.turn_angle(before,at,next_node) < .65):
                    result = []
                    state = (before,at)
                    while state:
                        result.append(state[1])
                        _, state = states[state]
                    return list(reversed(result))
                for after in self.neighbours[at]:
                    if after == before or (before and self.turn_angle(before,at,after) > .65):
                        continue
                    way, _, sign = self.edge(at,after,preferred)
                    tags, _ = self.ways[way]
                    if not self.electric_ok(tags) or tags.get("service") in ("spur","yard"):
                        continue
                    weight = (1 if way in preferred else 3)
                    if tags.get("oneway") == "yes" and travel_direction * sign < 0:
                        weight *= 1.25
                    revised = cost + weight * self.distance(at,after)
                    state = (at,after)
                    if revised < states.get(state,(math.inf,None))[0]:
                        states[state] = (revised,(before,at))
                        heapq.heappush(queue,(revised,at,after))
            raise ValueError(f"No continuous directional railway from {start} to {target}")

        west, east = self.ways[25770565][1]
        approach = connect(first,west,next_node=east)
        departure = connect(east,last,previous=west)
        return approach + departure,preferred

    def sample(self):
        city_names = self.corridors["city-through"]
        main = "Новосибирск-Главный"
        ob = "Обь"
        south_names = self.corridors["south"]
        iskitim = south_names.index("Искитим")
        west = self.terminals_for("west",3)
        east = self.terminals_for("east",1)
        city = self.route("city-ob",self.terminals_for("city-through"),city_names,[
            "winter:7309", "winter:7310", "winter:7311", "osm:way/25770565"])
        south_through = self.terminals_for("south",5)
        south = self.route("south-iskitim",south_through,south_names[:iskitim+1],["winter:7103 corridor"],
            through_start=1166170259,truncate=True)
        cherepanovo = self.route("south-cherepanovo",south_through,
            south_names[:south_names.index("Черепаново")+1],["winter:7103"],through_start=1166170259)
        reverse = [{**leg, "alignment": {**leg["alignment"], "nodeIds": list(reversed(leg["alignment"]["nodeIds"]))}}
            for leg in reversed(west)]
        long_distance = []
        for relation_id, direction, suffix in ((8382151,-1,"west"),(8382148,1,"east")):
            relation = self.topology["routeRelations"][str(relation_id)]
            preferred = {m["ref"] for m in relation["members"] if m["type"] == "way"}
            preferred.add(25770565)
            start = reverse[0]["alignment"]["nodeIds"][0]
            end = east[-1]["alignment"]["nodeIds"][-1]
            mapped_path = self.directional_path(start,end,preferred,direction)
            long_distance.append(self.route("transsib-ob-" + suffix,reverse+east,
                [ob,main,"Новосибирск-Восточный"],[f"osm:relation/{relation_id}","osm:way/25770565"],
                mapped_path=mapped_path))
        for route in [city,*long_distance]:
            if not any(row[0] == 25770565 for row in route["edges"]):
                raise ValueError("Central Ob bridge missing from " + route["id"])
        return [city,south,cherepanovo,*long_distance]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("research", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    builder = Builder(args.research)
    payload = {"schemaVersion":1,"epoch":builder.topology["dataEpoch"],"attribution":builder.topology["attribution"],
        "license":builder.topology["license"],"copyright":builder.topology["copyright"],"routes":builder.sample()}
    args.output.write_text(json.dumps(payload, ensure_ascii=False, separators=(",",":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
