import { Suspense } from "react";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  // Read per request (the auth layout is dynamic), so setting it needs no rebuild.
  const googleClientId = process.env.GOOGLE_CLIENT_ID ?? null;
  return (
    <Suspense>
      <LoginForm googleClientId={googleClientId} />
    </Suspense>
  );
}
