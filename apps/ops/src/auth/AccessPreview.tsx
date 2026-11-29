import { Link } from 'react-router-dom';
import { AuthFrame } from './PasskeyGate';
export default function AccessPreview() {
  return (
    <AuthFrame
      title="Sign in to Routekeeper HQ"
      copy="Use the Google account invited by your organisation."
    >
      <a className="rk-access-continue" href="https://trotxi-ops-staging.onrender.com/platform">
        Continue to Trotxi Ops sign-in
      </a>
      <Link to="/">Return to branch preview</Link>
    </AuthFrame>
  );
}
