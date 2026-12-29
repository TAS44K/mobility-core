import type { OpsSession } from '../api/session';
import type { components } from '../generated/api';

type Checkpoint = components['schemas']['RouteDraftCheckpoint'];
type InterruptedDraft = {
  base: Checkpoint | null;
  draft: components['schemas']['RouteDraftState'];
};

// Account objects change on token refresh. Keep edits in this tab for the
// current login only, even if the operator signs out on another screen.
const sessions = new WeakMap<OpsSession, Map<string, InterruptedDraft>>();

export function findInterruptedDraft(session: OpsSession, patternId: string) {
  return sessions.get(session)?.get(patternId);
}

export function forgetInterruptedDraft(session: OpsSession, patternId: string) {
  sessions.get(session)?.delete(patternId);
}

export function rememberInterruptedDraft(
  session: OpsSession,
  accountId: string,
  patternId: string,
  snapshot: InterruptedDraft,
) {
  // Layout cleanup may run after the session has already signed out.
  if (session.account?.id !== accountId) return;
  let drafts = sessions.get(session);
  if (!drafts) {
    drafts = new Map();
    sessions.set(session, drafts);
    const clearOnSignOut = () => {
      if (session.account?.id === accountId) return;
      sessions.delete(session);
      session.removeEventListener('change', clearOnSignOut);
    };
    session.addEventListener('change', clearOnSignOut);
  }
  drafts.set(patternId, snapshot);
}

export function sameCheckpoint(base: Checkpoint | null, current: Checkpoint) {
  return (
    base?.patternId === current.patternId &&
    base.revision === current.revision &&
    !!base.draft === !!current.draft
  );
}
