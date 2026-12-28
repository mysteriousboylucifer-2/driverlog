
const supabase = window.supabase.createClient(
  window.DRIVELOG_CONFIG.SUPABASE_URL,
  window.DRIVELOG_CONFIG.SUPABASE_ANON_KEY
);

const RATE = 10;

function el(id) {
  return document.getElementById(id);
}

function dateTime(value) {
  return value
    ? new Date(value).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short"
      })
    : "—";
}

function currency(value) {
  return "₹" + Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2
  });
}

function message(id, text, error = false) {
  const target = el(id);
  if (!target) return;
  target.textContent = text;
  target.classList.toggle("error", error);
}

function startClock() {
  const clock = el("clock");
  if (!clock) return;

  function update() {
    clock.textContent = new Date().toLocaleString("en-IN", {
      dateStyle: "full",
      timeStyle: "medium"
    });
  }

  update();
  setInterval(update, 1000);
}

document.addEventListener("DOMContentLoaded", () => {
  startClock();

  if (el("startForm")) setupStart();
  if (el("finishForm")) setupFinish();
  if (el("recordsBody")) setupRecords();
});

// ---------------- START JOURNEY ----------------

function setupStart() {
  el("startForm").addEventListener("submit", async event => {
    event.preventDefault();

    const initialKm = Number(el("initialKm").value);

    if (!Number.isFinite(initialKm) || initialKm < 0) {
      return message("startMessage", "Enter a valid KM reading.", true);
    }

    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    button.textContent = "Saving...";

    try {
      const { data, error } = await supabase
        .from("trips")
        .insert({ initial_km: initialKm })
        .select("id")
        .single();

      if (error) throw error;

      event.currentTarget.reset();

      message(
        "startMessage",
        `Journey started successfully! Your Trip ID is #${data.id}.`
      );

    } catch (error) {
      message("startMessage", error.message, true);
    } finally {
      button.disabled = false;
      button.textContent = "Start Journey →";
    }
  });
}

// ---------------- COMPLETE JOURNEY ----------------

let pendingTrips = [];

async function setupFinish() {
  const select = el("pendingTrip");

  try {
    const { data, error } = await supabase
      .from("trips")
      .select("id, initial_km, departure_at")
      .is("final_km", null)
      .order("departure_at", { ascending: false });

    if (error) throw error;

    pendingTrips = data || [];

    select.innerHTML = '<option value="">Select a journey</option>';

    pendingTrips.forEach(trip => {
      const option = document.createElement("option");
      option.value = trip.id;
      option.textContent =
        `Trip #${trip.id} | ${trip.initial_km} KM | ${dateTime(trip.departure_at)}`;

      select.appendChild(option);
    });

    if (!pendingTrips.length) {
      select.innerHTML = '<option value="">No open journeys</option>';
    }

  } catch (error) {
    select.innerHTML = '<option value="">Database error</option>';
    message("finishMessage", error.message, true);
  }

  select.addEventListener("change", () => {
    const trip = pendingTrips.find(
      t => String(t.id) === select.value
    );

    const info = el("tripInfo");

    if (!trip) {
      info.textContent = "";
      el("finalKm").removeAttribute("min");
      return;
    }

    info.textContent =
      `Trip #${trip.id} | Initial: ${trip.initial_km} KM | Departure: ${dateTime(trip.departure_at)}`;

    el("finalKm").min = trip.initial_km;
  });

  el("finishForm").addEventListener("submit", async event => {
    event.preventDefault();

    const trip = pendingTrips.find(
      t => String(t.id) === select.value
    );

    if (!trip) {
      return message("finishMessage", "Select a journey first.", true);
    }

    const finalKm = Number(el("finalKm").value);
    const toll = Number(el("tollCharges").value);

    if (!Number.isFinite(finalKm) || finalKm < trip.initial_km) {
      return message(
        "finishMessage",
        "Final KM cannot be below initial KM.",
        true
      );
    }

    if (!Number.isFinite(toll) || toll < 0) {
      return message("finishMessage", "Enter valid toll charges.", true);
    }

    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    button.textContent = "Saving...";

    try {
      const { data, error } = await supabase
        .from("trips")
        .update({
          final_km: finalKm,
          toll_charges: toll
        })
        .eq("id", trip.id)
        .is("final_km", null)
        .select("id")
        .single();

      if (error) throw error;
      if (!data) throw new Error("Journey was not updated.");

      const distance = finalKm - trip.initial_km;
      const fuel = distance * RATE;

      message(
        "finishMessage",
        `Trip #${trip.id} completed! Distance: ${distance} KM | Fuel: ${currency(fuel)}`
      );

      event.currentTarget.reset();
      el("tripInfo").textContent = "";

      await setupFinish();

    } catch (error) {
      message("finishMessage", error.message, true);
    } finally {
      button.disabled = false;
      button.textContent = "Complete Journey →";
    }
  });
}

// ---------------- DATABASE RECORDS ----------------

function setupRecords() {
  el("refreshBtn").addEventListener("click", loadRecords);
  loadRecords();
}

async function loadRecords() {
  const body = el("recordsBody");

  body.innerHTML =
    '<tr><td colspan="9">Loading records...</td></tr>';

  try {
    const { data, error } = await supabase
      .from("trips")
      .select("*")
      .order("departure_at", { ascending: false });

    if (error) throw error;

    const trips = data || [];
    const completed = trips.filter(t => t.final_km !== null);

    const totalDistance = completed.reduce(
      (sum, t) => sum + Number(t.total_distance), 0
    );

    const totalFuel = completed.reduce(
      (sum, t) => sum + Number(t.fuel_cost), 0
    );

    const totalToll = completed.reduce(
      (sum, t) => sum + Number(t.toll_charges), 0
    );

    el("statTrips").textContent = trips.length;
    el("statDistance").textContent =
      totalDistance.toLocaleString("en-IN") + " KM";
    el("statFuel").textContent = currency(totalFuel);
    el("statToll").textContent = currency(totalToll);

    if (!trips.length) {
      body.innerHTML =
        '<tr><td colspan="9">No journey records found.</td></tr>';
      return;
    }

    body.innerHTML = trips.map(t => {
      const done = t.final_km !== null;

      return `
        <tr>
          <td><strong>#${t.id}</strong></td>
          <td>${t.initial_km}</td>
          <td>${dateTime(t.departure_at)}</td>
          <td>${done ? t.final_km : "—"}</td>
          <td>${dateTime(t.arrival_at)}</td>
          <td>${done ? t.total_distance + " KM" : "—"}</td>
          <td>${done ? currency(t.fuel_cost) : "—"}</td>
          <td>${done ? currency(t.toll_charges) : "—"}</td>
          <td>
            <span class="status ${done ? "done" : "pending"}">
              ${done ? "Completed" : "In Progress"}
            </span>
          </td>
        </tr>
      `;
    }).join("");

    message("recordsMessage", "");

  } catch (error) {
    body.innerHTML =
      '<tr><td colspan="9">Unable to load database records.</td></tr>';

    message("recordsMessage", error.message, true);
  }
}
