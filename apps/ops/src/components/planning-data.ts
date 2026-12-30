import places from 'virtual:accra-planning/places';
import roads from 'virtual:accra-planning/roads';

async function readIndex(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok || !response.body) throw new Error('Map data unavailable.');
  const bytes = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(bytes).json();
}

export const loadPlaceIndex = () => readIndex(places);
export const loadRoadIndex = () => readIndex(roads);
