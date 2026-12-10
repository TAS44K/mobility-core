import { describe, expect, it } from 'vitest';
import { readStopImport, stopImportHeader } from './route-stop-import';

const catalog = [
  { id: 'one', name: 'North, "Gate A"' },
  { id: 'two', name: 'East' },
];
const parse = (rows: string) => readStopImport(stopImportHeader + '\r\n' + rows, catalog);

describe('route stop import', () => {
  it('retains repeated visits, quoted commas and escaped quote marks', () => {
    expect(
      parse('1,"North, ""Gate A"""\r\n2,east\r\n3,"North, ""Gate A"""').valid.map((row) => row.id),
    ).toEqual(['one', 'two', 'one']);
  });
  it('reports ambiguous and unmatched records individually', () => {
    const result = readStopImport(stopImportHeader + '\n1,East\n2,Unknown', [
      ...catalog,
      { id: 'three', name: ' EAST ' },
    ]);
    expect(result.valid).toHaveLength(0);
    expect(result.skipped).toEqual([
      'Row 2 · East · ambiguous stop name',
      'Row 3 · Unknown · no matching active stop',
    ]);
  });
  it('rejects unsafe ordering and malformed quotes before changing a draft', () => {
    expect(() => parse('2,East\n1,East')).toThrow(/increase/);
    expect(() => parse('1,East\n1,East')).toThrow(/increase/);
    expect(() => parse('1,"East')).toThrow(/quoted/);
    expect(() => parse('1,"East"other')).toThrow(/quoting/);
  });
  it('applies the route-version limit to occurrences including return visits', () => {
    expect(() => parse(Array.from({ length: 501 }, (_, i) => i + 1 + ',East').join('\n'))).toThrow(
      /500/,
    );
  });
});
