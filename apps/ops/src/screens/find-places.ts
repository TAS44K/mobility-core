import { loadPlaceIndex } from '../components/planning-data';

export type PlaceMatch = { name: string; detail: string; latitude: number; longitude: number };
type Row = [name: string, kind: string, latE6: number, lonE6: number, near: string, alias?: string];

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\brd\b/g, 'road')
    .replace(/\bst\b/g, 'street')
    .replace(/\bave\b/g, 'avenue');
}

function prepare(row: Row) {
  const key = normalize(row[0]);
  const alias = normalize(row[5] ?? '');
  const area = normalize(row[4]);
  return { row, key, alias, text: ' ' + key + ' ' + alias, area: ' ' + area };
}
type Candidate = ReturnType<typeof prepare>;
let index: Promise<Candidate[]> | undefined;

function candidates() {
  // Decode and normalise just once, only after the operator starts searching.
  return (index ??= loadPlaceIndex()
    .then((data) => (data as Row[]).map(prepare))
    .catch((error) => {
      index = undefined;
      throw error;
    }));
}

function rank(item: Candidate, query: string, terms: string[]) {
  if (item.row[1] === 'address label') return item.key === query ? 100 : 0;
  if (item.key === query || item.alias === query) return 90;
  if (item.row[1] === 'airport' && (query === 'airport' || query === 'acc')) return 90;
  if (item.key + item.area === query) return 85;
  if (item.key.startsWith(query)) return 75;
  if (item.text.includes(' ' + query)) return 65;
  let score = 0;
  for (const term of terms) {
    if (item.text.includes(term)) score += 1;
    else if (!item.area.includes(term)) return 0;
  }
  return score ? 40 + score : 0;
}

/** Search locally. Do not send staff-entered addresses to an external geocoder. */
export async function findPlaces(input: string): Promise<PlaceMatch[]> {
  const query = normalize(input.replace(/,\s*ghana\s*$/i, '')).replace(/ (?:greater )?accra$/, '');
  if (query.length < 2) return [];
  const terms = query.split(' ').map((word) => ' ' + word);
  const street = query
    .replace(/^(?:(?:house|h) )?(?:no )?\d+[a-z]? /, '')
    .replace(/ \d+[a-z]?$/, '');
  const streetTerms = street.split(' ').map((word) => ' ' + word);
  const matches: { item: Candidate; score: number; approximate: boolean }[] = [];
  for (const item of await candidates()) {
    let score = rank(item, query, terms);
    const approximate =
      !score && item.row[1] === 'street' && street !== query && street.length >= 3;
    if (approximate) score = rank(item, street, streetTerms) / 3;
    if (!score) continue;
    if (
      ['city', 'suburb', 'town', 'airport', 'mall', 'university', 'hospital'].includes(item.row[1])
    )
      score += 2;
    else if (item.row[1] === 'bus stop' || item.row[1] === 'bus station') score += 1;
    matches.push({ item, score, approximate });
  }
  // Without a district in the query, ties favour central Accra over the edge of the map.
  const distance = ({ row }: Candidate) => (row[2] - 5603700) ** 2 + (row[3] + 187000) ** 2;
  matches.sort(
    (a, b) =>
      b.score - a.score ||
      a.item.key.length - b.item.key.length ||
      distance(a.item) - distance(b.item),
  );
  const results: PlaceMatch[] = [];
  for (const { item, approximate } of matches) {
    const [name, kind, lat, lon, area] = item.row;
    const latitude = lat / 1e6,
      longitude = lon / 1e6;
    const same = results.filter((place) => normalize(place.name) === item.key);
    if (
      same.length >= 3 ||
      same.some(
        (place) =>
          Math.hypot(place.longitude - longitude, place.latitude - latitude) <
          (kind === 'street' ? 0.008 : 0.0001),
      )
    )
      continue;
    const label = approximate
      ? 'Street only · Number unverified'
      : kind === 'street'
        ? 'Approximate street location'
        : kind[0].toUpperCase() + kind.slice(1);
    const detail = area ? label + ' · Near ' + area : label;
    results.push({ name, detail, latitude, longitude });
    if (results.length === 6) break;
  }
  for (const place of results) {
    if (results.some((other) => other !== place && other.name === place.name)) {
      place.detail += ' · ' + place.latitude.toFixed(5) + ', ' + place.longitude.toFixed(5);
    }
  }
  return results;
}
