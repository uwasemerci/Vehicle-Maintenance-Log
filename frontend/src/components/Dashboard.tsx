"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

import { AdminPanel } from "@/components/AdminPanel";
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

type DashboardPage =
  | "overview"
  | "vehicles"
  | "detail"
  | "services"
  | "analytics"
  | "admin";
type VehicleEditor = "create" | "edit" | null;
type DashboardProps = {
  accessToken: string;
  client: SupabaseClient;
  role: AppRole;
  userEmail: string;
};

const blankVehicleForm = { plate: "", model: "" };
const blankServiceForm = { service_date: "", km: "", cost: "" };
const currentYear = new Date().getFullYear();

function displayDate(value: string | null) {
  if (!value) {
    return "Not scheduled";
  }
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function money(value: number | string) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `RWF ${new Intl.NumberFormat("en-GB", {
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }).format(amount)}`
    : `RWF ${value}`;
}

function number(value: number) {
  return new Intl.NumberFormat("en-GB").format(value);
}

function vehicleStatus(vehicle: Vehicle, records: ServiceRecord[]) {
  const latest = records
    .filter((record) => record.vehicle === vehicle.id)
    .reduce<ServiceRecord | null>(
      (current, record) =>
        !current ||
        record.service_date > current.service_date ||
        (record.service_date === current.service_date && record.km > current.km)
          ? record
          : current,
      null,
    );
  if (!latest) {
    return { label: "No history", tone: "neutral", latest: null };
  }
  const daysUntil = Math.ceil(
    (Date.parse(`${latest.next_service_date}T00:00:00Z`) -
      Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) /
      86_400_000,
  );
  if (daysUntil < 0) {
    return { label: "Overdue", tone: "overdue", latest };
  }
  if (daysUntil <= 30) {
    return { label: "Due soon", tone: "due", latest };
  }
  return { label: "Up to date", tone: "good", latest };
}

function exportCsv(rows: Array<{ vehicle: Vehicle; total: number }>, year: number) {
  const escape = (value: string | number) =>
    `"${String(value).replace(/"/g, '""').replace(/^[=+@-]/, "'$&")}"`;
  const content = [
    "Vehicle,Plate,Year,Annual maintenance cost (RWF)",
    ...rows.map(({ vehicle, total }) =>
      [vehicle.model, vehicle.plate, year, total].map(escape).join(","),
    ),
  ].join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
  link.download = `maintenance-costs-${year}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function Dashboard({
  accessToken,
  client,
  role,
  userEmail,
}: DashboardProps) {
  const isOwner = role === "owner";
  const isAdmin = role === "admin";
  const canManageVehicles = isOwner || isAdmin;
  const [page, setPage] = useState<DashboardPage>("overview");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [servicesByVehicle, setServicesByVehicle] = useState<
    Record<number, ServiceRecord[]>
  >({});
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [vehicleLoading, setVehicleLoading] = useState(true);
  const [serviceHistoryLoading, setServiceHistoryLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [year, setYear] = useState(currentYear);
  const [vehicleEditor, setVehicleEditor] = useState<VehicleEditor>(null);
  const [vehicleForm, setVehicleForm] = useState(blankVehicleForm);
  const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
  const [serviceVehicleId, setServiceVehicleId] = useState<number | null>(null);
  const [serviceForm, setServiceForm] = useState(blankServiceForm);
  const [annualCost, setAnnualCost] = useState<AnnualCost | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const services = useMemo(
    () => Object.values(servicesByVehicle).flat(),
    [servicesByVehicle],
  );
  const selectedVehicle =
    vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ?? null;
  const latestServices = useMemo(
    () =>
      [...services].sort(
        (left, right) =>
          right.service_date.localeCompare(left.service_date) ||
          right.km - left.km ||
          right.id - left.id,
      ),
    [services],
  );
  const costsByVehicle = useMemo(
    () =>
      vehicles
        .map((vehicle) => ({
          vehicle,
          total: services
            .filter(
              (record) =>
                record.vehicle === vehicle.id &&
                record.service_date.startsWith(String(year)),
            )
            .reduce((sum, record) => sum + Number(record.cost), 0),
        }))
        .sort((left, right) => right.total - left.total),
    [services, vehicles, year],
  );
  const yearTotal = costsByVehicle.reduce((sum, row) => sum + row.total, 0);
  const attentionVehicles = vehicles.filter((vehicle) =>
    ["Overdue", "Due soon"].includes(vehicleStatus(vehicle, services).label),
  );

  useEffect(() => {
    let active = true;

    async function loadWorkspace() {
      try {
        const result = await backendFetch<Vehicle[]>("vehicles/", accessToken);
        if (!active) {
          return;
        }
        setVehicles(result);
        setServicesByVehicle(
          Object.fromEntries(result.map((vehicle) => [vehicle.id, []])),
        );
        setSelectedVehicleId((current) =>
          current && result.some((vehicle) => vehicle.id === current)
            ? current
            : result[0]?.id ?? null,
        );
        setServiceVehicleId((current) =>
          current && result.some((vehicle) => vehicle.id === current)
            ? current
            : result[0]?.id ?? null,
        );
        setVehicleLoading(false);
        if (result.length === 0) {
          setServiceHistoryLoading(false);
          return;
        }

        await Promise.all(
          result.map(async (vehicle) => {
            try {
              const history = await backendFetch<ServiceRecord[]>(
                `vehicles/${vehicle.id}/services/`,
                accessToken,
              );
              if (active) {
                setServicesByVehicle((current) => ({
                  ...current,
                  [vehicle.id]: history,
                }));
              }
            } catch (requestError) {
              if (active) {
                const message =
                  requestError instanceof Error
                    ? requestError.message
                    : "Maintenance history could not be loaded.";
                setError((current) =>
                  current || `${vehicle.plate}: ${message}`,
                );
              }
            }
          }),
        );
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Workspace data could not be loaded.",
          );
          setServiceHistoryLoading(false);
        }
      } finally {
        if (active) {
          setVehicleLoading(false);
          setServiceHistoryLoading(false);
        }
      }
    }

    void loadWorkspace();
    return () => {
      active = false;
    };
  }, [accessToken]);

  function navigate(nextPage: DashboardPage) {
    setPage(nextPage);
    setError("");
    setNotice("");
    if (nextPage !== "detail") {
      setVehicleEditor(null);
    }
  }

  function openVehicle(vehicleId: number) {
    setSelectedVehicleId(vehicleId);
    setPage("detail");
    setVehicleEditor(null);
    setError("");
    setNotice("");
  }

  function startVehicleCreate() {
    setVehicleForm(blankVehicleForm);
    setVehicleEditor("create");
    setError("");
    setNotice("");
  }

  function startVehicleEdit() {
    if (!selectedVehicle) {
      return;
    }
    setVehicleForm({
      plate: selectedVehicle.plate,
      model: selectedVehicle.model,
    });
    setVehicleEditor("edit");
    setError("");
    setNotice("");
  }

  async function saveVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageVehicles) {
      setError("Only owners and platform admins can register or edit vehicles.");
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
          current.map((vehicle) => (vehicle.id === updated.id ? updated : vehicle)),
        );
        setNotice("Vehicle details updated.");
      } else {
        const created = await backendFetch<Vehicle>("vehicles/", accessToken, {
          method: "POST",
          body: vehicleForm,
        });
        setVehicles((current) =>
          [...current, created].sort((a, b) => a.model.localeCompare(b.model)),
        );
        setServicesByVehicle((current) => ({ ...current, [created.id]: [] }));
        setSelectedVehicleId(created.id);
        setServiceVehicleId(created.id);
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
    if (!canManageVehicles || !selectedVehicle) {
      return;
    }
    if (!window.confirm(`Delete vehicle ${selectedVehicle.plate}?`)) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await backendFetch<void>(`vehicles/${selectedVehicle.id}/`, accessToken, {
        method: "DELETE",
      });
      const remaining = vehicles.filter(
        (vehicle) => vehicle.id !== selectedVehicle.id,
      );
      setVehicles(remaining);
      setServicesByVehicle((current) => {
        const next = { ...current };
        delete next[selectedVehicle.id];
        return next;
      });
      setSelectedVehicleId(remaining[0]?.id ?? null);
      setServiceVehicleId(remaining[0]?.id ?? null);
      setPage("vehicles");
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

  function startServiceCreate(vehicleId = selectedVehicleId) {
    setServiceForm(blankServiceForm);
    setEditingServiceId(null);
    setServiceVehicleId(vehicleId ?? vehicles[0]?.id ?? null);
    setError("");
    setNotice("");
    navigate("services");
  }

  function startServiceEdit(service: ServiceRecord) {
    setServiceForm({
      service_date: service.service_date,
      km: String(service.km),
      cost: service.cost,
    });
    setEditingServiceId(service.id);
    setServiceVehicleId(service.vehicle);
    setError("");
    setNotice("");
    navigate("services");
  }

  async function reloadServices(vehicleId: number) {
    const result = await backendFetch<ServiceRecord[]>(
      `vehicles/${vehicleId}/services/`,
      accessToken,
    );
    setServicesByVehicle((current) => ({ ...current, [vehicleId]: result }));
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (serviceVehicleId === null) {
      setError("Select an available vehicle first.");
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
          `vehicles/${serviceVehicleId}/services/`,
          accessToken,
          { method: "POST", body: payload },
        );
        setNotice("Maintenance record added.");
      }
      await reloadServices(serviceVehicleId);
      setEditingServiceId(null);
      setServiceForm(blankServiceForm);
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
    if (!canManageVehicles) {
      setError("Only owners and platform admins can delete maintenance records.");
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
      await reloadServices(service.vehicle);
      if (editingServiceId === service.id) {
        setEditingServiceId(null);
        setServiceForm(blankServiceForm);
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
      setError("Select a vehicle to verify its annual costs.");
      return;
    }
    setAnalyticsLoading(true);
    setError("");
    setAnnualCost(null);
    try {
      const result = await backendFetch<AnnualCost>(
        `vehicles/${selectedVehicle.id}/maintenance-costs/?year=${year}`,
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

  const vehicleRows = vehicles
    .filter((vehicle) =>
      `${vehicle.plate} ${vehicle.model}`.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((left, right) => left.model.localeCompare(right.model));
  const serviceRows = latestServices.filter((service) => {
    const vehicle = vehicles.find((item) => item.id === service.vehicle);
    return (
      (serviceFilter === "all" || service.vehicle === Number(serviceFilter)) &&
      vehicle !== undefined
    );
  });
  const pageTitle =
    page === "overview"
      ? "Maintenance overview"
      : page === "vehicles"
        ? isOwner
          ? "My vehicles"
          : isAdmin
            ? "All vehicles"
            : "Assigned vehicles"
        : page === "detail"
          ? selectedVehicle?.model ?? "Vehicle details"
          : page === "services"
            ? "Maintenance services"
            : page === "admin"
              ? "Admin controls"
              : "Cost analytics";
  const pageDescription =
    page === "overview"
      ? isOwner
        ? "Welcome back. Here is what is happening across your garage."
        : isAdmin
          ? "Manage all vehicles and maintenance records across the platform."
          : "Review assigned vehicles and their latest maintenance."
      : page === "vehicles"
        ? "Search, review and manage vehicle information."
        : page === "detail"
          ? selectedVehicle?.plate ?? "Vehicle details"
          : page === "services"
            ? "Review service records, mileage and upcoming maintenance."
            : page === "admin"
              ? "Manage platform invoices, account profiles, and mechanic assignments."
              : "Explore annual maintenance costs across your vehicles.";

  const navigationItems: Array<[DashboardPage, string, string]> = [
    ["overview", "Overview", "▦"],
    [
      "vehicles",
      isOwner
        ? "My vehicles"
        : isAdmin
          ? "All vehicles"
          : "Assigned vehicles",
      "▤",
    ],
    [
      "services",
      isOwner
        ? "Service history"
        : isAdmin
          ? "All service history"
          : "Log & review services",
      "◷",
    ],
    ["analytics", "Cost analytics", "▥"],
  ];
  if (isAdmin) {
    navigationItems.push(["admin", "Admin controls", "◆"]);
  }

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <div className="drive-brand">
          <div className="drive-brand-mark" aria-hidden="true">D</div>
          <div>
            <strong>DriveLog</strong>
            <small>VEHICLE MAINTENANCE</small>
          </div>
        </div>
        <p className="sidebar-section-label">Workspace</p>
        <nav className="dashboard-nav" aria-label="Main navigation">
          {navigationItems.map(([id, label, icon]) => (
            <button
              className={`dashboard-nav-item ${page === id || (id === "vehicles" && page === "detail") ? "active" : ""}`}
              key={id}
              onClick={() => navigate(id)}
              type="button"
            >
              <span aria-hidden="true">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="dashboard-sidebar-bottom">
          <small>
            Vehicle Maintenance Log
            <br />
            {isOwner
              ? "Your garage and service records."
              : isAdmin
                ? "All platform vehicles and records."
                : "Only vehicles assigned to you."}
          </small>
          <button onClick={signOut} type="button">
            ↪ <span>Sign out</span>
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <p className="dashboard-crumb">
            Workspace <span>/</span> <strong>{pageTitle}</strong>
          </p>
          <div className="dashboard-profile">
            <span className="role-tag">{role}</span>
            <span className="profile-avatar" aria-hidden="true">
              {(userEmail.split("@")[0] || role).slice(0, 2).toUpperCase()}
            </span>
            <span className="profile-copy">
              <strong>{userEmail || "Signed-in user"}</strong>
              <small>
                {isOwner
                  ? "Vehicle owner"
                  : isAdmin
                    ? "Platform admin"
                    : "Assigned mechanic"}
              </small>
            </span>
            <button
              aria-label="Sign out"
              className="mobile-signout"
              onClick={() => void signOut()}
              type="button"
            >
              Sign out
            </button>
          </div>
        </header>

        <div className="dashboard-content">
          {error && (
            <div className="alert error dashboard-alert" role="alert">
              <span>{error}</span>
              <button
                aria-label="Dismiss error"
                onClick={() => setError("")}
                type="button"
              >
                ×
              </button>
            </div>
          )}
          {notice && (
            <p className="alert success dashboard-alert" role="status">
              {notice}
            </p>
          )}

          <div className="dashboard-heading">
            <div>
              <p className="eyebrow">
                {role === "owner"
                  ? "OWNER WORKSPACE"
                  : role === "admin"
                    ? "PLATFORM ADMIN"
                    : "MECHANIC WORKSPACE"}
              </p>
              <h1>{pageTitle}</h1>
              <p>{pageDescription}</p>
            </div>
            <div className="dashboard-heading-actions">
              {canManageVehicles && page === "vehicles" && (
                <button className="drive-button primary" onClick={startVehicleCreate} type="button">
                  + Add vehicle
                </button>
              )}
              {page === "overview" && vehicles.length > 0 && (
                <button
                  className="drive-button primary"
                  onClick={() => startServiceCreate()}
                  type="button"
                >
                  + Log service
                </button>
              )}
              {page === "services" && vehicles.length > 0 && (
                <button
                  className="drive-button primary"
                  onClick={() => startServiceCreate()}
                  type="button"
                >
                  + Log service
                </button>
              )}
            </div>
          </div>

          {vehicleLoading ? (
            <LoadingState label="Loading your live workspace…" />
          ) : (
            <>
              {page === "overview" && (
                <section className="dashboard-page-stack">
                  <div className="live-data-note">
                    <span aria-hidden="true">●</span>
                    Connected to your account · Live vehicle and service records
                  </div>
                  <div className="summary-grid">
                    <MetricCard
                      label={
                        isOwner
                          ? "Registered vehicles"
                          : isAdmin
                            ? "Platform vehicles"
                            : "Assigned vehicles"
                      }
                      value={number(vehicles.length)}
                      note="Vehicles in your workspace"
                      icon="▰"
                    />
                    <MetricCard
                      label="Services logged"
                      value={serviceHistoryLoading ? "…" : number(services.length)}
                      note={serviceHistoryLoading ? "Loading records" : "Recorded maintenance"}
                      icon="◷"
                    />
                    <MetricCard
                      label="Maintenance cost"
                      value={serviceHistoryLoading ? "Loading…" : money(yearTotal)}
                      note={serviceHistoryLoading ? "Calculating from live records" : `Recorded in ${year}`}
                      icon="↗"
                    />
                    <MetricCard
                      label="Attention needed"
                      value={serviceHistoryLoading ? "…" : number(attentionVehicles.length)}
                      note={serviceHistoryLoading ? "Checking reminders" : "Overdue or due within 30 days"}
                      icon="!"
                    />
                  </div>

                  <div className="overview-split">
                    <section className="drive-panel">
                      <PanelHeading
                        title="Annual maintenance costs"
                        subtitle={`Cost per vehicle · ${year} · RWF`}
                        action={
                          <button
                            className="drive-button compact"
                            onClick={() => navigate("analytics")}
                            type="button"
                          >
                            View report
                          </button>
                        }
                      />
                      <div className="panel-content">
                        {serviceHistoryLoading ? (
                          <LoadingState label="Calculating costs…" />
                        ) : (
                          <CostChart rows={costsByVehicle} />
                        )}
                      </div>
                    </section>
                    <section className="drive-panel">
                      <PanelHeading
                        title="Service reminders"
                        subtitle="Based on a six-month service interval"
                      />
                      <div className="panel-content reminder-list">
                        {serviceHistoryLoading ? (
                          <LoadingState label="Checking service dates…" />
                        ) : attentionVehicles.length ? (
                          attentionVehicles
                            .map((vehicle) => ({
                              vehicle,
                              status: vehicleStatus(vehicle, services),
                            }))
                            .sort(
                              (left, right) =>
                                (left.status.latest?.next_service_date ?? "9999").localeCompare(
                                  right.status.latest?.next_service_date ?? "9999",
                                ),
                            )
                            .map(({ vehicle, status }) => (
                              <button
                                className="reminder-row"
                                key={vehicle.id}
                                onClick={() => openVehicle(vehicle.id)}
                                type="button"
                              >
                                <span>
                                  <strong>{vehicle.model}</strong>
                                  <small>
                                    {vehicle.plate} · {displayDate(status.latest?.next_service_date ?? null)}
                                  </small>
                                </span>
                                <StatusBadge label={status.label} tone={status.tone} />
                              </button>
                            ))
                        ) : (
                          <EmptyState
                            title="All clear"
                            description="No vehicles are currently due for service."
                          />
                        )}
                      </div>
                    </section>
                  </div>

                  <section className="drive-panel">
                    <PanelHeading
                      title={
                        isOwner
                          ? "My vehicles"
                          : isAdmin
                            ? "All vehicles"
                            : "Assigned vehicles"
                      }
                      subtitle="Vehicle maintenance at a glance"
                      action={
                        <button
                          className="drive-button compact"
                          onClick={() => navigate("vehicles")}
                          type="button"
                        >
                          View all
                        </button>
                      }
                    />
                    <VehicleTable
                      vehicles={vehicles.slice(0, 5)}
                      services={services}
                      historyLoading={serviceHistoryLoading}
                      onOpen={openVehicle}
                    />
                  </section>
                </section>
              )}

              {page === "vehicles" && (
                <section className="drive-panel">
                  <PanelHeading
                    title={
                      vehicleEditor === "create"
                        ? "Register vehicle"
                        : vehicleEditor === "edit"
                          ? "Edit vehicle"
                          : "Vehicle directory"
                    }
                    subtitle={
                      vehicleEditor
                        ? "Enter the vehicle registration details."
                        : "Search and open a vehicle profile"
                    }
                  />
                  {vehicleEditor ? (
                    <form className="drive-form editor-form" onSubmit={saveVehicle}>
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
                      <div className="form-buttons">
                        <button className="drive-button primary" disabled={busy} type="submit">
                          {busy ? "Saving…" : "Save vehicle"}
                        </button>
                        <button
                          className="drive-button"
                          onClick={() => setVehicleEditor(null)}
                          type="button"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="table-toolbar">
                        <input
                          aria-label="Search vehicles"
                          className="drive-input search-input"
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder="Search by plate or model"
                          value={search}
                        />
                      </div>
                      <VehicleTable
                        vehicles={vehicleRows}
                        services={services}
                        historyLoading={serviceHistoryLoading}
                        onOpen={openVehicle}
                        emptyTitle={
                          isOwner || isAdmin
                            ? "No vehicles yet"
                            : "No vehicles assigned"
                        }
                        emptyDescription={
                          isOwner || isAdmin
                            ? "Add a vehicle to begin tracking maintenance."
                            : "Ask an administrator to assign vehicles to your account."
                        }
                      />
                    </>
                  )}
                </section>
              )}

              {page === "detail" && (
                <section className="dashboard-page-stack">
                  {!selectedVehicle ? (
                    <EmptyState
                      title="Vehicle not found"
                      description="Choose a vehicle from your available vehicles."
                    />
                  ) : vehicleEditor ? (
                    <section className="drive-panel editor-panel">
                      <PanelHeading
                        title={vehicleEditor === "create" ? "Register vehicle" : "Edit vehicle"}
                        subtitle="Vehicle details"
                      />
                      <form className="drive-form" onSubmit={saveVehicle}>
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
                        <div className="form-buttons">
                          <button className="drive-button primary" disabled={busy} type="submit">
                            {busy ? "Saving…" : "Save vehicle"}
                          </button>
                          <button
                            className="drive-button"
                            onClick={() => setVehicleEditor(null)}
                            type="button"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    </section>
                  ) : (
                    <VehicleDetail
                      vehicle={selectedVehicle}
                      services={services}
                      historyLoading={serviceHistoryLoading}
                      isOwner={canManageVehicles}
                      busy={busy}
                      onBack={() => navigate("vehicles")}
                      onEdit={startVehicleEdit}
                      onDelete={deleteVehicle}
                      onLogService={() => startServiceCreate(selectedVehicle.id)}
                      onEditService={startServiceEdit}
                      onDeleteService={deleteService}
                    />
                  )}
                </section>
              )}

              {page === "services" && (
                <section className="dashboard-page-stack">
                  <section className="drive-panel editor-panel">
                    <PanelHeading
                      title={editingServiceId ? "Update service record" : "Log maintenance"}
                      subtitle={
                        editingServiceId
                          ? "Edit the selected maintenance entry."
                          : "Record mileage and service cost."
                      }
                    />
                    {vehicles.length === 0 ? (
                      <EmptyState
                        title="No vehicle available"
                        description="Register or get assigned a vehicle before recording service."
                      />
                    ) : (
                      <form className="drive-form service-form" onSubmit={saveService}>
                        <label>
                          Vehicle
                          <select
                            disabled={editingServiceId !== null}
                            onChange={(event) => setServiceVehicleId(Number(event.target.value))}
                            required
                            value={serviceVehicleId ?? ""}
                          >
                            {vehicles.map((vehicle) => (
                              <option key={vehicle.id} value={vehicle.id}>
                                {vehicle.model} · {vehicle.plate}
                              </option>
                            ))}
                          </select>
                        </label>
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
                          Service cost (RWF)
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
                        <div className="service-form-bottom">
                          <p>
                            Next service date is calculated automatically from the
                            six-month interval.
                          </p>
                          <div className="form-buttons">
                            <button className="drive-button primary" disabled={busy} type="submit">
                              {busy ? "Saving…" : editingServiceId ? "Save changes" : "Save service"}
                            </button>
                            {editingServiceId !== null && (
                              <button
                                className="drive-button"
                                onClick={() => {
                                  setEditingServiceId(null);
                                  setServiceForm(blankServiceForm);
                                }}
                                type="button"
                              >
                                Cancel edit
                              </button>
                            )}
                          </div>
                        </div>
                      </form>
                    )}
                  </section>

                  <section className="drive-panel">
                    <PanelHeading
                      title="Service history"
                      subtitle="Maintenance records from your live account"
                    />
                    <div className="table-toolbar">
                      <select
                        aria-label="Filter services by vehicle"
                        className="drive-input"
                        onChange={(event) => setServiceFilter(event.target.value)}
                        value={serviceFilter}
                      >
                        <option value="all">All vehicles</option>
                        {vehicles.map((vehicle) => (
                          <option key={vehicle.id} value={vehicle.id}>
                            {vehicle.model} · {vehicle.plate}
                          </option>
                        ))}
                      </select>
                    </div>
                    <ServiceTable
                      rows={serviceRows}
                      vehicles={vehicles}
                      historyLoading={serviceHistoryLoading}
                      isOwner={canManageVehicles}
                      busy={busy}
                      onEdit={startServiceEdit}
                      onDelete={deleteService}
                    />
                  </section>
                </section>
              )}

              {page === "analytics" && (
                <section className="dashboard-page-stack">
                  <section className="drive-panel">
                    <PanelHeading
                      title="Annual maintenance costs"
                      subtitle="Totals grouped by vehicle and service year"
                      action={
                        <button
                          className="drive-button"
                          onClick={() => exportCsv(costsByVehicle, year)}
                          type="button"
                        >
                          Export CSV
                        </button>
                      }
                    />
                    <div className="table-toolbar analytics-toolbar">
                      <label>
                        Reporting year
                        <select
                          className="drive-input"
                          onChange={(event) => {
                            setYear(Number(event.target.value));
                            setAnnualCost(null);
                          }}
                          value={year}
                        >
                          {[currentYear, currentYear - 1, currentYear - 2].map((item) => (
                            <option key={item} value={item}>
                              {item}
                            </option>
                          ))}
                        </select>
                      </label>
                      <form className="verify-total-form" onSubmit={loadAnnualCost}>
                        <label>
                          Verify vehicle total with API
                          <select
                            className="drive-input"
                            onChange={(event) => {
                              setSelectedVehicleId(Number(event.target.value));
                              setAnnualCost(null);
                            }}
                            required
                            value={selectedVehicleId ?? ""}
                          >
                            {vehicles.map((vehicle) => (
                              <option key={vehicle.id} value={vehicle.id}>
                                {vehicle.model} · {vehicle.plate}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          className="drive-button"
                          disabled={analyticsLoading || !selectedVehicle}
                          type="submit"
                        >
                          {analyticsLoading ? "Checking…" : "Check total"}
                        </button>
                      </form>
                    </div>
                    <div className="summary-grid analytics-summary">
                      <MetricCard
                        label="Total maintenance cost"
                        value={money(yearTotal)}
                        note={`Selected year · ${year}`}
                        icon="↗"
                      />
                      <MetricCard
                        label="Services recorded"
                        value={number(
                          services.filter((service) =>
                            service.service_date.startsWith(String(year)),
                          ).length,
                        )}
                        note={`Selected year · ${year}`}
                        icon="◷"
                      />
                      <MetricCard
                        label="Average service cost"
                        value={money(
                          services.filter((service) =>
                            service.service_date.startsWith(String(year)),
                          ).length
                            ? yearTotal /
                                services.filter((service) =>
                                  service.service_date.startsWith(String(year)),
                                ).length
                            : 0,
                        )}
                        note="Per recorded service"
                        icon="▥"
                      />
                    </div>
                    {annualCost && (
                      <p className="api-verification" role="status">
                        API verified {selectedVehicle?.plate}:{" "}
                        <strong>{money(annualCost.total_maintenance_cost)}</strong>
                      </p>
                    )}
                    <div className="panel-content analytics-chart">
                      <CostChart rows={costsByVehicle} />
                    </div>
                  </section>
                  <section className="drive-panel">
                    <PanelHeading
                      title="Annual cost breakdown"
                      subtitle={`RWF · ${year}`}
                    />
                    <CostTable rows={costsByVehicle} />
                  </section>
                </section>
              )}
              {page === "admin" && isAdmin && (
                <AdminPanel accessToken={accessToken} />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function PanelHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="drive-panel-heading">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function MetricCard({
  label,
  value,
  note,
  icon,
}: {
  label: string;
  value: string;
  note: string;
  icon: string;
}) {
  return (
    <article className="drive-metric">
      <div className="drive-metric-top">
        <span>{label}</span>
        <span className="drive-metric-icon" aria-hidden="true">{icon}</span>
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function CostChart({
  rows,
}: {
  rows: Array<{ vehicle: Vehicle; total: number }>;
}) {
  const max = Math.max(1, ...rows.map((row) => row.total));
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No vehicles yet"
        description="Register or get assigned a vehicle to see the cost overview."
      />
    );
  }
  return (
    <div className="drive-chart">
      {rows.map(({ vehicle, total }) => (
        <div className="drive-bar-row" key={vehicle.id}>
          <span title={`${vehicle.model} · ${vehicle.plate}`}>{vehicle.model}</span>
          <div className="drive-bar-track">
            <div
              className="drive-bar-fill"
              style={{ width: `${(total / max) * 100}%` }}
            />
          </div>
          <strong>{number(total)}</strong>
        </div>
      ))}
    </div>
  );
}

function VehicleTable({
  vehicles,
  services,
  historyLoading = false,
  onOpen,
  emptyTitle = "No vehicles found",
  emptyDescription = "Try another search or add a vehicle.",
}: {
  vehicles: Vehicle[];
  services: ServiceRecord[];
  historyLoading?: boolean;
  onOpen: (vehicleId: number) => void;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (vehicles.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <div className="drive-table-scroll">
      <table className="drive-table">
        <thead>
          <tr>
            <th>Vehicle / plate</th>
            <th>Latest mileage</th>
            <th>Next service</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {vehicles.map((vehicle) => {
            const status = vehicleStatus(vehicle, services);
            return (
              <tr key={vehicle.id}>
                <td>
                  <span className="drive-vehicle-name">
                    <span className="drive-vehicle-icon" aria-hidden="true">▰</span>
                    <span>
                      <strong>{vehicle.model}</strong>
                      <small>{vehicle.plate}</small>
                    </span>
                  </span>
                </td>
                <td>
                  {status.latest
                    ? `${number(status.latest.km)} km`
                    : historyLoading
                      ? "Loading…"
                      : "—"}
                </td>
                <td>
                  {status.latest
                    ? displayDate(status.latest.next_service_date)
                    : historyLoading
                      ? "Loading…"
                      : "Not scheduled"}
                </td>
                <td>
                  <StatusBadge
                    label={historyLoading && !status.latest ? "Loading" : status.label}
                    tone={status.tone}
                  />
                </td>
                <td>
                  <button
                    className="drive-link"
                    onClick={() => onOpen(vehicle.id)}
                    type="button"
                  >
                    View details ›
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ServiceTable({
  rows,
  vehicles,
  historyLoading,
  isOwner,
  busy,
  onEdit,
  onDelete,
}: {
  rows: ServiceRecord[];
  vehicles: Vehicle[];
  historyLoading: boolean;
  isOwner: boolean;
  busy: boolean;
  onEdit: (service: ServiceRecord) => void;
  onDelete: (service: ServiceRecord) => void;
}) {
  if (rows.length === 0) {
    if (historyLoading) {
      return <LoadingState label="Loading maintenance history…" />;
    }
    return (
      <EmptyState
        title="No services found"
        description="Choose another vehicle or log a maintenance service."
      />
    );
  }
  return (
    <div className="drive-table-scroll">
      <table className="drive-table">
        <thead>
          <tr>
            <th>Vehicle</th>
            <th>Service date</th>
            <th>Mileage</th>
            <th>Cost (RWF)</th>
            <th>Next service</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((service) => {
            const vehicle = vehicles.find((item) => item.id === service.vehicle);
            return (
              <tr key={service.id}>
                <td>
                  <strong>{vehicle?.model ?? "Vehicle"}</strong>
                  <small>{vehicle?.plate ?? `#${service.vehicle}`}</small>
                </td>
                <td>{displayDate(service.service_date)}</td>
                <td>{number(service.km)} km</td>
                <td>{money(service.cost)}</td>
                <td>{displayDate(service.next_service_date)}</td>
                <td>
                  <div className="drive-table-actions">
                    <button className="drive-link" onClick={() => onEdit(service)} type="button">
                      Edit
                    </button>
                    {isOwner && (
                      <button
                        className="drive-link destructive"
                        disabled={busy}
                        onClick={() => onDelete(service)}
                        type="button"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VehicleDetail({
  vehicle,
  services,
  historyLoading,
  isOwner,
  busy,
  onBack,
  onEdit,
  onDelete,
  onLogService,
  onEditService,
  onDeleteService,
}: {
  vehicle: Vehicle;
  services: ServiceRecord[];
  historyLoading: boolean;
  isOwner: boolean;
  busy: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onLogService: () => void;
  onEditService: (service: ServiceRecord) => void;
  onDeleteService: (service: ServiceRecord) => void;
}) {
  const records = services
    .filter((service) => service.vehicle === vehicle.id)
    .sort(
      (left, right) =>
        right.service_date.localeCompare(left.service_date) ||
        right.km - left.km,
    );
  const status = vehicleStatus(vehicle, services);
  const statusLabel =
    historyLoading && !status.latest ? "Loading" : status.label;
  const total = records.reduce((sum, service) => sum + Number(service.cost), 0);
  return (
    <>
      <button className="drive-link back-link" onClick={onBack} type="button">
        ‹ Back to vehicles
      </button>
      <section className="drive-panel vehicle-detail-card">
        <div className="detail-heading">
          <span className="drive-vehicle-icon large" aria-hidden="true">▰</span>
          <div>
            <p className="eyebrow">VEHICLE PROFILE</p>
            <h2>{vehicle.model}</h2>
            <p>{vehicle.plate} · <StatusBadge label={statusLabel} tone={status.tone} /></p>
          </div>
          <div className="detail-actions">
            <button className="drive-button primary" onClick={onLogService} type="button">
              + Log service
            </button>
            {isOwner && (
              <>
                <button className="drive-button" onClick={onEdit} type="button">Edit vehicle</button>
                <button
                  className="drive-button danger"
                  disabled={busy}
                  onClick={onDelete}
                  type="button"
                >
                  Delete vehicle
                </button>
              </>
            )}
          </div>
        </div>
        <div className="detail-metrics">
          <MetricCard
            label="Current mileage"
            value={
              status.latest
                ? `${number(status.latest.km)} km`
                : historyLoading
                  ? "Loading…"
                  : "—"
            }
            note="Latest recorded mileage"
            icon="▰"
          />
          <MetricCard
            label="Next service"
            value={
              status.latest
                ? displayDate(status.latest.next_service_date)
                : historyLoading
                  ? "Loading…"
                  : "Not scheduled"
            }
            note="Six calendar months after service"
            icon="◷"
          />
          <MetricCard
            label="Total maintenance"
            value={money(total)}
            note="All recorded service costs"
            icon="↗"
          />
        </div>
      </section>
      <section className="drive-panel">
        <PanelHeading
          title="Service timeline"
          subtitle="Most recent maintenance first"
        />
        {historyLoading && records.length === 0 ? (
          <LoadingState label="Loading vehicle history…" />
        ) : records.length === 0 ? (
          <EmptyState
            title="No service history"
            description="Log the first maintenance service for this vehicle."
          />
        ) : (
          <div className="drive-timeline">
            {records.map((service) => (
              <article className="drive-timeline-event" key={service.id}>
                <small>{displayDate(service.service_date)}</small>
                <h3>Maintenance service</h3>
                <div className="timeline-values">
                  <span>Mileage: <strong>{number(service.km)} km</strong></span>
                  <span>Cost: <strong>{money(service.cost)}</strong></span>
                  <span>Next: <strong>{displayDate(service.next_service_date)}</strong></span>
                </div>
                <div className="drive-table-actions">
                  <button className="drive-link" onClick={() => onEditService(service)} type="button">
                    Edit record
                  </button>
                  {isOwner && (
                    <button
                      className="drive-link destructive"
                      disabled={busy}
                      onClick={() => onDeleteService(service)}
                      type="button"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function StatusBadge({ label, tone }: { label: string; tone: string }) {
  return <span className={`drive-status ${tone}`}>{label}</span>;
}

function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="drive-empty">
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}

function CostTable({
  rows,
}: {
  rows: Array<{ vehicle: Vehicle; total: number }>;
}) {
  if (rows.length === 0) {
    return <EmptyState title="No vehicles" description="No costs to report." />;
  }
  return (
    <div className="drive-table-scroll">
      <table className="drive-table">
        <thead>
          <tr><th>Vehicle</th><th>Plate</th><th>Annual cost (RWF)</th></tr>
        </thead>
        <tbody>
          {rows.map(({ vehicle, total }) => (
            <tr key={vehicle.id}>
              <td>{vehicle.model}</td>
              <td>{vehicle.plate}</td>
              <td>{number(total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="drive-loading" aria-live="polite">
      <span className="drive-spinner" />
      {label}
    </div>
  );
}
