/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { createAuthClient } from "better-auth/react";
import { ChevronDown, Eye, EyeOff, LockKeyhole, Pencil } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ThemePicker } from "./Appearance";
import { LanguagePicker, useTranslation } from "./Language";

import { Brand } from "./pages";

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
  const t = useTranslation();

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
        placeholder={create ? t("At least 10 characters") : t("Your password")}
      />
      <button
        type="button"
        aria-label={`${visible ? t("Hide") : t("Show")} ${label.toLowerCase()}`}
        onClick={() => show(!visible)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}

function useAuthAction() {
  const t = useTranslation();

  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { refetch } = authClient.useSession();
  async function run(
    action: () => Promise<{ error: { status: number; message?: string; code?: string } | null }>,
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
          : error.code === "INVALID_EMAIL_OR_PASSWORD"
            ? "Incorrect email or password."
            : error.code === "INVALID_PASSWORD"
              ? "Incorrect password."
              : error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ||
                  error.code === "USER_ALREADY_EXISTS"
                ? "An account with this email already exists."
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
    feedback: error ? (
      <p role="alert">{t(error)}</p>
    ) : notice ? (
      <p role="status">{t(notice)}</p>
    ) : null,
  };
}

export function Login({ signup }: { signup: boolean }) {
  const t = useTranslation();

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
      <div className="auth-panel">
        <nav aria-label={t("Main")}>
          <Brand />
          <LanguagePicker />
        </nav>
        <form onSubmit={submit}>
          <h1>{signup ? t("Create your account") : t("Welcome back")}</h1>
          <p>
            {signup
              ? t("Build voice surveys and keep your responses together.")
              : t("Sign in to your Boli workspace.")}
          </p>
          <fieldset disabled={action.pending}>
            {signup && (
              <label>
                {t("Full name")}
                <input
                  name="name"
                  required
                  autoComplete="name"
                  maxLength={80}
                  placeholder={t("Your name")}
                />
              </label>
            )}
            <label>
              {t("Email")}
              <input
                type="email"
                name="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
              />
            </label>
            <Password label={t("Password")} name="password" create={signup} />
            {action.feedback}
            <button className="cta" type="submit">
              {action.pending
                ? signup
                  ? t("Creating account…")
                  : t("Signing in…")
                : signup
                  ? t("Create account")
                  : t("Sign in")}
            </button>
          </fieldset>
          <p>
            {signup ? t("Already have an account?") : t("New to Boli?")}{" "}
            <a href={signup ? "#signin" : "#signup"}>
              {signup ? t("Sign in") : t("Create an account")}
            </a>
          </p>
        </form>
      </div>
      <div className="auth-art" aria-hidden="true">
        <div>{t("Surveys you can answer by phone.")}</div>
      </div>
    </main>
  );
}

export function Account({ user }: { user: Member }) {
  const t = useTranslation();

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
                  {t("Full name")}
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
                    {profile.pending ? t("Saving…") : t("Save changes")}
                  </button>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      setName(user.name);
                      setEditing(false);
                    }}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </fieldset>
            ) : (
              <div className="profile-name">
                <h2>{user.name || user.email}</h2>
                <button
                  type="button"
                  className="icon"
                  title={t("Edit name")}
                  aria-label={t("Edit name")}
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
        <div className="profile-options">
          <section className="appearance-row">
            <h2>{t("Interface language")}</h2>
            <LanguagePicker />
          </section>
          <section className="appearance-row">
            <h2>{t("Appearance")}</h2>
            <ThemePicker />
          </section>
          <label className="account-id">
            {t("Account ID")}
            <input value={user.id} readOnly onFocus={(e) => e.currentTarget.select()} />
          </label>
          <details className="password-section">
            <summary>
              <LockKeyhole />
              {t("Change password")}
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
                <Password label={t("Current password")} name="currentPassword" />
                <Password label={t("New password")} name="newPassword" create />
                <button className="cta" type="submit">
                  {password.pending ? t("Updating…") : t("Change password")}
                </button>
                {password.feedback ?? (
                  <p>{t("Changing your password signs you out on other devices.")}</p>
                )}
              </fieldset>
            </form>
          </details>
          <p lang="en" dir="ltr">
            Boli © 2026 SnoozeScript · AGPL-3.0-or-later ·{" "}
            <a
              className="return-link"
              href="https://github.com/SnoozeScript/boli"
              target="_blank"
              rel="noreferrer"
            >
              Source code
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
