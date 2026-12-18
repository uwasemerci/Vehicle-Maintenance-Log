"use client";

import { useEffect, useState, type FormEvent } from "react";

import { backendFetch } from "@/lib/backend";

type Invoice = {
  id: number;
  vehicle: number;
  created_by: number;
  description: string;
  amount: string;
  due_date: string | null;
  status: "pending" | "paid";
  issued_at: string;
  paid_at: string | null;
  reference: string;
};

type AccountProfile = {
  id: number;
  user: number;
  owner_id: string;
};

type Assignment = {
  id: number;
  mechanic_id: string;
  vehicle: number;
  created_at: string;
};

type AdminTab = "invoices" | "profiles" | "assignments";

type AdminPanelProps = {
  accessToken: string;
};

function formData(event: FormEvent<HTMLFormElement>) {
  return Object.fromEntries(new FormData(event.currentTarget));
}

export function AdminPanel({ accessToken }: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>("invoices");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [invoiceRows, profileRows, assignmentRows] = await Promise.all([
        backendFetch<Invoice[]>("invoices/", accessToken),
        backendFetch<AccountProfile[]>("account-profiles/", accessToken),
        backendFetch<Assignment[]>("assignments/", accessToken),
      ]);
      setInvoices(invoiceRows);
      setProfiles(profileRows);
      setAssignments(assignmentRows);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Admin resources could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [accessToken]);

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(event);
    setBusy("invoice-create");
    setError("");
    setNotice("");
    try {
      const invoice = await backendFetch<Invoice>("invoices/", accessToken, {
        method: "POST",
        body: {
          vehicle: Number(values.vehicle),
          created_by: Number(values.created_by),
          description: values.description,
          amount: values.amount,
          due_date: values.due_date || null,
          status: values.status,
        },
      });
      setInvoices((current) => [invoice, ...current]);
      form.reset();
      setNotice("Invoice created.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Invoice could not be created.",
      );
    } finally {
      setBusy("");
    }
  }

  async function updateInvoice(
    event: FormEvent<HTMLFormElement>,
    invoice: Invoice,
  ) {
    event.preventDefault();
    const values = formData(event);
    setBusy(`invoice-${invoice.id}`);
    setError("");
    setNotice("");
    try {
      const updated = await backendFetch<Invoice>(
        `invoices/${invoice.id}/`,
        accessToken,
        { method: "PATCH", body: { status: values.status } },
      );
      setInvoices((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice(`Invoice ${updated.reference} updated.`);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Invoice could not be updated.",
      );
    } finally {
      setBusy("");
    }
  }

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(event);
    setBusy("profile-create");
    setError("");
    setNotice("");
    try {
      const profile = await backendFetch<AccountProfile>(
        "account-profiles/",
        accessToken,
        {
          method: "POST",
          body: {
            user: Number(values.user),
            owner_id: values.owner_id,
          },
        },
      );
      setProfiles((current) => [profile, ...current]);
      form.reset();
      setNotice("Account profile created.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Account profile could not be created.",
      );
    } finally {
      setBusy("");
    }
  }

  async function updateProfile(
    event: FormEvent<HTMLFormElement>,
    profile: AccountProfile,
  ) {
    event.preventDefault();
    const values = formData(event);
    setBusy(`profile-${profile.id}`);
    setError("");
    setNotice("");
    try {
      const updated = await backendFetch<AccountProfile>(
        `account-profiles/${profile.id}/`,
        accessToken,
        { method: "PATCH", body: { owner_id: values.owner_id } },
      );
      setProfiles((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice("Account profile updated.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Account profile could not be updated.",
      );
    } finally {
      setBusy("");
    }
  }

  async function createAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(event);
    setBusy("assignment-create");
    setError("");
    setNotice("");
    try {
      const assignment = await backendFetch<Assignment>(
        "assignments/",
        accessToken,
        {
          method: "POST",
          body: {
            mechanic_id: values.mechanic_id,
            vehicle: Number(values.vehicle),
          },
        },
      );
      setAssignments((current) => [assignment, ...current]);
      form.reset();
      setNotice("Mechanic assignment created.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Mechanic assignment could not be created.",
      );
    } finally {
      setBusy("");
    }
  }

  async function updateAssignment(
    event: FormEvent<HTMLFormElement>,
    assignment: Assignment,
  ) {
    event.preventDefault();
    const values = formData(event);
    setBusy(`assignment-${assignment.id}`);
    setError("");
    setNotice("");
    try {
      const updated = await backendFetch<Assignment>(
        `assignments/${assignment.id}/`,
        accessToken,
        {
          method: "PATCH",
          body: {
            mechanic_id: values.mechanic_id,
            vehicle: Number(values.vehicle),
          },
        },
      );
      setAssignments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice("Mechanic assignment updated.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Mechanic assignment could not be updated.",
      );
    } finally {
      setBusy("");
    }
  }

  async function removeResource(
    path: "invoices" | "account-profiles" | "assignments",
    id: number,
  ) {
    if (!window.confirm("Delete this platform record?")) {
      return;
    }
    setBusy(`${path}-${id}`);
    setError("");
    setNotice("");
    try {
      await backendFetch<void>(`${path}/${id}/`, accessToken, {
        method: "DELETE",
      });
      if (path === "invoices") {
        setInvoices((current) => current.filter((item) => item.id !== id));
      } else if (path === "account-profiles") {
        setProfiles((current) => current.filter((item) => item.id !== id));
      } else {
        setAssignments((current) =>
          current.filter((item) => item.id !== id),
        );
      }
      setNotice("Platform record deleted.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Platform record could not be deleted.",
      );
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="dashboard-page-stack">
      <div className="live-data-note">
        <span aria-hidden="true">●</span>
        Platform admin controls · Trusted application role
      </div>

      {error && <p className="alert error dashboard-alert">{error}</p>}
      {notice && <p className="alert success dashboard-alert">{notice}</p>}

      <div className="drive-panel">
        <div className="table-toolbar">
          {(["invoices", "profiles", "assignments"] as const).map((item) => (
            <button
              className={`drive-button compact ${tab === item ? "primary" : ""}`}
              key={item}
              onClick={() => setTab(item)}
              type="button"
            >
              {item === "profiles"
                ? "Account profiles"
                : item === "assignments"
                  ? "Mechanic assignments"
                  : "Invoices"}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="muted">Loading platform resources…</p>
        ) : tab === "invoices" ? (
          <>
            <form className="auth-form" onSubmit={createInvoice}>
              <h2>Create invoice</h2>
              <input name="vehicle" placeholder="Vehicle ID" required type="number" />
              <input name="created_by" placeholder="Django user ID" required type="number" />
              <input name="description" placeholder="Description" required />
              <input name="amount" placeholder="Amount" required step="0.01" type="number" />
              <input name="due_date" type="date" />
              <select name="status" defaultValue="pending">
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
              </select>
              <button className="drive-button primary" disabled={busy !== ""} type="submit">
                Create invoice
              </button>
            </form>
            <div className="drive-table-scroll">
              <table className="drive-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Vehicle</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td>{invoice.reference}</td>
                      <td>{invoice.vehicle}</td>
                      <td>{invoice.amount}</td>
                      <td>
                        <form onSubmit={(event) => updateInvoice(event, invoice)}>
                          <select name="status" defaultValue={invoice.status}>
                            <option value="pending">Pending</option>
                            <option value="paid">Paid</option>
                          </select>
                          <button disabled={busy !== ""} type="submit">Update</button>
                        </form>
                      </td>
                      <td>
                        <button
                          className="drive-link destructive"
                          disabled={busy !== ""}
                          onClick={() => removeResource("invoices", invoice.id)}
                          type="button"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : tab === "profiles" ? (
          <>
            <form className="auth-form" onSubmit={createProfile}>
              <h2>Create account profile</h2>
              <input name="user" placeholder="Django user ID" required type="number" />
              <input name="owner_id" placeholder="Owner UUID" required />
              <button className="drive-button primary" disabled={busy !== ""} type="submit">
                Create profile
              </button>
            </form>
            <div className="drive-table-scroll">
              <table className="drive-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>User ID</th>
                    <th>Owner UUID</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {profiles.map((profile) => (
                    <tr key={profile.id}>
                      <td>{profile.id}</td>
                      <td>{profile.user}</td>
                      <td>
                        <form onSubmit={(event) => updateProfile(event, profile)}>
                          <input name="owner_id" defaultValue={profile.owner_id} required />
                          <button disabled={busy !== ""} type="submit">Update</button>
                        </form>
                      </td>
                      <td>
                        <button
                          className="drive-link destructive"
                          disabled={busy !== ""}
                          onClick={() =>
                            removeResource("account-profiles", profile.id)
                          }
                          type="button"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
            <form className="auth-form" onSubmit={createAssignment}>
              <h2>Create mechanic assignment</h2>
              <input name="mechanic_id" placeholder="Mechanic UUID" required />
              <input name="vehicle" placeholder="Vehicle ID" required type="number" />
              <button className="drive-button primary" disabled={busy !== ""} type="submit">
                Create assignment
              </button>
            </form>
            <div className="drive-table-scroll">
              <table className="drive-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Mechanic UUID</th>
                    <th>Vehicle ID</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.map((assignment) => (
                    <tr key={assignment.id}>
                      <td>{assignment.id}</td>
                      <td>
                        <form
                          onSubmit={(event) =>
                            updateAssignment(event, assignment)
                          }
                        >
                          <input
                            name="mechanic_id"
                            defaultValue={assignment.mechanic_id}
                            required
                          />
                          <input
                            name="vehicle"
                            defaultValue={assignment.vehicle}
                            required
                            type="number"
                          />
                          <button disabled={busy !== ""} type="submit">Update</button>
                        </form>
                      </td>
                      <td>{assignment.vehicle}</td>
                      <td>
                        <button
                          className="drive-link destructive"
                          disabled={busy !== ""}
                          onClick={() =>
                            removeResource("assignments", assignment.id)
                          }
                          type="button"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
