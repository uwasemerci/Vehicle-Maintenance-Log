"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

import { backendFetch } from "@/lib/backend";
import type { AppRole } from "@/lib/roles";

type Vehicle = {
  id: number;
  plate: string;
  model: string;
};

type ServiceRecord = {
  id: number;
  vehicle: number;
  service_date: string;
  km: number;
  cost: string;
  next_service_date: string;
};

type AnnualCost = {
  vehicle_id: number;
  year: number;
  total_maintenance_cost: string;
};

type DashboardTab = "vehicles" | "maintenance" | "analytics";
type VehicleEditor = "create" | "edit" | null;

type DashboardProps = {
  accessToken: string;
  client: SupabaseClient;
  role: AppRole;
  userEmail: string;
};

const blankVehicleForm = { plate: "", model: "" };
const blankServiceForm = { service_date: "", km: "", cost: "" };

function displayDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function money(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toFixed(2) : value;
}

export function Dashboard({
  accessToken,
  client,
  role,
  userEmail,
}: DashboardProps) {
  const isOwner = role === "owner";
  const [tab, setTab] = useState<DashboardTab>("vehicles");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(
    null,
  );
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [vehicleLoading, setVehicleLoading] = useState(true);
  const [serviceLoading, setServiceLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [vehicleEditor, setVehicleEditor] = useState<VehicleEditor>(null);
  const [vehicleForm, setVehicleForm] = useState(blankVehicleForm);
  const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
  const [serviceForm, setServiceForm] = useState(blankServiceForm);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [annualCost, setAnnualCost] = useState<AnnualCost | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const selectedVehicle = useMemo(
    () => vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ?? null,
    [selectedVehicleId, vehicles],
  );

  useEffect(() => {
    let active = true;
    setVehicleLoading(true);
    setError("");

    backendFetch<Vehicle[]>("vehicles/", accessToken)
      .then((result) => {
        if (!active) {
          return;
        }
        setVehicles(result);
        setSelectedVehicleId((current) => {
          if (current && result.some((vehicle) => vehicle.id === current)) {
            return current;
          }
          return result[0]?.id ?? null;
        });
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Vehicles could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setVehicleLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [accessToken]);

  useEffect(() => {
    if (selectedVehicleId === null) {
      setServices([]);
      return;
    }

    let active = true;
    setServiceLoading(true);
    backendFetch<ServiceRecord[]>(
      `vehicles/${selectedVehicleId}/services/`,
      accessToken,
    )
      .then((result) => {
        if (active) {
          setServices(result);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Maintenance history could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setServiceLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [accessToken, selectedVehicleId]);

  function startVehicleCreate() {
    setError("");
    setNotice("");
    setVehicleForm(blankVehicleForm);
    setVehicleEditor("create");
  }

  function startVehicleEdit() {
    if (!selectedVehicle) {
      return;
    }
    setError("");
    setNotice("");
    setVehicleForm({
      plate: selectedVehicle.plate,
      model: selectedVehicle.model,
    });
    setVehicleEditor("edit");
  }

  async function saveVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner) {
      setError("Only owners can register or edit vehicles.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (vehicleEditor === "edit" && selectedVehicle) {
        const updated = await backendFetch<Vehicle>(
          `vehicles/${selectedVehicle.id}/`,
          accessToken,
          { method: "PATCH", body: vehicleForm },
        );
        setVehicles((current) =>
          current.map((vehicle) =>
            vehicle.id === updated.id ? updated : vehicle,
          ),
        );
        setNotice("Vehicle details updated.");
      } else {
        const created = await backendFetch<Vehicle>(
          "vehicles/",
          accessToken,
          { method: "POST", body: vehicleForm },
        );
        setVehicles((current) => [...current, created]);
        setSelectedVehicleId(created.id);
        setNotice("Vehicle registered.");
      }
      setVehicleEditor(null);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Vehicle could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteVehicle() {
    if (!isOwner || !selectedVehicle) {
      return;
    }
    if (!window.confirm(`Delete vehicle ${selectedVehicle.plate}?`)) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await backendFetch<void>(
        `vehicles/${selectedVehicle.id}/`,
        accessToken,
        { method: "DELETE" },
      );
      const remaining = vehicles.filter(
        (vehicle) => vehicle.id !== selectedVehicle.id,
      );
      setVehicles(remaining);
      setSelectedVehicleId(remaining[0]?.id ?? null);
      setServices([]);
      setNotice("Vehicle deleted.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Vehicle could not be deleted.",
      );
    } finally {
      setBusy(false);
    }
  }

  function startServiceCreate() {
    setError("");
    setNotice("");
    setEditingServiceId(null);
    setServiceForm(blankServiceForm);
  }

  function startServiceEdit(service: ServiceRecord) {
    setError("");
    setNotice("");
    setEditingServiceId(service.id);
    setServiceForm({
      service_date: service.service_date,
      km: String(service.km),
      cost: service.cost,
    });
  }

  async function reloadServices(vehicleId: number) {
    setServiceLoading(true);
    try {
      const result = await backendFetch<ServiceRecord[]>(
        `vehicles/${vehicleId}/services/`,
        accessToken,
      );
      setServices(result);
    } finally {
      setServiceLoading(false);
    }
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedVehicle) {
      setError("Select an assigned vehicle first.");
      return;
    }
    if (
      !Number.isInteger(Number(serviceForm.km)) ||
      Number(serviceForm.km) < 0 ||
      !Number.isFinite(Number(serviceForm.cost)) ||
      Number(serviceForm.cost) < 0
    ) {
      setError("Mileage and cost must be zero or greater.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        service_date: serviceForm.service_date,
        km: Number(serviceForm.km),
        cost: serviceForm.cost,
      };
      if (editingServiceId !== null) {
        await backendFetch<ServiceRecord>(
          `services/${editingServiceId}/`,
          accessToken,
          { method: "PATCH", body: payload },
        );
        setNotice("Maintenance record updated.");
      } else {
        await backendFetch<ServiceRecord>(
          `vehicles/${selectedVehicle.id}/services/`,
          accessToken,
          { method: "POST", body: payload },
        );
        setNotice("Maintenance record added.");
      }
      setEditingServiceId(null);
      setServiceForm(blankServiceForm);
      await reloadServices(selectedVehicle.id);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Maintenance record could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteService(service: ServiceRecord) {
    if (!isOwner) {
      setError("Mechanics cannot delete maintenance records.");
      return;
    }
    if (!window.confirm("Delete this maintenance record?")) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await backendFetch<void>(`services/${service.id}/`, accessToken, {
        method: "DELETE",
      });
      setServices((current) =>
        current.filter((record) => record.id !== service.id),
      );
      if (editingServiceId === service.id) {
        startServiceCreate();
      }
      setNotice("Maintenance record deleted.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Maintenance record could not be deleted.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadAnnualCost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedVehicle) {
      setError("Select a vehicle to view its annual costs.");
      return;
    }
    if (!/^\d{1,4}$/.test(year) || Number(year) < 1) {
      setError("Enter a year from 1 through 9999.");
      return;
    }

    setAnalyticsLoading(true);
    setError("");
    setAnnualCost(null);
    try {
      const result = await backendFetch<AnnualCost>(
        `vehicles/${selectedVehicle.id}/maintenance-costs/?year=${encodeURIComponent(year)}`,
        accessToken,
      );
      setAnnualCost(result);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Annual costs could not be loaded.",
      );
    } finally {
      setAnalyticsLoading(false);
    }
  }

  async function signOut() {
    setError("");
    const { error: authError } = await client.auth.signOut();
    if (authError) {
      setError(authError.message);
    }
  }

  const menu =
    role === "owner"
      ? [
          { id: "vehicles" as const, label: "My garage" },
          { id: "maintenance" as const, label: "Maintenance" },
          { id: "analytics" as const, label: "Cost analytics" },
        ]
      : [
          { id: "vehicles" as const, label: "Assigned vehicles" },
          { id: "maintenance" as const, label: "Work history" },
          { id: "analytics" as const, label: "Cost analytics" },
        ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">VM</div>
          <div>
            <strong>MotorLog</strong>
            <span>Maintenance workspace</span>
          </div>
        </div>

        <div className="account-block">
          <span className="role-pill">{role}</span>
          <p title={userEmail}>{userEmail || "Signed-in account"}</p>
        </div>

        <nav className="main-nav" aria-label={`${role} dashboard`}>
          {menu.map((item) => (
            <button
              aria-current={tab === item.id ? "page" : undefined}
              className={`nav-item ${tab === item.id ? "active" : ""}`}
              key={item.id}
              onClick={() => {
                setTab(item.id);
                setError("");
                setNotice("");
              }}
              type="button"
            >
              <span className="nav-dot" aria-hidden="true" />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <p className="sidebar-hint">
            {isOwner
              ? "Your vehicles and service records stay scoped to your account."
              : "Only vehicles assigned to your mechanic account are available."}
          </p>
          <button className="button sidebar-signout" onClick={signOut} type="button">
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">{role === "owner" ? "OWNER SPACE" : "MECHANIC SPACE"}</p>
            <h1>
              {tab === "vehicles"
                ? role === "owner"
                  ? "Your garage"
                  : "Assigned vehicles"
                : tab === "maintenance"
                  ? "Maintenance history"
                  : "Annual cost analytics"}
            </h1>
          </div>
          <div className="connection-indicator">
            <span aria-hidden="true" />
            API-connected workspace
          </div>
        </header>

        <div className="content-area">
          {error && (
            <div className="alert error page-alert" role="alert">
              <span>{error}</span>
              <button onClick={() => setError("")} type="button" aria-label="Dismiss error">
                ×
              </button>
            </div>
          )}
          {notice && <p className="alert success page-alert" role="status">{notice}</p>}

          {tab === "vehicles" && (
            <section className="vehicle-layout">
              <div className="panel vehicle-list-panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">{role === "owner" ? "GARAGE" : "WORK QUEUE"}</p>
                    <h2>{role === "owner" ? "Vehicles" : "Assigned to you"}</h2>
                  </div>
                  {isOwner && (
                    <button className="button primary" onClick={startVehicleCreate} type="button">
                      Add vehicle
                    </button>
                  )}
                </div>
                {vehicleLoading ? (
                  <LoadingState label="Loading vehicles…" />
                ) : vehicles.length === 0 ? (
                  <EmptyState
                    title={isOwner ? "Your garage is empty" : "No vehicles assigned"}
                    description={
                      isOwner
                        ? "Register a vehicle to start tracking maintenance."
                        : "Ask an administrator to assign vehicles to your mechanic account."
                    }
                  />
                ) : (
                  <div className="vehicle-list">
                    {vehicles.map((vehicle) => (
                      <button
                        className={`vehicle-row ${selectedVehicleId === vehicle.id ? "selected" : ""}`}
                        key={vehicle.id}
                        onClick={() => {
                          setSelectedVehicleId(vehicle.id);
                          setVehicleEditor(null);
                          setError("");
                          setNotice("");
                        }}
                        type="button"
                      >
                        <span className="vehicle-avatar" aria-hidden="true">
                          {vehicle.plate.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="vehicle-row-copy">
                          <strong>{vehicle.plate}</strong>
                          <small>{vehicle.model}</small>
                        </span>
                        <span className="row-chevron" aria-hidden="true">›</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="panel vehicle-detail-panel">
                {vehicleEditor ? (
                  <div>
                    <p className="eyebrow">{vehicleEditor === "create" ? "NEW VEHICLE" : "VEHICLE DETAILS"}</p>
                    <h2>{vehicleEditor === "create" ? "Register a vehicle" : "Edit vehicle"}</h2>
                    <form className="form-stack" onSubmit={saveVehicle}>
                      <label>
                        Plate number
                        <input
                          autoComplete="off"
                          maxLength={20}
                          onChange={(event) =>
                            setVehicleForm((current) => ({
                              ...current,
                              plate: event.target.value,
                            }))
                          }
                          required
                          value={vehicleForm.plate}
                        />
                      </label>
                      <label>
                        Make and model
                        <input
                          maxLength={100}
                          onChange={(event) =>
                            setVehicleForm((current) => ({
                              ...current,
                              model: event.target.value,
                            }))
                          }
                          required
                          value={vehicleForm.model}
                        />
                      </label>
                      <div className="form-actions">
                        <button className="button primary" disabled={busy} type="submit">
                          {busy ? "Saving…" : "Save vehicle"}
                        </button>
                        <button
                          className="button secondary"
                          onClick={() => setVehicleEditor(null)}
                          type="button"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                ) : selectedVehicle ? (
                  <>
                    <div className="vehicle-detail-header">
                      <div className="vehicle-avatar large" aria-hidden="true">
                        {selectedVehicle.plate.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="eyebrow">VEHICLE PROFILE</p>
                        <h2>{selectedVehicle.plate}</h2>
                        <p className="muted">{selectedVehicle.model}</p>
                      </div>
                    </div>
                    <div className="detail-grid">
                      <div className="detail-tile">
                        <span>Vehicle ID</span>
                        <strong>#{selectedVehicle.id}</strong>
                      </div>
                      <div className="detail-tile">
                        <span>Service records</span>
                        <strong>{services.length}</strong>
                      </div>
                    </div>
                    <div className="panel-actions">
                      <button
                        className="button secondary"
                        onClick={() => setTab("maintenance")}
                        type="button"
                      >
                        View maintenance
                      </button>
                      {isOwner && (
                        <>
                          <button className="button secondary" onClick={startVehicleEdit} type="button">
                            Edit vehicle
                          </button>
                          <button
                            className="button danger-outline"
                            disabled={busy}
                            onClick={deleteVehicle}
                            type="button"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <EmptyState
                    title="Select a vehicle"
                    description="Choose a vehicle from the list to view its details."
                  />
                )}
              </div>
            </section>
          )}

          {tab === "maintenance" && (
            <section className="maintenance-layout">
              <div className="panel service-form-panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">{editingServiceId ? "EDIT RECORD" : "SERVICE ENTRY"}</p>
                    <h2>{editingServiceId ? "Update service" : "Record maintenance"}</h2>
                  </div>
                </div>
                {!selectedVehicle ? (
                  <EmptyState
                    title="Choose a vehicle first"
                    description="Select an assigned vehicle from the vehicle menu before recording service."
                  />
                ) : (
                  <>
                    <p className="selected-vehicle-label">
                      For <strong>{selectedVehicle.plate}</strong> · {selectedVehicle.model}
                    </p>
                    <form className="form-stack" onSubmit={saveService}>
                      <label>
                        Service date
                        <input
                          onChange={(event) =>
                            setServiceForm((current) => ({
                              ...current,
                              service_date: event.target.value,
                            }))
                          }
                          required
                          type="date"
                          value={serviceForm.service_date}
                        />
                      </label>
                      <label>
                        Odometer (km)
                        <input
                          min="0"
                          onChange={(event) =>
                            setServiceForm((current) => ({
                              ...current,
                              km: event.target.value,
                            }))
                          }
                          required
                          step="1"
                          type="number"
                          value={serviceForm.km}
                        />
                      </label>
                      <label>
                        Maintenance cost
                        <input
                          min="0"
                          onChange={(event) =>
                            setServiceForm((current) => ({
                              ...current,
                              cost: event.target.value,
                            }))
                          }
                          required
                          step="0.01"
                          type="number"
                          value={serviceForm.cost}
                        />
                      </label>
                      <div className="form-actions">
                        <button className="button primary" disabled={busy} type="submit">
                          {busy
                            ? "Saving…"
                            : editingServiceId
                              ? "Update record"
                              : "Add service"}
                        </button>
                        {editingServiceId !== null && (
                          <button
                            className="button secondary"
                            onClick={startServiceCreate}
                            type="button"
                          >
                            Cancel edit
                          </button>
                        )}
                      </div>
                    </form>
                  </>
                )}
              </div>

              <div className="panel timeline-panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">VEHICLE LOG</p>
                    <h2>Maintenance timeline</h2>
                  </div>
                  {selectedVehicle && <span className="count-pill">{services.length} records</span>}
                </div>
                {!selectedVehicle ? (
                  <EmptyState title="No vehicle selected" description="Select a vehicle to view its maintenance history." />
                ) : serviceLoading ? (
                  <LoadingState label="Loading maintenance history…" />
                ) : services.length === 0 ? (
                  <EmptyState
                    title="No maintenance recorded"
                    description="Add the first service record to build this vehicle’s timeline."
                  />
                ) : (
                  <div className="timeline">
                    {services.map((service) => (
                      <article className="timeline-item" key={service.id}>
                        <span className="timeline-marker" aria-hidden="true" />
                        <div className="timeline-card">
                          <div className="timeline-topline">
                            <div>
                              <p className="timeline-date">{displayDate(service.service_date)}</p>
                              <h3>{service.km.toLocaleString()} km</h3>
                            </div>
                            <span className="cost-chip">{money(service.cost)}</span>
                          </div>
                          <p className="next-date">
                            Next service <strong>{displayDate(service.next_service_date)}</strong>
                          </p>
                          <div className="timeline-actions">
                            <button
                              className="text-button"
                              onClick={() => startServiceEdit(service)}
                              type="button"
                            >
                              Edit record
                            </button>
                            {isOwner && (
                              <button
                                className="text-button destructive"
                                disabled={busy}
                                onClick={() => deleteService(service)}
                                type="button"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === "analytics" && (
            <section className="analytics-layout">
              <div className="panel analytics-controls">
                <p className="eyebrow">COST REPORT</p>
                <h2>Annual maintenance costs</h2>
                {!selectedVehicle ? (
                  <EmptyState
                    title="No vehicle available"
                    description="Select or register a vehicle before requesting its annual cost total."
                  />
                ) : (
                  <>
                    <p className="muted">
                      Calculate the recorded service costs for {selectedVehicle.plate}.
                    </p>
                    <form className="analytics-form" onSubmit={loadAnnualCost}>
                      <label>
                        Year
                        <input
                          inputMode="numeric"
                          max="9999"
                          min="1"
                          onChange={(event) => setYear(event.target.value)}
                          required
                          type="number"
                          value={year}
                        />
                      </label>
                      <button className="button primary" disabled={analyticsLoading} type="submit">
                        {analyticsLoading ? "Calculating…" : "Calculate total"}
                      </button>
                    </form>
                  </>
                )}
              </div>

              <div className="panel analytics-result">
                {analyticsLoading ? (
                  <LoadingState label="Calculating annual costs…" />
                ) : annualCost ? (
                  <>
                    <p className="eyebrow">{annualCost.year} ANNUAL TOTAL</p>
                    <p className="metric-value">{money(annualCost.total_maintenance_cost)}</p>
                    <p className="muted">
                      Total maintenance cost for {selectedVehicle?.plate ?? "this vehicle"}.
                    </p>
                    <div className="metric-footer">
                      <span>Vehicle</span>
                      <strong>{selectedVehicle?.plate ?? `#${annualCost.vehicle_id}`}</strong>
                    </div>
                  </>
                ) : (
                  <EmptyState
                    title="No report yet"
                    description="Choose a year and calculate the annual maintenance total."
                  />
                )}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="inline-state" aria-live="polite">
      <span className="spinner small" />
      <span>{label}</span>
    </div>
  );
}

function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon" aria-hidden="true">○</span>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}
