import { useDeferredValue, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { DirectoryPanel, Facts, ReadState } from '../components/WorkspaceDirectory';
import { when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';

export function FinancePlanEndings({
  selected,
  select,
  openPlan,
  back,
}: {
  selected: string;
  select: (riderId: string) => void;
  openPlan: (riderId: string) => void;
  back: () => void;
}) {
  const { session } = useAuth();
  const [input, setInput] = useState('');
  const search = useDeferredValue(input.trim());
  const [paging, setPaging] = useState<{ search: string; cursors: string[] }>({
    search: '',
    cursors: [],
  });
  const cursors = paging.search === search ? paging.cursors : [];
  const cursor = cursors.at(-1);
  const changeSearch = (value: string) => {
    setInput(value);
    setPaging({ search: value.trim(), cursors: [] });
  };
  const result = useQuery(
    async (signal) => {
      const res = await session.client.GET('/v1/ops/riders', {
        params: {
          header: opsHeaders,
          query: { ending: 'this_month', q: search || undefined, limit: 50, cursor },
        },
        signal,
      });
      if (res.error) throw new Error(res.error.error.message);
      if (
        !res.data.membershipEndMonth ||
        res.data.data.some((r) => !r.membershipId || !r.membershipEndedAt)
      )
        throw new Error('Recorded membership endings are unavailable.');
      return { ...res.data, search, cursor };
    },
    [session, search, cursor],
  );
  const data =
    !result.loading &&
    !result.error &&
    result.data?.search === search &&
    result.data.cursor === cursor &&
    input.trim() === search
      ? result.data
      : null;
  const current = data?.data.find((r) => r.id === selected) ?? data?.data[0];
  const month = data
    ? new Intl.DateTimeFormat('en-GH', {
        month: 'long',
        year: 'numeric',
        timeZone: 'Africa/Accra',
      }).format(new Date(data.membershipEndMonth + '-01T12:00:00Z'))
    : null;
  return (
    <div className="rk-two-panels">
      <DirectoryPanel
        title="Recorded membership endings"
        subtitle={month ?? 'Current month in Accra'}
      >
        <input
          type="search"
          placeholder="Find a rider or plan"
          aria-label="Find a rider or plan"
          value={input}
          onChange={(e) => changeSearch(e.target.value)}
        />
        {input && (
          <Button appearance="subtle" onClick={() => changeSearch('')}>
            Clear search
          </Button>
        )}
        <ReadState
          query={result}
          empty={
            data?.data.length === 0
              ? search
                ? 'No recorded endings match your search.'
                : 'No membership endings recorded this month.'
              : undefined
          }
        />
        <div className="rk-directory-list">
          {data?.data.map((r) => (
            <button
              type="button"
              className="rk-record"
              key={r.id}
              aria-pressed={r.id === current?.id}
              onClick={() => select(r.id)}
            >
              <b>{r.displayName}</b>
              <small>Ended {when(r.membershipEndedAt)}</small>
            </button>
          ))}
        </div>
        {(cursor || data?.page.nextCursor) && (
          <div className="rk-actions">
            <Button
              disabled={!cursor}
              onClick={() => setPaging({ search, cursors: cursors.slice(0, -1) })}
            >
              Previous
            </Button>
            <Button
              disabled={!data?.page.nextCursor}
              onClick={() => {
                if (data?.page.nextCursor)
                  setPaging({ search, cursors: [...cursors, data.page.nextCursor] });
              }}
            >
              Next
            </Button>
          </div>
        )}
      </DirectoryPanel>
      <DirectoryPanel
        title="Cancelled plans"
        subtitle="The monthly cancellation total is unavailable. These membership records have an effective end date and an unconfirmed reason."
      >
        {current && (
          <>
            <Facts
              rows={[
                ['Rider', current.displayName],
                ['Membership ID', current.membershipId],
                ['Effective end', when(current.membershipEndedAt)],
              ]}
            />
            <Button onClick={() => openPlan(current.id)}>Full record</Button>
          </>
        )}
        <Button onClick={back}>Back to accounts</Button>
      </DirectoryPanel>
    </div>
  );
}
