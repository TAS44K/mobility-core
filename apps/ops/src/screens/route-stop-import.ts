export const stopImportHeader = 'sequence,stop_name';

function csvRecords(source: string) {
  const records: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false,
    closed = false;
  const endField = () => {
    row.push(value);
    value = '';
    closed = false;
  };
  const endRecord = () => {
    endField();
    if (row.length > 1 || row[0].trim()) records.push(row);
    row = [];
  };
  const csv = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (csv[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',') endField();
    else if (c === '\n') endRecord();
    else if (closed || (c === '"' && value)) throw new Error('Invalid CSV quoting.');
    else if (c === '"') quoted = true;
    else value += c;
  }
  if (quoted) throw new Error('Unclosed quoted CSV field.');
  endRecord();
  return records;
}

export function readStopImport(source: string, stops: readonly { id: string; name: string }[]) {
  const [header, ...records] = csvRecords(source);
  if (header?.length !== 2 || header[0].trim() !== 'sequence' || header[1].trim() !== 'stop_name')
    throw new Error(
      'Use the template columns sequence and stop_name. This import saves stop order only.',
    );
  const catalog = new Map<string, string | null>();
  for (const stop of stops) {
    const name = stop.name.trim().toLowerCase();
    catalog.set(name, catalog.has(name) ? null : stop.id);
  }
  const valid: { id: string; name: string }[] = [];
  const skipped: string[] = [];
  let previous = 0;
  for (const [index, row] of records.entries()) {
    const [rawOrder, rawName] = row;
    const order = Number(rawOrder);
    const name = rawName?.trim() ?? '';
    const id = catalog.get(name.toLowerCase());
    if (
      row.length !== 2 ||
      !/^\d+$/.test(rawOrder.trim()) ||
      !Number.isSafeInteger(order) ||
      order < 1
    ) {
      skipped.push('Row ' + (index + 2) + ' · invalid sequence or column count');
      continue;
    }
    if (order <= previous) throw new Error('Sequence numbers must increase in file order.');
    previous = order;
    if (!id)
      skipped.push(
        'Row ' +
          (index + 2) +
          ' · ' +
          (name || 'Missing name') +
          ' · ' +
          (id === null ? 'ambiguous stop name' : 'no matching active stop'),
      );
    else valid.push({ id, name });
  }
  if (valid.length > 500) throw new Error('A route can contain up to 500 stop occurrences.');
  return { valid, skipped, total: records.length };
}
