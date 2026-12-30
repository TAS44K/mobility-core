import { expect, it, vi } from 'vitest';
import { findPlaces } from './find-places';

vi.mock('../components/planning-data', () => ({
  loadPlaceIndex: vi.fn(async () => [
    ['Oxford Street Mall', 'mall', 5550019, -181001, 'Osu'],
    ['Oxford Street', 'street', 5550100, -181030, 'Osu'],
    [
      'Accra International Airport',
      'airport',
      5600000,
      -168000,
      'Airport City',
      'Kotoka International Airport ACC',
    ],
    ['37 Military Hospital', 'hospital', 5586900, -185050, 'Kanda'],
    ['University of Ghana', 'university', 5651000, -187031, 'Legon'],
    ['FB-0001-0009', 'address label', 5684444, -156000, 'Fixture'],
    ['Market', 'bus stop', 5600100, -184100, 'Example'],
    ['Market', 'bus stop', 5600100, -184100, 'Example'],
    ['Market', 'bus stop', 5600900, -184000, 'Example'],
    ...Array.from({ length: 9 }, (_, i) => [
      'Market ' + i,
      'school',
      5655000 + i * 1000,
      -134555,
      'Example',
    ]),
  ]),
}));

it('resolves landmarks, aliases and numeric names to their mapped point', async () => {
  expect((await findPlaces('Kotoka Airport'))[0]).toMatchObject({
    name: 'Accra International Airport',
    latitude: 5.6,
    longitude: -0.168,
  });
  expect((await findPlaces('37 military hospital'))[0].name).toBe('37 Military Hospital');
  expect((await findPlaces('University of Ghana'))[0].name).toBe('University of Ghana');
});

it('ranks a requested street and locality above similarly named shops', async () => {
  const [first] = await findPlaces('Oxfórd St, Osu, Accra, Ghana');
  expect(first.name).toBe('Oxford Street');
  expect(first.detail).toMatch(/approximate street location/i);
  expect((await findPlaces('Oxford Street Mall'))[0].name).toBe('Oxford Street Mall');
});

it('distinguishes complete mapped address codes from unverified house numbers', async () => {
  expect((await findPlaces('fb 0001 0009'))[0]).toMatchObject({
    name: 'FB-0001-0009',
    latitude: 5.684444,
    longitude: -0.156,
  });
  expect(await findPlaces('FB-0001')).toEqual([]);
  const [street] = await findPlaces('12 Oxford Street, Osu');
  expect(street.name).toBe('Oxford Street');
  expect(street.detail).toContain('Number unverified');
  expect(await findPlaces('12 Unknown Zebra Avenue')).toEqual([]);
});

it('removes duplicates, keeps distinct stops identifiable and caps suggestions', async () => {
  const results = await findPlaces('market');
  expect(results).toHaveLength(6);
  expect(results.filter((place) => place.name === 'Market')).toHaveLength(2);
  expect(results[0].detail).not.toBe(results[1].detail);
  expect(await findPlaces('  ?  ')).toEqual([]);
});

it('shares loading across searches and retries after a failed download', async () => {
  vi.resetModules();
  const { findPlaces: search } = await import('./find-places');
  const { loadPlaceIndex: load } = await import('../components/planning-data');
  vi.mocked(load).mockClear().mockRejectedValueOnce(new Error('unavailable'));
  await expect(search('Oxford')).rejects.toThrow('unavailable');
  const [one, two] = await Promise.all([search('Oxford'), search('market')]);
  expect(one.length).toBeGreaterThan(0);
  expect(two.length).toBeGreaterThan(0);
  expect(load).toHaveBeenCalledTimes(2);
});
