import { useContext, useLayoutEffect, useRef } from 'react';
import { OpsAppearance } from '../components/OpsArtwork';
import { timetableFacts } from './route-timetable';
import { when } from '../components/Page';
import type { components } from '../generated/api';
import './draft-stop-notice.css';
import './route-publication.css';

type Version = components['schemas']['PatternVersion'];
type Props = {
  route: string;
  direction: string;
  version: Version;
  schedules: components['schemas']['Schedule'][] | null;
  reason: string;
  close: () => void;
} & (
  | { published: false; effectiveFrom: string; publish: () => void }
  | { published: true; openConsole: () => void }
);

export function RoutePublicationNotice(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const theme = useContext(OpsAppearance);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const { version, published, route, direction, reason, close } = props;
  const effective = published ? version.effectiveFrom : props.effectiveFrom;
  const day = effective?.slice(0, 10);
  const departures =
    props.schedules && day
      ? props.schedules.filter(
          (s) =>
            s.patternVersionId === version.id &&
            s.effectiveFrom <= day &&
            (!s.effectiveTo || s.effectiveTo >= day),
        )
      : null;
  const headway = departures ? timetableFacts(departures)[2][1] : null;
  const title = published ? 'Route published' : 'Publish this route?';
  return (
    <dialog
      ref={ref}
      data-theme={theme}
      data-published={published}
      aria-label={title}
      className="rk-draft-stop-notice rk-publication"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      {published ? (
        <>
          <span className="rk-published-mark" aria-hidden="true">
            ✓
          </span>
          <h2>{title}</h2>
          <p>
            {route} · {direction} · Effective {when(effective)}
          </p>
        </>
      ) : (
        <header>
          <h2>{title}</h2>
          <p>Effective {props.effectiveFrom.replace('T', ' ')} GMT</p>
          <button type="button" aria-label="Close publication review" onClick={close}>
            ×
          </button>
        </header>
      )}
      <div className="rk-pub-card">
        <strong>{route}</strong>
        <p>
          {direction} · Revision {version.revision} · {version.stops.length} stops
        </p>
        <small>
          Recurring departures: {departures?.length ?? '—'} · Headway: {headway ?? '—'}
        </small>
      </div>
      {!published && (
        <div className="rk-pub-card">
          <b>Publishing changes</b>
          <p>Publish the ordered stops and route geometry for this direction.</p>
          <small>Service and vehicle assignments are managed separately.</small>
        </div>
      )}
      <div className="rk-pub-card rk-pub-audit">
        <b>Audit record</b>
        {published && (
          <p>
            Revision {version.revision} · Published {when(version.updatedAt)}
          </p>
        )}
        <small>Reason · {reason}</small>
      </div>
      <footer>
        <button type="button" onClick={close}>
          {published ? 'Return to routes' : 'Return to route'}
        </button>
        <button type="button" onClick={props.published ? props.openConsole : props.publish}>
          {published ? 'View route console' : 'Publish route'}
        </button>
      </footer>
    </dialog>
  );
}
