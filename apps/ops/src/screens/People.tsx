import { useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { when } from '../components/Page';
import {
  DirectoryPanel,
  Facts,
  Pills,
  ReadState,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
type Person = components['schemas']['OpsOperator'];
type Thread = components['schemas']['OpsConversation'];
type Message = components['schemas']['OpsMessage'];

export function People() {
  const { session, account } = useAuth();
  const [view, setView] = useState<'Inbox' | 'People'>('Inbox');
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useDirectorySearch();
  const [current, setCurrent] = useState('');
  const [person, setPerson] = useState('');
  const [compose, setCompose] = useState(false);
  const [to, setTo] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const receipt = useRef({ input: '', key: '' });
  const pending = useRef(false);
  const people = useQuery<Person[]>(
    async (signal) => {
      const list: Person[] = [];
      for await (const page of readPages<Person>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/operators', {
          params: { header: opsHeaders, query: { limit: 200, cursor } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        list.push(...page);
      return list;
    },
    [session],
  );
  const threads = useQuery<Thread[]>(
    async (signal) => {
      const list: Thread[] = [];
      for await (const page of readPages<Thread>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/conversations', {
          params: { header: opsHeaders, query: { limit: 100, cursor } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        list.push(...page);
      return list;
    },
    [session],
  );
  useAutoRefresh(threads.retry, account ? 30000 : null);
  const title = (t: Thread) =>
    t.subject ??
    t.members
      .filter((p) => p.id !== account?.id)
      .map((p) => p.displayName)
      .join(', ');
  const needle = search.trim().toLowerCase();
  const list = (threads.data ?? []).filter(
    (t) =>
      (filter !== 'Unread' || t.unread > 0) &&
      (filter !== 'Groups' || t.members.length > 2) &&
      (title(t) + ' ' + t.lastText).toLowerCase().includes(needle),
  );
  const thread = list.find((t) => t.id === current) ?? list[0];
  const peers = (people.data ?? []).filter((p) =>
    (p.displayName + ' ' + (p.email ?? '')).toLowerCase().includes(needle),
  );
  const colleague = peers.find((p) => p.id === person) ?? peers[0];
  const threadId = view === 'Inbox' && !compose ? thread?.id : undefined;
  const draftKey = compose ? 'new' : (threadId ?? '');
  const draft = drafts[draftKey] ?? '';
  const setDraft = (value: string) => setDrafts((prior) => ({ ...prior, [draftKey]: value }));
  const messages = useQuery<Message[]>(
    async (signal) => {
      if (!threadId) return [];
      const rows: Message[] = [];
      for await (const page of readPages<Message>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/conversations/{id}/messages', {
          params: { header: opsHeaders, path: { id: threadId }, query: { limit: 100, cursor } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        rows.push(...page);
      return rows.reverse();
    },
    [session, threadId],
    !!threadId,
  );
  useAutoRefresh(messages.retry, threadId ? 15000 : null);
  function changeView(next: 'Inbox' | 'People') {
    setView(next);
    setFilter('All');
    setCompose(false);
    setError('');
  }
  function start(ids: string[] = []) {
    setCompose(true);
    setView('Inbox');
    setTo(ids);
    setDrafts((prior) => ({ ...prior, new: '' }));
    setSubject('');
    setError('');
  }
  async function send() {
    if (pending.current || !draft.trim() || (!compose && !threadId) || (compose && !to.length))
      return;
    const input = JSON.stringify([compose, threadId, to, subject, draft]);
    if (receipt.current.input !== input) receipt.current = { input, key: crypto.randomUUID() };
    const header = { ...opsHeaders, 'Idempotency-Key': receipt.current.key };
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const reply = compose
        ? await session.client.POST('/v1/ops/conversations', {
            params: { header },
            body: { recipients: to, subject: to.length > 1 ? subject : undefined, text: draft },
          })
        : await session.client.POST('/v1/ops/conversations/{id}/messages', {
            params: { path: { id: threadId! }, header },
            body: { text: draft },
          });
      if (reply.error) throw Error(reply.error.error.message);
      setCurrent(reply.data.data.conversationId);
      setDraft('');
      setSearch('');
      setFilter('All');
      setCompose(false);
      threads.retry();
      messages.retry();
      receipt.current = { input: '', key: '' };
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Message could not be sent.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function markRead() {
    const last = messages.data?.at(-1);
    if (!threadId || !last) return;
    try {
      const r = await session.client.POST('/v1/ops/conversations/{id}/read', {
        params: {
          header: { ...opsHeaders, 'Idempotency-Key': crypto.randomUUID() },
          path: { id: threadId },
        },
        body: { throughMessageId: last.id },
      });
      if (r.error) throw Error(r.error.error.message);
      threads.retry();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark the conversation as read.');
    }
  }
  return (
    <main className="rk-directory-page">
      <div className="rk-two-panels rk-messages">
        <DirectoryPanel
          title="People & messages"
          actions={<Button onClick={() => start()}>New message</Button>}
        >
          <Pills
            items={['Inbox', 'People'] as const}
            selected={view}
            onSelect={changeView}
            label="Communication workspace"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={view === 'Inbox' ? 'Search conversations' : 'Search people'}
            aria-label={view === 'Inbox' ? 'Search conversations' : 'Search people'}
          />
          {view === 'Inbox' ? (
            <>
              <Pills
                items={['All', 'Unread', 'Groups']}
                selected={filter}
                onSelect={setFilter}
                label="Inbox filters"
              />
              <ReadState
                query={threads}
                empty={!list.length ? 'No conversations in this view.' : undefined}
              />
              <div className="rk-directory-list">
                {list.map((t) => (
                  <button
                    key={t.id}
                    className="rk-record"
                    aria-pressed={t.id === threadId}
                    onClick={() => {
                      setCurrent(t.id);
                      setError('');
                      setCompose(false);
                    }}
                  >
                    <b>{title(t)}</b>
                    <small>{t.lastText}</small>
                    {t.unread > 0 && <span>{t.unread} unread</span>}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <ReadState query={people} empty={!peers.length ? 'No matching people.' : undefined} />
              <div className="rk-directory-list">
                {peers.map((p) => (
                  <button
                    key={p.id}
                    className="rk-record"
                    aria-pressed={p.id === colleague?.id}
                    onClick={() => setPerson(p.id)}
                  >
                    <b>{p.displayName}</b>
                    <small>{p.email}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </DirectoryPanel>
        <DirectoryPanel
          title={
            compose
              ? 'New message'
              : view === 'People'
                ? (colleague?.displayName ?? 'Person details')
                : thread
                  ? title(thread)
                  : 'Conversation'
          }
          actions={
            !compose && view === 'Inbox' && thread && thread.unread > 0 ? (
              <Button onClick={() => void markRead()}>Mark as read</Button>
            ) : undefined
          }
        >
          {compose ? (
            <>
              <fieldset className="rk-recipients">
                <legend>Recipients</legend>
                <ReadState query={people} />
                {people.data
                  ?.filter((p) => p.id !== account?.id)
                  .map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={to.includes(p.id)}
                        onChange={(e) =>
                          setTo(e.target.checked ? [...to, p.id] : to.filter((id) => id !== p.id))
                        }
                      />
                      {p.displayName}
                    </label>
                  ))}
              </fieldset>
              {to.length > 1 && (
                <label>
                  Group name
                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    maxLength={120}
                  />
                </label>
              )}
            </>
          ) : view === 'People' ? (
            colleague ? (
              <>
                <Facts
                  rows={[
                    ['Email', colleague.email],
                    ['Joined', when(colleague.joinedAt)],
                  ]}
                />
                {colleague.id !== account?.id && (
                  <Button onClick={() => start([colleague.id])}>Message</Button>
                )}
              </>
            ) : (
              <p className="rk-directory-empty">Select a colleague to view their profile.</p>
            )
          ) : thread ? (
            <>
              <ReadState query={messages} />
              <div className="rk-chat-history" role="log" aria-label="Message history">
                {messages.data?.map((m) => (
                  <article key={m.id} className={m.author.id === account?.id ? 'outgoing' : ''}>
                    <strong>{m.author.displayName}</strong>
                    <p>{m.text}</p>
                    <small>{when(m.createdAt)}</small>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <p className="rk-directory-empty">Select a conversation to read and reply.</p>
          )}
          {(compose || (view === 'Inbox' && thread)) && (
            <form
              className="rk-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                aria-label="Message"
                placeholder="Write a message…"
                value={draft}
                maxLength={4000}
                onChange={(e) => {
                  if (!compose && threadId) setCurrent(threadId);
                  setDraft(e.target.value);
                }}
              />
              {compose && (
                <Button type="button" disabled={busy} onClick={() => setCompose(false)}>
                  Cancel
                </Button>
              )}
              <Button
                appearance="primary"
                type="submit"
                disabled={
                  busy ||
                  !draft.trim() ||
                  (compose && (!to.length || (to.length > 1 && !subject.trim())))
                }
              >
                {busy ? 'Sending…' : 'Send'}
              </Button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </DirectoryPanel>
      </div>
    </main>
  );
}
