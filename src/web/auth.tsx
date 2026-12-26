import { createAuthClient } from "better-auth/react";
import { ChevronDown, Eye, EyeOff, LockKeyhole, Pencil } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ThemePicker } from "./Appearance";

export const authClient = createAuthClient();
export type Member = typeof authClient.$Infer.Session.user;

function Password({
  label,
  name,
  create = false,
}: {
  label: string;
  name: string;
  create?: boolean;
}) {
  const [visible, show] = useState(false);
  return (
    <div className="password">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={visible ? "text" : "password"}
        required
        minLength={create ? 10 : undefined}
        maxLength={128}
        autoComplete={create ? "new-password" : "current-password"}
        placeholder={create ? "At least 10 characters" : "Your password"}
      />
      <button
        type="button"
        aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
        onClick={() => show(!visible)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}

function useAuthAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { refetch } = authClient.useSession();
  async function run(
    action: () => Promise<{ error: { status: number; message?: string } | null }>,
    success?: () => void,
  ) {
    if (pending) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const { error } = await action();
      if (!error) return success?.();
      if (error.status === 401) await refetch();
      setError(
        error.status === 429
          ? "Too many attempts. Please wait a minute and try again."
          : error.message || "Please check your details and try again.",
      );
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return {
    run,
    pending,
    setError,
    setNotice,
    feedback: error ? <p role="alert">{error}</p> : notice ? <p role="status">{notice}</p> : null,
  };
}

export function Login({ signup }: { signup: boolean }) {
  const action = useAuthAction();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (signup && !name) return action.setError("Enter your name.");
    const credentials = {
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    };
    action.run(() =>
      signup
        ? authClient.signUp.email({ ...credentials, name })
        : authClient.signIn.email(credentials),
    );
  }
  return (
    <main className="auth">
      <form className="sheet" onSubmit={submit}>
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p>
          {signup
            ? "Build voice surveys and keep your responses together."
            : "Sign in to your Boli workspace."}
        </p>
        <fieldset disabled={action.pending}>
          {signup && (
            <label>
              Full name
              <input
                name="name"
                required
                autoComplete="name"
                maxLength={80}
                placeholder="Your name"
              />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <Password label="Password" name="password" create={signup} />
          {action.feedback}
          <button className="cta" type="submit">
            {action.pending
              ? signup
                ? "Creating account…"
                : "Signing in…"
              : signup
                ? "Create account"
                : "Sign in"}
          </button>
        </fieldset>
        <p>
          {signup ? "Already have an account?" : "New to Boli?"}{" "}
          <a href={signup ? "#signin" : "#signup"}>{signup ? "Sign in" : "Create an account"}</a>
        </p>
      </form>
    </main>
  );
}

export function Account({ user }: { user: Member }) {
  const profile = useAuthAction();
  const password = useAuthAction();
  const [name, setName] = useState(user.name);
  const [editing, setEditing] = useState(false);
  return (
    <main className="account workspace">
      <div className="settings">
        <form
          className="profile-info"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = name.trim();
            if (!trimmed) return profile.setError("Enter your name.");
            profile.run(
              () => authClient.updateUser({ name: trimmed }),
              () => {
                setName(trimmed);
                setEditing(false);
                profile.setNotice("Name updated.");
              },
            );
          }}
        >
          <b className="avatar" aria-hidden="true">
            {(user.name || user.email).slice(0, 1).toUpperCase()}
          </b>
          <div>
            {editing ? (
              <fieldset disabled={profile.pending}>
                <label>
                  Full name
                  <input
                    name="name"
                    autoComplete="name"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <div className="profile-actions">
                  <button
                    type="submit"
                    className="cta"
                    disabled={!name.trim() || name.trim() === user.name}
                  >
                    {profile.pending ? "Saving…" : "Save changes"}
                  </button>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      setName(user.name);
                      setEditing(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </fieldset>
            ) : (
              <div className="profile-name">
                <h2>{user.name || user.email}</h2>
                <button
                  type="button"
                  className="icon"
                  title="Edit name"
                  aria-label="Edit name"
                  onClick={() => setEditing(true)}
                >
                  <Pencil />
                </button>
              </div>
            )}
            <p>{user.email}</p>
            {profile.feedback}
          </div>
        </form>
        <section className="appearance-row">
          <h2>Appearance</h2>
          <ThemePicker />
        </section>
        <label className="account-id">
          Account ID
          <input value={user.id} readOnly onFocus={(e) => e.currentTarget.select()} />
        </label>
        <details className="password-section">
          <summary>
            <LockKeyhole />
            Change password
            <ChevronDown />
          </summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const target = e.currentTarget;
              const form = new FormData(target);
              const currentPassword = String(form.get("currentPassword"));
              const newPassword = String(form.get("newPassword"));
              if (currentPassword === newPassword)
                return password.setError("Choose a different password.");
              password.run(
                () =>
                  authClient.changePassword({
                    currentPassword,
                    newPassword,
                    revokeOtherSessions: true,
                  }),
                () => {
                  target.reset();
                  password.setNotice("Password changed. Other sessions have been signed out.");
                },
              );
            }}
          >
            <fieldset disabled={password.pending}>
              <Password label="Current password" name="currentPassword" />
              <Password label="New password" name="newPassword" create />
              <button className="cta" type="submit">
                {password.pending ? "Updating…" : "Change password"}
              </button>
              {password.feedback ?? <p>Changing your password signs you out on other devices.</p>}
            </fieldset>
          </form>
        </details>
      </div>
    </main>
  );
}
