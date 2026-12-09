// The sign-in redirect (resolutionleague://auth?token=...) is caught by the in-app browser
// session in src/auth/session.tsx. This route only exists so the deep link never lands on "not found".
export default function AuthRedirect() {
  return null;
}
