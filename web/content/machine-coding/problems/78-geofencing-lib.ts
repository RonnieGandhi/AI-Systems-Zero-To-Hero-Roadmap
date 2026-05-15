export const title = "Geofencing Library";
export const summary = "Design a geofencing library supporting polygon zone creation, point-in-polygon containment tests, entry/exit event generation, and efficient spatial indexing for large numbers of zones.";
export const category = "Geo";
export const difficulty = 3;
export const keyFocus = "Point-in-Polygon Tests";
export const content = `# Geofencing Library

## Problem statement

Design a geofencing library supporting polygon zone creation, point-in-polygon containment tests, entry/exit event generation, and efficient spatial indexing for large numbers of zones.

## Core entities

- \`GeoZone\` with zoneId, name, and polygon (list of lat/lng vertices)
- \`PointInPolygonTester\` using ray-casting algorithm
- \`SpatialIndex\` (R-tree or grid-based) for pre-filtering candidate zones
- \`GeofenceMonitor\` tracking user location history and emitting ENTER/EXIT events
- \`EventDispatcher\` notifying subscribers of geofence crossings

## Key design decisions

- Ray-casting: cast a horizontal ray from the test point; if it crosses polygon edges an odd number of times, point is inside
- Spatial index: bounding-box pre-filter reduces full polygon tests from N to O(log N) candidates
- Entry/exit: detect by comparing current vs previous zone membership set per user

## Interview checklist

1. Implement ray-casting \`contains(point, polygon)\` correctly handling edge cases
2. Build bounding-box spatial index for candidate pre-filtering
3. Check point against candidate polygons; update user zone membership
4. Emit ENTER/EXIT events on membership change
5. Discuss H3 / S2 cell-based geofencing for distributed systems`;
