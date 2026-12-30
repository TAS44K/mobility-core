import { accraTiles } from './accra-tiles';

// A street label can span several lines. Use a point *on* the longest piece, never
// the centre of its bounding box, which can be well off a curved road.
function onStreet(lines: number[][][]) {
  let longest = 0;
  let point: number[] | undefined;
  for (const line of lines) {
    const cumulative = [0];
    let length = 0;
    for (let i = 1; i < line.length; i++) {
      length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
      cumulative.push(length);
    }
    if (length <= longest) continue;
    longest = length;
    const j = cumulative.findIndex((d) => d >= length / 2);
    const part = (length / 2 - cumulative[j - 1]) / (cumulative[j] - cumulative[j - 1]);
    point = line[j - 1].map((v, k) => v + (line[j][k] - v) * part);
  }
  return point;
}

/** Named features from the same Greater Accra archive as the Ops reference map.
 * Keep building numbers independent. Their layer has no verified street link.
 */
export async function buildPlaceIndex() {
  type Row = [
    name: string,
    kind: string,
    latE6: number,
    lonE6: number,
    near: string,
    alias?: string,
  ];
  const rows: Row[] = [];
  const areas: Row[] = [];
  const seen = new Set<string>();
  for await (const { tile, x, y, z } of accraTiles()) {
    for (const source of [
      'place',
      'poi',
      'aerodrome_label',
      'transportation_name',
      'housenumber',
      'park',
    ]) {
      const layer = tile.layers[source];
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const p = feature.properties;
        const name = String(p.name || p.name_en || p.housenumber || p.ref || '').trim();
        if (!name) continue;
        const road = source === 'transportation_name';
        // Neighbouring tiles repeat features in their margins. Keep different stops
        // with the same name on opposite sides of a road.
        const id = source + '/' + feature.id;
        if (!road && feature.id !== undefined && seen.has(id)) continue;
        const geometry = feature.toGeoJSON(x, y, z).geometry;
        const point =
          geometry.type === 'Point'
            ? geometry.coordinates
            : road && geometry.type === 'LineString'
              ? onStreet([geometry.coordinates])
              : road && geometry.type === 'MultiLineString'
                ? onStreet(geometry.coordinates)
                : undefined;
        if (!point) continue;
        const [lon, lat] = point;
        if (lon < -0.65 || lon > 0.25 || lat < 5.35 || lat > 6.05) continue;
        seen.add(id);
        const kind = road
          ? 'street'
          : source === 'aerodrome_label'
            ? 'airport'
            : source === 'housenumber'
              ? 'address label'
              : String(p.subclass || p.class || source).replaceAll('_', ' ');
        // A plain house number alone cannot identify an address.
        if (source === 'housenumber' && (!/\d/.test(name) || /^\d+$/.test(name))) continue;
        const row: Row = [name, kind, Math.round(lat * 1e6), Math.round(lon * 1e6), ''];
        if (source === 'place') areas.push(row);
        if (p.iata === 'ACC') row.push('Kotoka International Airport ACC');
        else if (name === 'Black Star Square') row.push('Independence Square');
        else if (p.ref && p.ref !== name) row.push(String(p.ref));
        rows.push(row);
      }
    }
  }
  // Nearby locality names help distinguish repeated street and stop names.
  // They are hints only, never administrative boundaries or postal addresses.
  for (const row of rows) {
    let nearest = 30000 ** 2;
    for (const area of areas) {
      const distance = (row[2] - area[2]) ** 2 + (row[3] - area[3]) ** 2;
      if (distance < nearest) {
        nearest = distance;
        row[4] = row[0] === area[0] ? '' : area[0];
      }
    }
  }
  return rows;
}
