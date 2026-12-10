import { Link } from 'react-router-dom';
import { SignIn } from './SignIn';

export default function AccessPreview() {
  return (
    <>
      <SignIn
        action={
          <a
            className="rk-access-continue"
            href="https://trotxi-ops-staging.onrender.com/platform"
            target="_blank"
            rel="noopener noreferrer"
            aria-describedby="rk-preview-target"
          >
            Continue with Google
          </a>
        }
      />
      <aside className="rk-access-preview-tools" aria-label="Preview navigation">
        <span id="rk-preview-target">This preview opens the team sign-in page.</span>
        <Link to="/">Return to dashboard preview</Link>
      </aside>
    </>
  );
}
