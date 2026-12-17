// Association rule mining (Apriori) for waste generation in Nablus, and two
// new waste areas inside the city chosen with the mined rules.
//
// Data used (all real project layers):
// - data/pop_grid.json: PCBS 2026 population distributed over 100 m cells.
// - data/allocated_sites.json: planned bin sites with population and kg/day.
// - data/structural_plan.json: approved land-use zones from GeoMOLG (MoLG).
// - data/drive-graph.json: city road nodes from OpenStreetMap.
// - data/streets.json: street names from OpenStreetMap.
import { readFileSync } from 'node:fs';

const load = (name) => JSON.parse(readFileSync(new URL('./data/' + name + '.json', import.meta.url), 'utf8'));
const round = (value, digits = 1) => Number(value.toFixed(digits));

const popGrid = load('pop_grid').features;
const siteFeatures = load('allocated_sites').features;
const planFeatures = load('structural_plan').features;
const boundary = load('boundary').features[0].geometry;
const roadNodes = Object.entries(load('drive-graph').nodes);
const streetList = load('streets').streets;
const planSource = (() => {
  try {
    const doc = load('structural_plan');
    return { source: doc.source, retrieved: doc.retrieved };
  } catch { return { source: 'GeoMOLG', retrieved: null }; }
})();

// Existing disposal places of the project. The new areas stay away from them.
const EXISTING = [
  { name: 'محطة الصيرفي', point: [35.30566, 32.23814] },
  { name: 'مكب زهرة الفنجان', point: [35.207831, 32.379858] },
];

// kg/day per person, taken from the project bin sites (1.4 x 0.947 x 1.15).
const kgFactor = (() => {
  const pop = siteFeatures.reduce((sum, f) => sum + (f.properties.pop || 0), 0);
  const kg = siteFeatures.reduce((sum, f) => sum + (f.properties.kg_day || 0), 0);
  return pop ? kg / pop : 1.5244;
})();

const METRE_LAT = 111320;
const metreLon = (lat) => METRE_LAT * Math.cos(lat * Math.PI / 180);
function distance(a, b) {
  return Math.hypot((b[0] - a[0]) * metreLon(b[1]), (b[1] - a[1]) * METRE_LAT);
}

const boundaryRings = boundary.type === 'Polygon' ? boundary.coordinates : boundary.coordinates.flat();
function insideBoundary(lon, lat) {
  let inside = false;
  for (const ring of boundaryRings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
function ringContains(ring, lon, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function pointInGeometry(geometry, lon, lat) {
  const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
  let inside = false;
  for (const ring of rings) if (ringContains(ring, lon, lat)) inside = !inside;
  return inside;
}

// Land-use classes grouped from the Arabic GeoMOLG names.
function landGroup(name) {
  if (/اراضي دولة/.test(name)) return 'أراضي دولة';
  if (/صناع|حرفي|محاجر/.test(name)) return 'صناعي وحرفي';
  if (/مباني عامة|سفارات|محطة تنقية|مواقف/.test(name)) return 'مباني عامة وخدمات';
  if (/تجاري/.test(name)) return 'تجاري';
  if (/سكن|البلدة القديمة|مخيمات/.test(name)) return 'سكني';
  if (/زراع|خضراء|حديقة|حرم|واد/.test(name)) return 'زراعي ومفتوح';
  if (/شارع/.test(name)) return 'شوارع';
  return 'أخرى';
}

// Structural plan zones with bounding boxes, so point lookup stays fast.
const zones = planFeatures.map((f) => {
  const rings = f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of rings[0]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { name: f.properties.land_use || 'غير محدد', geometry: f.geometry, box: [x0, y0, x1, y1] };
});
function zoneAt(lon, lat) {
  for (const zone of zones) {
    const [x0, y0, x1, y1] = zone.box;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    if (pointInGeometry(zone.geometry, lon, lat)) return zone;
  }
  return null;
}

// Street nodes for naming the chosen place after the nearest real street.
const streetNodes = streetList.map((street) => ({
  name: street.name,
  points: street.nodes.map((id) => {
    const node = roadNodes.find(([key]) => key === String(id));
    return node ? node[1] : null;
  }).filter(Boolean),
}));
function nearestStreet(point) {
  let best = null, bestMetres = Infinity;
  for (const street of streetNodes) {
    for (const at of street.points) {
      const value = distance(point, at);
      if (value < bestMetres) { bestMetres = value; best = street.name; }
    }
  }
  return best;
}

function quantile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index), high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}

function nearestNode(point) {
  let best = null, bestMetres = Infinity;
  for (const [id, at] of roadNodes) {
    const value = distance(point, at);
    if (value < bestMetres) { bestMetres = value; best = id; }
  }
  return { id: best, metres: bestMetres };
}

// Grid cells that hold buildings and people. Each cell gets its real attributes.
const rawCells = popGrid.map((f) => {
  const ring = f.geometry.coordinates[0].slice(0, -1);
  const lon = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const lat = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const pop = f.properties.pop || 0;
  const bldgArea = f.properties.bldg_area || 0;
  const zone = zoneAt(lon, lat);
  const road = nearestNode([lon, lat]);
  const siteMetres = siteFeatures.reduce((best, site) => {
    const value = distance([lon, lat], site.geometry.coordinates);
    return value < best ? value : best;
  }, Infinity);
  return {
    id: f.properties.cell_id,
    center: [lon, lat],
    geometry: f.geometry,
    pop,
    bldgArea,
    kgDay: pop * kgFactor,
    density: bldgArea > 0 ? pop / bldgArea : 0,
    landUse: zone?.name ?? 'غير محدد',
    group: landGroup(zone?.name ?? ''),
    roadNode: road.id,
    roadMetres: road.metres,
    siteMetres,
    inBoundary: insideBoundary(lon, lat),
  };
});
const populated = rawCells.filter((cell) => cell.pop > 0 && cell.inBoundary);

const kgHigh = quantile(populated.map((c) => c.kgDay), 0.75);
const kgLow = quantile(populated.map((c) => c.kgDay), 0.25);
const CITY_CENTER = [35.254, 32.221];

// Items: waste level, land use, road access, container access and city zone.
function itemsOf(cell) {
  const items = [];
  items.push(cell.kgDay >= kgHigh ? 'نفايات عالية' : cell.kgDay >= kgLow ? 'نفايات متوسطة' : 'نفايات منخفضة');
  items.push('استخدام:' + cell.group);
  items.push(cell.roadMetres <= 60 ? 'ملاصق لطريق' : cell.roadMetres <= 150 ? 'طريق قريب' : 'بعيد عن الطريق');
  items.push(cell.siteMetres <= 80 ? 'حاويات ملاصقة' : cell.siteMetres <= 200 ? 'حاويات قريبة' : 'بعيد عن الحاويات');
  items.push(distance(cell.center, CITY_CENTER) <= 1500 ? 'مركز المدينة' : 'أطراف المدينة');
  return items;
}

// Apriori: frequent itemsets of up to 3 items, then rules with confidence and lift.
const MIN_SUPPORT = 0.015, MIN_CONFIDENCE = 0.45, MIN_LIFT = 1.2, MAX_ITEMS = 3;

function apriori(transactions, minSupport = MIN_SUPPORT, maxSize = MAX_ITEMS) {
  const total = transactions.length;
  const minCount = Math.ceil(minSupport * total);
  const rows = transactions.map((items) => new Set(items));
  const key = (items) => [...items].sort().join(' | ');
  const supportOf = (items) => {
    let count = 0;
    for (const row of rows) if (items.every((item) => row.has(item))) count++;
    return count;
  };
  const counts = new Map();
  const singletons = new Map();
  for (const row of rows) for (const item of row) singletons.set(item, (singletons.get(item) || 0) + 1);
  let level = [...singletons].filter(([, count]) => count >= minCount)
    .map(([item, count]) => ({ items: [item], count }));
  const frequent = new Map(level.map((entry) => [key(entry.items), entry.count]));
  const levels = [level];
  for (let size = 2; size <= maxSize && level.length; size++) {
    const candidates = new Map();
    for (let i = 0; i < level.length; i++) {
      for (let j = i + 1; j < level.length; j++) {
        const left = level[i].items, right = level[j].items;
        if (!left.slice(0, size - 2).every((item, at) => item === right[at])) continue;
        const union = [...new Set([...left, ...right])];
        if (union.length !== size) continue;
        // Every subset must be frequent.
        let ok = true;
        for (let drop = 0; drop < size && ok; drop++) {
          const subset = union.filter((_, at) => at !== drop);
          if (!frequent.has(key(subset))) ok = false;
        }
        if (ok) candidates.set(key(union), union);
      }
    }
    const next = [];
    for (const items of candidates.values()) {
      const count = supportOf(items);
      if (count >= minCount) {
        next.push({ items, count });
        frequent.set(key(items), count);
      }
    }
    level = next;
    if (level.length) levels.push(level);
  }
  const rules = [];
  const seen = new Set();
  for (const entry of levels.slice(1).flat()) {
    const items = entry.items;
    const total2 = 1 << items.length;
    for (let mask = 1; mask < total2 - 1; mask++) {
      const antecedent = items.filter((_, at) => mask & (1 << at));
      const consequent = items.filter((_, at) => !(mask & (1 << at)));
      const aCount = frequent.get(key(antecedent));
      const bCount = frequent.get(key(consequent));
      if (!aCount || !bCount) continue;
      const confidence = entry.count / aCount;
      const lift = confidence / (bCount / total);
      if (confidence < MIN_CONFIDENCE || lift < MIN_LIFT) continue;
      const id = key(antecedent) + '=>' + key(consequent);
      if (seen.has(id)) continue;
      seen.add(id);
      rules.push({
        antecedent,
        consequent,
        supportCount: entry.count,
        support: round(entry.count / total, 3),
        supportPercent: round(entry.count / total * 100, 1),
        confidence: round(confidence, 3),
        confidencePercent: round(confidence * 100, 1),
        lift: round(lift, 2),
      });
    }
  }
  return {
    items: singletons.size,
    levels: levels.map((entries) => entries.length),
    frequentItemsets: frequent.size,
    rules: rules.sort((a, b) => b.lift * b.confidence - a.lift * a.confidence),
  };
}

const transactions = populated.map(itemsOf);
const mining = apriori(transactions);
const highWasteRules = mining.rules.filter((rule) => rule.consequent.includes('نفايات عالية'));
const useRules = highWasteRules.length
  ? highWasteRules
  : mining.rules.filter((rule) => rule.consequent.includes('نفايات عالية'));
const antecedents = useRules.map((rule) => rule.antecedent);
const hotCells = populated.filter((cell) => {
  if (!antecedents.length) return cell.kgDay >= kgHigh;
  const items = itemsOf(cell);
  return antecedents.some((antecedent) => antecedent.every((item) => items.includes(item)));
}).map((cell) => ({ ...cell, hotspot: true }));

// Allowed open land for a new waste area: state land, industry and commercial
// zones. No housing, parks, farmland, cemeteries, old city or streets.
const LAND_BONUS = [
  [/اراضي دولة/, 1.35],
  [/صناع|حرفي|محاجر/, 1.25],
  [/مباني عامة/, 0.9],
  [/تجاري/, 1.0],
];
const landScore = (name) => LAND_BONUS.find(([pattern]) => pattern.test(name))?.[1] ?? 0;
const SERVICE_RADIUS = 700;
const PLANNING_RADIUS = 150;

const scored = rawCells.filter((cell) => {
  if (!cell.inBoundary) return false;
  if (!landScore(cell.landUse)) return false;
  if (cell.roadMetres > 300) return false;
  if (cell.pop > 80) return false;
  return EXISTING.every((place) => distance(cell.center, place.point) >= 800);
}).map((cell) => {
  let servedPop = 0, servedKg = 0, hotspots = 0;
  let demand = 0;
  for (const other of populated) {
    const d = distance(cell.center, other.center);
    if (d > SERVICE_RADIUS) continue;
    const weight = 1 - d / SERVICE_RADIUS;
    servedPop += other.pop * weight;
    servedKg += other.kgDay * weight;
    demand += other.kgDay * weight;
  }
  for (const other of hotCells) {
    if (distance(cell.center, other.center) <= SERVICE_RADIUS) hotspots += 1;
  }
  const roadScore = 1 / (1 + cell.roadMetres / 200);
  const popPenalty = 1 - Math.min(1, cell.pop / 300) * 0.7;
  const score = demand * roadScore * landScore(cell.landUse) * popPenalty;
  return { ...cell, servedPop, servedKg, hotspots, score };
}).sort((a, b) => b.score - a.score);

// Two areas at least 1.2 km apart inside Nablus. If the first pick leaves no
// second candidate that far, the gap drops to 800 m, then to 400 m.
let chosen = [];
let gapUsed = null;
for (const gap of [1200, 800, 400]) {
  chosen = [];
  for (const cell of scored) {
    if (chosen.every((other) => distance(cell.center, other.center) >= gap)) chosen.push(cell);
    if (chosen.length === 2) break;
  }
  if (chosen.length === 2) { gapUsed = gap; break; }
}

const center = CITY_CENTER;
const compass = ['الشرق', 'الشمال الشرقي', 'الشمال', 'الشمال الغربي', 'الغرب', 'الجنوب الغربي', 'الجنوب', 'الجنوب الشرقي'];
function direction(lon, lat) {
  const dx = (lon - center[0]) * metreLon(lat);
  const dy = (lat - center[1]) * METRE_LAT;
  const angle = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
  return compass[Math.round(angle / 45) % 8];
}

// A planning outline of radius 150 m around the chosen cell, kept inside Nablus.
function planningOutline(centerPoint) {
  const steps = 36;
  for (let radius = PLANNING_RADIUS; radius >= 50; radius -= 10) {
    const ring = [];
    let ok = true;
    for (let i = 0; i <= steps; i++) {
      const angle = i / steps * 2 * Math.PI;
      const lon = centerPoint[0] + Math.cos(angle) * radius / metreLon(centerPoint[1]);
      const lat = centerPoint[1] + Math.sin(angle) * radius / METRE_LAT;
      if (!insideBoundary(lon, lat)) { ok = false; break; }
      ring.push([round(lon, 6), round(lat, 6)]);
    }
    if (ok) return { type: 'Polygon', coordinates: [ring] };
  }
  const fallback = [...Array(37)].map((_, i) => {
    const angle = i / 36 * 2 * Math.PI;
    const radius = 40;
    return [
      round(centerPoint[0] + Math.cos(angle) * radius / metreLon(centerPoint[1]), 6),
      round(centerPoint[1] + Math.sin(angle) * radius / METRE_LAT, 6),
    ];
  });
  return { type: 'Polygon', coordinates: [fallback] };
}

const areas = chosen.map((cell, index) => {
  const street = nearestStreet(cell.center);
  const streetLabel = street ? (/^شارع/.test(street) ? street : 'شارع ' + street) : null;
  const directionLabel = direction(cell.center[0], cell.center[1]);
  const nearestExisting = EXISTING
    .map((place) => ({ name: place.name, metres: Math.round(distance(cell.center, place.point)) }))
    .sort((a, b) => a.metres - b.metres)[0];
  const cellPop = cell.pop;
  const cellKg = cell.kgDay;
  const nearHotspots = hotCells.filter((other) => distance(cell.center, other.center) <= SERVICE_RADIUS);
  const hotspotRuleCount = useRules.map((rule) => ({
    rule,
    cells: nearHotspots.filter((other) => {
      const items = itemsOf(other);
      return rule.antecedent.every((item) => items.includes(item));
    }).length,
  })).filter((entry) => entry.cells > 0)
    .sort((a, b) => b.cells - a.cells || b.rule.lift - a.rule.lift)
    .slice(0, 3)
    .map((entry) => entry.rule.antecedent.join(' + ') + ' ← ' + entry.rule.consequent.join(' + '));
  return {
    id: index + 1,
    name: 'منطقة النفايات الجديدة ' + (index + 1) + ' — ' + directionLabel +
      (streetLabel ? '، قرب ' + streetLabel : ''),
    center: [round(cell.center[0], 6), round(cell.center[1], 6)],
    polygon: planningOutline(cell.center),
    cell: cell.geometry,
    cellId: cell.id,
    landUse: cell.landUse,
    landGroup: cell.group,
    planningRadiusM: PLANNING_RADIUS,
    serviceRadiusM: SERVICE_RADIUS,
    roadNode: cell.roadNode,
    roadMetres: Math.round(cell.roadMetres),
    street: street ?? null,
    nearestExisting,
    ownPopulation: Math.round(cellPop),
    ownWasteKgDay: round(cellKg),
    servedPopulation: Math.round(cell.servedPop),
    servedWasteKgDay: round(cell.servedKg),
    hotspotCells: cell.hotspots,
    score: round(cell.score),
    matchedRules: hotspotRuleCount,
  };
});

let cache = null;
export function newGarbageAreas() {
  if (cache) return cache;
  const totalKg = populated.reduce((sum, cell) => sum + cell.kgDay, 0);
  cache = {
    method: 'Apriori association rule mining on 100 m population-grid cells',
    source: {
      population: 'data/pop_grid.json (PCBS 2026 population distributed over 100 m cells)',
      binSites: 'data/allocated_sites.json (planned bin sites)',
      landUse: 'data/structural_plan.json (' + planSource.source + ', retrieved ' + planSource.retrieved + ')',
      roads: 'data/drive-graph.json and data/streets.json (OpenStreetMap)',
      kgPerPersonPerDay: round(kgFactor, 4),
    },
    parameters: {
      cellSizeM: 100,
      minSupport: MIN_SUPPORT,
      minConfidence: MIN_CONFIDENCE,
      minLift: MIN_LIFT,
      maxItemsetSize: MAX_ITEMS,
      serviceRadiusM: SERVICE_RADIUS,
      planningRadiusM: PLANNING_RADIUS,
      minDistanceFromExistingM: 800,
      minGapBetweenAreasM: gapUsed,
      distanceBetweenAreasM: chosen.length === 2 ? Math.round(distance(chosen[0].center, chosen[1].center)) : null,
    },
    transactions: populated.length,
    items: mining.items,
    frequentItemsets: mining.frequentItemsets,
    ruleCount: mining.rules.length,
    rules: [...mining.rules]
      .filter((rule) => !rule.consequent.includes('نفايات منخفضة'))
      .sort((a, b) => {
        const aHigh = a.consequent.includes('نفايات عالية') ? 1 : 0;
        const bHigh = b.consequent.includes('نفايات عالية') ? 1 : 0;
        return bHigh - aHigh || b.lift * b.confidence - a.lift * a.confidence;
      })
      .slice(0, 12),
    hotspots: {
      cells: hotCells.length,
      population: Math.round(hotCells.reduce((sum, cell) => sum + cell.pop, 0)),
      wasteKgDay: round(hotCells.reduce((sum, cell) => sum + cell.kgDay, 0)),
      shareOfCityWastePercent: round(hotCells.reduce((sum, cell) => sum + cell.kgDay, 0) / totalKg * 100),
      rule: useRules.length ? 'cells that match mined high-waste rules' : 'top 25% waste cells (fallback)',
    },
    existing: EXISTING,
    areas,
  };
  return cache;
}
