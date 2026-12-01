import { useMemo, useRef, useState } from 'react';
import { RouteDraftNotice } from './RouteDraftNotice';
import { readStopImport, stopImportHeader } from './route-stop-import';

export function RouteStopImport({
  route,
  stops,
  close,
  replace,
}: {
  route: string;
  stops: { id: string; name: string }[] | null;
  close: () => void;
  replace: (ids: string[]) => void;
}) {
  const [step, setStep] = useState<'choose' | 'template' | 'review' | 'done'>('choose');
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [readError, setReadError] = useState('');
  const readNumber = useRef(0);
  const [receipt, setReceipt] = useState<ReturnType<typeof readStopImport> | null>(null);
  const preview = useMemo(() => {
    if (!file || !stops) return null;
    try {
      return { data: readStopImport(file.csv, stops) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Unable to read CSV.' };
    }
  }, [file, stops]);
  const data = receipt ?? preview?.data;
  const error = readError || preview?.error || (!stops ? 'Stop catalog unavailable.' : '');
  async function read(input: File | undefined) {
    const generation = ++readNumber.current;
    setFile(null);
    setReadError('');
    if (!input) return;
    if (input.size > 1024 * 1024) {
      setReadError('Choose a CSV file of 1 MiB or less.');
      return;
    }
    try {
      const csv = await input.text();
      if (generation === readNumber.current) setFile({ name: input.name, csv });
    } catch {
      if (generation === readNumber.current) setReadError('Could not read the selected file.');
    }
  }
  const back = () => setStep('choose');
  const template = (
    <a
      download="route-stops.csv"
      href={'data:text/csv;charset=utf-8,' + encodeURIComponent(stopImportHeader + '\r\n')}
    >
      Download CSV template
    </a>
  );
  const choose = step === 'choose',
    reviewing = step === 'review',
    format = step === 'template';
  const skipped = data?.skipped ?? [];
  const rows = (items: string[], label: string) =>
    items.length > 0 ? (
      <details>
        <summary>
          {items.length} {items.length === 1 ? label.slice(0, -1) : label}
        </summary>
        <ol>
          {items.map((text, index) => (
            <li key={index}>{text}</li>
          ))}
        </ol>
      </details>
    ) : (
      '0 ' + label
    );
  return (
    <RouteDraftNotice
      title={
        choose
          ? 'Choose an import file'
          : format
            ? 'Route-stop import template'
            : reviewing
              ? 'Replace draft stops?'
              : 'Stops imported'
      }
      context={route + ' · Draft workflow'}
      closeLabel="Close stop import"
      close={close}
      fields={
        choose
          ? [
              [
                'File',
                <input
                  aria-label="Route stops CSV"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void read(e.target.files?.[0])}
                />,
              ],
              [
                'Contents',
                error ||
                  (data ? (
                    <>
                      {file?.name} · {data.total} {data.total === 1 ? 'row' : 'rows'} ·{' '}
                      {data.valid.length} valid · {skipped.length} skipped
                      {data.valid.length === 0 &&
                        skipped.length > 0 &&
                        rows(skipped, 'skipped rows')}
                    </>
                  ) : (
                    'Choose a CSV to measure its contents.'
                  )),
              ],
              [
                'Format',
                <button type="button" onClick={() => setStep('template')}>
                  View CSV template
                </button>,
              ],
            ]
          : format
            ? [
                ['Columns', stopImportHeader],
                [
                  'Stop names',
                  'Use active catalog names in travel order. Repeat a name for a return visit.',
                ],
                ['Download', 'CSV header · 2 columns'],
              ]
            : reviewing
              ? [
                  [
                    'Valid rows',
                    data
                      ? rows(
                          data.valid.map((row) => row.name),
                          'ordered stops',
                        )
                      : '—',
                  ],
                  ['Skipped rows', data ? rows(skipped, 'skipped rows') : '—'],
                  ['Effect', 'Replace draft stops and clear the previous path and leg reviews.'],
                ]
              : [
                  [
                    'Imported',
                    data?.valid.length +
                      (data?.valid.length === 1 ? ' ordered stop' : ' ordered stops'),
                  ],
                  ['Skipped', rows(skipped, 'skipped rows')],
                  ['State', 'Unpublished draft · review each route leg'],
                ]
      }
      guidance={
        choose
          ? 'Select a local file to review before changing the draft.'
          : format
            ? 'Sequence numbers must increase. Timing and dwell are managed outside the stop sequence.'
            : reviewing
              ? error || 'Expand the counts to check the stop names and skipped rows.'
              : 'The updated sequence is ready to review in the draft editor.'
      }
      actions={
        choose ? (
          <>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="button" disabled={!data?.valid.length} onClick={() => setStep('review')}>
              Review file
            </button>
          </>
        ) : format ? (
          <>
            <button type="button" onClick={back}>
              Back to import
            </button>
            {template}
          </>
        ) : reviewing ? (
          <>
            <button type="button" onClick={back}>
              Back
            </button>
            <button
              type="button"
              disabled={!data?.valid.length}
              onClick={() => {
                if (data?.valid.length) {
                  replace(data.valid.map((row) => row.id));
                  setReceipt(data);
                  setStep('done');
                }
              }}
            >
              Import {data?.valid.length ?? '—'} valid {data?.valid.length === 1 ? 'stop' : 'stops'}
            </button>
          </>
        ) : (
          <button type="button" onClick={close}>
            Return to draft
          </button>
        )
      }
    />
  );
}
