import { Link } from 'react-router-dom';
import { SignIn } from './SignIn';

export default function AccessPreview() {
  return (
    <SignIn
      action={
        <a
          className="rk-access-continue"
          href="https://trotxi-ops-staging.onrender.com/platform"
          target="_blank"
          rel="noopener noreferrer"
        >
          Continue with Google
        </a>
      }
    >
      <small className="rk-access-preview-note">This preview opens the team sign-in page.</small>
      <Link to="/">Return to dashboard preview</Link>
    </SignIn>
  );
}
