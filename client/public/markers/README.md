# AR Treasure Hunt — Test Marker Assets & MindAR Targets

These assets are **development test markers** for Stage 11.4 MindAR image tracking integration.

## Marker Inventory & Target Index Mapping

| Identifier | Theme / Name | Reference Image | Individual `.mind` (`targetIndex: 0`) | Combined Bundle Index (`test-markers.mind`) |
|---|---|---|---|---|
| `M001` | Canopy Compass & Owl Crest | `/markers/images/M001_canopy_owl.png` | `/markers/targets/M001.mind` | `0` |
| `M002` | Alpine Stag & Contour Crest | `/markers/images/M002_alpine_stag.png` | `/markers/targets/M002.mind` | `1` |
| `M003` | Reef Nautilus & Tidal Astrolabe | `/markers/images/M003_reef_nautilus.png` | `/markers/targets/M003.mind` | `2` |

The machine-readable index mapping is saved in `client/public/markers/targets/target-mapping.json`.

## How `Marker` Records Reference These Files

- `referenceImagePath`: e.g. `/markers/images/M001_canopy_owl.png`
- `mindTargetPath`: e.g. `/markers/targets/M001.mind` (each individual `.mind` file has `targetIndex: 0`, which matches `MarkerScanner.jsx` directly)

## Adding Additional Markers Later

1. Add a new marker entry (unique high-contrast asymmetric artwork, `768x768` PNG or larger) in `client/scripts/generateMindTargets.mjs` (or load external PNGs into `NodeMindCompiler`).
2. Run from `client/`:
   ```bash
   node scripts/generateMindTargets.mjs
   ```
3. Verify the updated `client/public/markers/targets/target-mapping.json`, individual `<ID>.mind` files, and `test-markers.mind` output.
