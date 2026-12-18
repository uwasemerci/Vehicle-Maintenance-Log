"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";

import { AuthPanel } from "@/components/AuthPanel";
import { Dashboard } from "@/components/Dashboard";
import { getSupabaseClient } from "@/lib/supabase";
import { resolveRole } from "@/lib/roles";

export default function HomePage() {
  const [setup] = useState(() => {
    try {
      return { client: getSupabaseClient(), error: "" };
    } catch (error) {
      return {
        client: null,
        error:
          error instanceof Error ? error.message : "Supabase is not configured.",
      };
    }
  });
  const { client } = setup;
  const [session, setSession] = useState<Session | null>(null);
  const [setupError, setSetupError] = useState(setup.error);
  const [loginRoleError, setLoginRoleError] = useState("");
  const [initializing, setInitializing] = useState(Boolean(client));

  useEffect(() => {
    if (!client) {
      return;
    }

    let active = true;
    client.auth.getSession().then(({ data, error }) => {
      if (!active) {
        return;
      }
      if (error) {
        setSetupError(error.message);
      }
      setSession(data.session);
      setInitializing(false);
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession) {
        const requestedRole = window.sessionStorage.getItem(
          "vehicle-log.expected-login-role",
        );
        window.sessionStorage.removeItem("vehicle-log.expected-login-role");
        const actualRole = resolveRole(nextSession.user.app_metadata);
        if (
          requestedRole &&
          (requestedRole === "owner" ||
            requestedRole === "mechanic" ||
            requestedRole === "admin") &&
          requestedRole !== actualRole
        ) {
          setLoginRoleError(
            `This account is set up as a ${actualRole ?? "restricted user"}. Choose that account type to sign in.`,
          );
          setSession(null);
          setInitializing(false);
          window.setTimeout(() => {
            void client.auth.signOut().then(({ error }) => {
              if (error) {
                setLoginRoleError(
                  "The account type did not match. Sign out from Supabase and try again.",
                );
              }
            });
          }, 0);
          return;
        }
        setLoginRoleError("");
      }
      setSession(nextSession);
      setInitializing(false);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  if (setupError && !client) {
    return (
      <main className="center-state">
        <section className="state-card">
          <p className="eyebrow">SETUP REQUIRED</p>
          <h1>Connect Supabase</h1>
          <p className="alert error" role="alert">{setupError}</p>
          <p className="muted">
            Copy <code>.env.example</code> to <code>.env.local</code> and enter
            the public project URL and publishable key.
          </p>
        </section>
      </main>
    );
  }

  if (initializing) {
    return (
      <main className="center-state" aria-live="polite">
        <div className="spinner" />
        <p>Checking your session…</p>
      </main>
    );
  }

  if (!client || !session) {
    return client ? (
      <AuthPanel
        authError={loginRoleError}
        client={client}
        onClearAuthError={() => setLoginRoleError("")}
      />
    ) : null;
  }

  const role = resolveRole(session.user.app_metadata);
  if (!role) {
    return (
      <main className="center-state">
        <section className="state-card">
          <p className="eyebrow">ACCESS NOT CONFIGURED</p>
          <h1>Contact your administrator</h1>
          <p className="muted">
            Your account has an unsupported application role.
          </p>
          <button
            className="button secondary"
            onClick={() => void client.auth.signOut()}
            type="button"
          >
            Sign out
          </button>
        </section>
      </main>
    );
  }

  return (
    <Dashboard
      accessToken={session.access_token}
      client={client}
      role={role}
      userEmail={session.user.email ?? ""}
    />
  );
}
