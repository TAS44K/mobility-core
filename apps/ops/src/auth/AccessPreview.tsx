import { Link } from 'react-router-dom';
import { AuthFrame } from './PasskeyGate';
export default function AccessPreview() {
  return (
    <AuthFrame
      title="Sign in to Routekeeper HQ"
      copy="Use your invited Google account. Operating partner staff have read-only Observer access to their company’s fleet."
    >
      <a className="rk-access-continue" href="https://trotxi-ops-staging.onrender.com/platform">
        Continue to Routekeeper HQ sign-in
      </a>
      <Link to="/">Return to branch preview</Link>
    </AuthFrame>
  );
}
