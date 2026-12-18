"use client";

import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { AppRole } from "@/lib/roles";

type AuthPanelProps = {
  client: SupabaseClient;
  authError?: string;
  onClearAuthError: () => void;
};

export function AuthPanel({
  client,
  authError = "",
  onClearAuthError,
}: AuthPanelProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [selectedRole, setSelectedRole] = useState<AppRole>("owner");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    onClearAuthError();
    setNotice("");

    try {
      if (mode === "register") {
        const { data, error: authError } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: displayName.trim(),
            },
          },
        });
        if (authError) {
          throw authError;
        }
        if (!data.session) {
          setNotice("Check your email to confirm your new account.");
        }
      } else {
        window.sessionStorage.setItem(
          "vehicle-log.expected-login-role",
          selectedRole,
        );
        const { error: authError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) {
          window.sessionStorage.removeItem("vehicle-log.expected-login-role");
          throw authError;
        }
      }
    } catch (authError) {
      window.sessionStorage.removeItem("vehicle-log.expected-login-role");
      setError(
        authError instanceof Error
          ? authError.message
          : "Authentication could not be completed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark" aria-hidden="true">D</div>
          <strong>DriveLog</strong>
          <span>Vehicle Maintenance Log</span>
        </div>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="muted">
          {mode === "login"
            ? "Sign in to open your owner, mechanic, or platform-admin workspace."
            : "Create an owner account to get started."}
        </p>

        <div className="auth-switch" role="tablist" aria-label="Account action">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={mode === "login" ? "selected" : ""}
            onClick={() => {
              setMode("login");
              setError("");
              setNotice("");
              onClearAuthError();
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={mode === "register" ? "selected" : ""}
            onClick={() => {
              setMode("register");
              setError("");
              setNotice("");
              onClearAuthError();
            }}
          >
            Register
          </button>
        </div>

        {mode === "login" && (
          <fieldset className="role-choice">
            <legend>Sign in as</legend>
            {(
              [
                ["owner", "Vehicle Owner", "▰"],
                ["mechanic", "Mechanic", "⚒"],
                ["admin", "Platform Admin", "◆"],
              ] as const
            ).map(([role, label, icon]) => (
              <button
                aria-checked={selectedRole === role}
                className={`role-choice-card ${selectedRole === role ? "selected" : ""}`}
                key={role}
                onClick={() => {
                  setSelectedRole(role);
                  setError("");
                  onClearAuthError();
                }}
                role="radio"
                type="button"
              >
                <span aria-hidden="true">{icon}</span>
                {label}
              </button>
            ))}
            {selectedRole === "mechanic" && (
              <p className="role-choice-hint">
                Mechanic access must be activated by an administrator and
                vehicles must be assigned to your account.
              </p>
            )}
            {selectedRole === "admin" && (
              <p className="role-choice-hint">
                Platform admin access requires a trusted administrator role.
              </p>
            )}
          </fieldset>
        )}

        <form className="form-stack" onSubmit={submit}>
          {mode === "register" && (
            <label>
              Name
              <input
                autoComplete="name"
                maxLength={120}
                onChange={(event) => setDisplayName(event.target.value)}
                required
                value={displayName}
              />
            </label>
          )}
          <label>
            Email
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label>
            Password
            <input
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={8}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {(error || authError) && (
            <p className="alert error" role="alert">
              {error || authError}
            </p>
          )}
          {notice && <p className="alert success" role="status">{notice}</p>}
          <button className="button primary wide" disabled={busy} type="submit">
            {busy
              ? "Please wait…"
              : mode === "login"
                ? `Sign in as ${selectedRole}`
                : "Create account"}
          </button>
        </form>

        {mode === "register" && (
          <div className="auth-role-note">
            <strong>Owner and mechanic access</strong>
            <span>
              New registrations are owners. Mechanic access must be enabled by
              an administrator, who also assigns the vehicles the mechanic can
              see.
            </span>
          </div>
        )}

        <p className="auth-footnote">
          Your workspace and available actions are based on your account role.
        </p>
      </section>
    </main>
  );
}
