# Vyne MVP

## What The MVP Currently Does
- Shows a MapLibre map centered on downtown Toronto.
- Renders real neighborhood-scale Toronto buildings as MapLibre 3D fill-extrusions.
- Lets you move a single selected property point by clicking the map.
- Lets you search for an address and move the selected point to the first matching result.
- Lets you pick a date and time, scrub through the day, and inspect the current sun position.
- Estimates direct sun hours and a simple sunlight score using nearby-building obstruction only.
- Shows debug information about the current building source, loading strategy, chunk usage, and loaded counts.

## Current Building Pipeline
- Buildings are normalized into a shared schema with:
  - `id`
  - `heightMeters`
  - `baseMeters`
  - `geometry`
  - `sourceType`
  - `sourceName`
- The live demo uses a small real Toronto neighborhood extract that has been split into local chunks.
- The app uses a viewport-aware loader so the map only works with intersecting chunks instead of assuming one permanent in-browser GeoJSON.
- Rendering still uses MapLibre `fill-extrusion`, which keeps the MVP stable and close to the future Toronto-wide rendering path.
- The intended production source of truth is Toronto 3D Massing.
- The browser delivery path is now Toronto-3D-Massing-first, with a safe fallback to the older local subset runtime path if citywide runtime files are not present yet.

## What Is Simplified
- The current chunk set is still only a neighborhood-scale Toronto demo, not full city coverage.
- Chunk files are local project assets, not a remote tile service yet.
- The sunlight model is an explainable obstruction estimate, not a physics-grade shadow engine.
- Trees, terrain, parcel shape, roof form, and reflections are not included yet.
- Address search uses a lightweight public geocoder and only takes the first result.
- The selected property is a single point, not a parcel or rooftop polygon.

## Toronto-Wide Preprocessing Plan
1. Download Toronto 3D Massing or another authoritative Toronto building source.
2. Inspect source field names for building height and any base/elevation values.
3. Normalize the processed output into Vyne's shared building schema:
   - `id`
   - `heightMeters`
   - `baseMeters`
   - `geometry`
   - `sourceType`
   - `sourceName`
4. Export a processed Toronto-wide dataset.
5. Split that output into spatial chunks or convert it to vector tiles / PMTiles.
6. Load only buildings intersecting the current viewport.
7. Reuse the same normalized buildings later for shadow analysis.

## Offline Preprocessing Workflow
1. Download Toronto 3D Massing.
2. Put the raw source file in [data/raw/toronto](C:/Users/MattS/Documents/Projects/Vyne/data/raw/toronto).
3. Run:
   `python scripts/process_toronto_buildings.py`
4. Review the normalized output written to:
   [data/processed/toronto/normalized](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/normalized)
5. Run:
   `python scripts/chunk_toronto_buildings.py`
6. Review the chunk files in:
   [data/processed/toronto/chunks](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/chunks)
7. Review the chunk manifest in:
   [data/processed/toronto/manifest](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/manifest)
8. Optional: write runtime-ready copies for the app with:
   `python scripts/chunk_toronto_buildings.py --write-runtime-copy`
9. Review the chunk summary JSON in:
   [data/processed/toronto/manifest](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/manifest)
10. Enable real chunk loading with:
    `NEXT_PUBLIC_BUILDING_LOADER_MODE=real-manifest`
11. Later load only visible chunks in the app.
12. Later reuse the same normalized buildings for shadow analysis.

## Real Toronto Runtime Flow
1. Put the raw Toronto 3D Massing file at:
   [toronto-3d-massing.geojson](C:/Users/MattS/Documents/Projects/Vyne/data/raw/toronto/toronto-3d-massing.geojson)
2. Run the full citywide build in one step:
   `npm run buildings:build:toronto`
3. Or run the steps separately:
   - `npm run buildings:normalize:toronto`
   - `npm run buildings:chunk:toronto`
4. The normalized citywide output is written to:
   [toronto-buildings.normalized.geojson](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/normalized/toronto-buildings.normalized.geojson)
5. The app will try to fetch the processed manifest and visible chunk files from:
   `public/data/toronto-3d-massing`
6. The runtime manifest is written to:
   [toronto-buildings.chunk-manifest.json](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-3d-massing/manifest/toronto-buildings.chunk-manifest.json)
7. The runtime chunks are written to:
   [chunks](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-3d-massing/chunks)
8. The runtime chunk payloads are slimmed down to only the fields needed in the browser:
   - `id`
   - `heightMeters`
   - `baseMeters`
   - `geometry`
9. Start the app with:
   `npm run dev`
10. If the Toronto-3D-Massing runtime files are missing or fail to load, Vyne falls back to:
   `public/data/toronto-buildings`
11. If that fallback runtime path is also unavailable, Vyne falls back again to the stable demo loader.

## Production Delivery Direction
- Near-term runtime format: chunked GeoJSON plus manifest, loaded by viewport.
- Intended citywide source of truth: Toronto 3D Massing normalized into Vyne's schema.
- Future delivery upgrade: PMTiles or vector tiles using the same normalized fields:
  - `id`
  - `heightMeters`
  - `baseMeters`
  - `geometry`
- The same normalized footprints and heights are intended to be reused later for obstruction testing, shadow casting, and day-long shadow timelines.

## Toronto Canopy Pipeline
- Canopy analysis is separate from building analysis.
- The normalized canopy schema is:
  - `id`
  - `heightMeters`
  - `geometry`
  - `representativePoint`
  - `leafOnTransmission`
  - `leafOffTransmission`
  - `sourceType`
  - `sourceName`
- The app keeps canopy polygons for the sunlight math and derives separate lightweight visual tree crowns for presentation.
- The intended citywide source of truth is a Toronto canopy or land-cover dataset clipped to tree canopy polygons.

## Toronto Canopy Runtime Flow
1. Put the raw Toronto canopy file at:
   [toronto-canopy.geojson](C:/Users/MattS/Documents/Projects/Vyne/data/raw/toronto/toronto-canopy.geojson)
2. Normalize it with:
   `npm run canopy:normalize:toronto`
3. Chunk it and write runtime-ready output with:
   `npm run canopy:chunk:toronto`
4. Or run both with:
   `npm run canopy:build:toronto`
5. The normalized canopy output is written to:
   [toronto-canopy.normalized.geojson](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/canopy/normalized/toronto-canopy.normalized.geojson)
6. The runtime canopy manifest is written to:
   [toronto-canopy.chunk-manifest.json](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-canopy/manifest/toronto-canopy.chunk-manifest.json)
7. The runtime canopy chunks are written to:
   [chunks](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-canopy/chunks)
8. The app tries the real canopy runtime path first. If those files are missing or fail to load, it falls back to the local canopy sample dataset.
9. The debug overlay shows:
   - canopy loader mode
   - canopy source name
   - canopy source type
   - loaded canopy chunk count
   - loaded canopy feature count
   - rendered visual tree count

## Safe Neighborhood Test Seed
If you do not have the full Toronto 3D Massing file yet, you can still test the real-manifest flow with:

1. Run `npm run buildings:fetch:test-neighborhoods`
2. Run:
   `python scripts/process_toronto_buildings.py --input data/raw/toronto/toronto-test-neighborhoods.geojson --output data/processed/toronto/normalized/toronto-test-neighborhoods.normalized.geojson --source-name toronto-test-neighborhoods-osm --source-type local-citywide-processed`
3. Run:
   `python scripts/chunk_toronto_buildings.py --input data/processed/toronto/normalized/toronto-test-neighborhoods.normalized.geojson --write-runtime-copy --source-name toronto-test-neighborhoods-osm --source-type chunked-geojson`

This seed dataset covers:
- Liberty Village
- King West
- The Annex
- Yonge & Eglinton

This is still not full Toronto coverage. It is a real multi-neighborhood test dataset used to
verify the manifest/chunk runtime pipeline safely before switching to true citywide processed data.

## Real Toronto Testing Checklist
1. Confirm the raw source file exists at:
   [data/raw/toronto/toronto-3d-massing.geojson](C:/Users/MattS/Documents/Projects/Vyne/data/raw/toronto)
2. Run:
   `npm run buildings:build:toronto`
3. Confirm these outputs exist:
   - [data/processed/toronto/normalized](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/normalized)
   - [data/processed/toronto/chunks](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/chunks)
   - [data/processed/toronto/manifest](C:/Users/MattS/Documents/Projects/Vyne/data/processed/toronto/manifest)
   - [toronto-3d-massing runtime root](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-3d-massing)
   - [toronto-3d-massing chunks](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-3d-massing/chunks)
   - [toronto-3d-massing manifest](C:/Users/MattS/Documents/Projects/Vyne/public/data/toronto-3d-massing/manifest)
4. Start the app with:
   `npm run dev`
5. Use address search to test multiple Toronto areas such as:
   - Liberty Village
   - King West
   - The Annex
   - Yonge & Eglinton
   - North York Centre
   - Scarborough Town Centre
   - Etobicoke Centre
6. Confirm the debug overlay shows:
   - `Active loader mode: REAL TORONTO`
   - `Full Toronto runtime data detected: yes`
   - changing loaded chunk ids/counts as you move
7. If the manifest or chunk files are missing, the app will log a warning and fall back to demo mode.

## What Should Be Built Next
- Replace the local chunk registry with a real Toronto-wide chunk fetcher or tiled source.
- Add parcel boundaries and parcel-aware analysis points.
- Add tree modeling, including leaf-on and leaf-off seasonal behavior.
- Generate shareable PDF Sun Reports for clients and internal teams.
- Add a zoning and future-shadow layer for development context.
