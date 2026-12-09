# Nablus Waste GIS

Spatial analysis of waste bin siting, capacity and collection routes for Nablus, Palestine.
Built for a spatial data analysis course with Python, QGIS, OpenStreetMap and PCBS population data.

## What it does

1. **Bin siting**: places bins where they cover the most people within a 150 m walk on the road network (Maximal Coverage).
2. **Bin counts**: turns population into daily waste and works out how many bins each site needs from bin capacity and collection frequency.
3. **Collection routes**: orders the bin sites into truck trips of limited capacity along the road network.
4. **Planned**: landfill and incinerator site selection (multi-criteria analysis), an MCP server, and an Arabic LLM interface with RAG.

## Key results (current assumptions)

| Item | Value |
|---|---|
| Study area | 13.9 km² (OSM boundary of Nablus) |
| Population | 184,152 (PCBS, mid-2026 projection, locality 150920) |
| Buildings | 5,120 (2,747 OpenStreetMap + 2,373 Microsoft ML Buildings) |
| Grid | 1,524 cells of 100 m, 1,302 with buildings |
| Bin sites for 95% coverage | 250 |
| Waste generated | about 166 t/day (95% of residents, 1 kg per person per day) |
| Bins needed, daily collection | 881 |

Coverage as the number of bin sites grows (150 m walking distance):

| Bin sites | Population covered |
|---|---|
| 25 | 23.4% |
| 50 | 40.6% |
| 100 | 63.0% |
| 150 | 78.1% |
| 200 | 88.4% |

Total bins depend strongly on waste per person and collection frequency:

| Waste per person | Daily | Every 2 days | Every 3 days |
|---|---|---|---|
| 1.0 kg | 881 | 1,632 | 2,385 |
| 1.5 kg | 1,255 | 2,385 | 3,512 |

## Pipeline

Run the scripts in order. Every step reads and writes layers in `nablus.gpkg`, which you can open in QGIS.

| Script | What it does |
|---|---|
| `01_download_nablus.py` | Study boundary, OSM buildings and drivable road network |
| `01b_overture_buildings.py` | Fuller building footprints from Overture Maps |
| `02_population_grid.py` | Distributes the PCBS population over grid cells by building area |
| `03_select_bins.py` | Greedy Maximal Coverage on the road network |
| `04_capacity.py` | Bin sites and bin counts from waste per person and bin capacity |
| `05_route.py` | Collection trips: nearest neighbour, 2-opt, split by truck capacity |

Output layers in `nablus.gpkg`: `boundary`, `buildings_full`, `pop_grid`, `proposed_bins`, `bin_sites`, `collection_routes`, `route_stops`, `depot`.

## Setup

```bash
pip install -r requirements.txt
python 01_download_nablus.py
python 01b_overture_buildings.py
python 02_population_grid.py
python 03_select_bins.py
python 04_capacity.py
python 05_route.py
```

Data files are not in the repository. The scripts generate them. The Overture download can take several minutes.

## Methods

- **Population**: dasymetric distribution. The locality total is split over 100 m cells in proportion to building footprint area.
- **Siting**: greedy Maximal Coverage. Candidate sites are road intersections that are not on motorway, trunk or primary roads. Distance is shortest path on the road network (Dijkstra, 150 m cutoff).
- **Capacity**: each intersection goes to its nearest chosen site (multi-source Dijkstra). Bins = ceil(waste × days between collections ÷ bin capacity).
- **Routing**: shortest path distance matrix, nearest-neighbour tour improved with 2-opt, then split into trips by truck capacity. These are heuristics and do not guarantee optimal routes.

## Data sources and assumptions

- **Population**: [PCBS](https://www.pcbs.gov.ps) projected mid-year population by locality, 2026.
- **Waste per person**: 1 kg/day, the PCBS West Bank average. Nablus as a city may be higher, so the results include 1.5 kg as a sensitivity case.
- **Container use**: 94.7% of housing units use the nearest container (PCBS 2017 census, West Bank).
- **To verify with the municipality**: bin size (1,100 L assumed), waste density (200 kg/m³ assumed), truck capacity (6,000 kg assumed), collection schedule, depot location.
- No bin locations are mapped in OpenStreetMap for Nablus, so the analysis plans bins from scratch.

## Limitations

- Population is spread by building footprint area only, without floor counts, so dense apartment areas are likely under-weighted.
- The PCBS figure is for the whole locality, while the study boundary may not match the municipal boundary exactly.
- Satellite-derived footprints do not distinguish residential from commercial buildings.
- The road network is for vehicles. Stairs and footpaths are missing, so real walking distances can differ, especially on slopes.
- The 150 m coverage distance, the 95% target and the capacity parameters are assumptions and need sensitivity analysis.

## Roadmap

- [ ] Cap bins per site and re-run siting where sites exceed the cap
- [ ] Landfill and incinerator site selection (constraints and weighted overlay)
- [ ] MCP server exposing the analyses as tools
- [ ] Arabic chat interface with a map, and RAG over planning documents
- [ ] Compare results against QGIS and run a test set of Arabic questions

## Attribution

- © OpenStreetMap contributors (ODbL)
- Overture Maps Foundation, including Microsoft ML Buildings
- Palestinian Central Bureau of Statistics (PCBS)

## Author

Add your name and course details here.

## License

Add a license before making the repository public.
