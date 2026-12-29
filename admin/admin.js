"use strict";

const config = window.TOTO_CONFIG || {};
const main = document.getElementById("main");
const signOutButton = document.getElementById("signOut");
const DEFAULT_CENTER = [23.87, 88.2];
const PAGE_SIZE = 50;

let db = null;
let tab = "overview";

// ---------- Helpers ----------

// Text always goes in as text, never as HTML, because drivers type their own names.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const MESSAGES = {
  admin_only: "This account is not an admin.",
  boundary_needs_3_points: "Mark at least 3 points on the map.",
  boundary_lines_cross: "The boundary lines cross each other. Undo and mark the points in order.",
  name_and_district_required: "Enter the area name and district.",
  cannot_suspend_yourself: "You cannot suspend your own account.",
  no_email_login: "This driver signs in by phone, so there is no password to reset.",
  driver_not_found: "This driver cannot be changed here.",
};

let toastTimer;
function toast(text, bad = false) {
  const box = document.getElementById("toast");
  box.textContent = text;
  box.className = bad ? "bad" : "";
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), 4000);
}

const friendly = (error) => MESSAGES[error.message] || error.message || "Something went wrong.";

async function call(name, params) {
  const { data, error } = await db.rpc(name, params);
  if (error) throw error;
  return data;
}

// Runs a button's action once at a time and shows any error
async function run(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    toast(friendly(error), true);
  } finally {
    button.disabled = false;
  }
}

const when = (value) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

const tag = (text, color = "") => el("span", { class: `tag ${color}` }, text);

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------- Sign in ----------

function showLogin(message = "") {
  signOutButton.hidden = true;
  const email = el("input", { type: "email", autocomplete: "username", required: true });
  const password = el("input", {
    type: "password", autocomplete: "current-password", required: true,
  });
  const error = el("p", { class: "error", role: "alert" }, message);
  const button = el("button", { class: "main" }, "Sign In");
  main.replaceChildren(
    el("form", {
      class: "card login",
      onsubmit: async (event) => {
        event.preventDefault();
        button.disabled = true;
        error.textContent = "";
        const result = await db.auth.signInWithPassword({
          email: email.value.trim(), password: password.value,
        });
        button.disabled = false;
        if (result.error) error.textContent = result.error.message;
        else await start();
      },
    },
    el("h2", {}, "Admin sign in"),
    el("label", {}, "Email", email),
    el("label", {}, "Password", password),
    button, error),
  );
}

async function start() {
  const { data } = await db.auth.getSession();
  if (!data.session) return showLogin();
  try {
    if (!(await call("is_admin"))) {
      await db.auth.signOut();
      return showLogin(MESSAGES.admin_only);
    }
  } catch (error) {
    return showLogin(friendly(error));
  }
  signOutButton.hidden = false;
  await show(tab);
}

// ---------- Tabs ----------

const TABS = {
  overview: ["Overview", overview],
  drivers: ["Drivers", drivers],
  reports: ["Reports", reports],
  areas: ["Service Areas", areas],
  activity: ["Activity", activity],
};

async function show(name) {
  tab = name;
  const view = el("section", {}, el("p", { class: "muted" }, "Loading…"));
  main.replaceChildren(
    el("nav", { "aria-label": "Sections" }, ...Object.entries(TABS).map(([key, [title]]) =>
      el("button", {
        onclick: () => show(key), ...(key === name ? { "aria-current": "page" } : {}),
      }, title))),
    view,
  );
  try {
    await TABS[name][1](view);
  } catch (error) {
    view.replaceChildren(
      el("p", { class: "error" }, friendly(error)),
      el("button", { onclick: () => show(name) }, "Try Again"),
    );
  }
}

async function overview(view) {
  const s = await call("admin_stats");
  const stat = (value, label) => el("div", { class: "card" }, el("b", {}, String(value)), el("span", {}, label));
  view.replaceChildren(el("div", { class: "stats" },
    stat(s.available, "Drivers available now"),
    stat(s.waiting ?? 0, "Waiting for approval"),
    stat(s.drivers, "Registered drivers"),
    stat(s.suspended, "Suspended drivers"),
    stat(s.calls_today, "Call taps today"),
    stat(s.calls_7d, "Call taps in 7 days"),
    stat(s.open_reports, "Reports to handle")));
}

async function drivers(view) {
  let offset = 0;
  let query = "";
  const list = el("div");
  const count = el("p", { class: "muted" });
  const search = el("input", {
    class: "grow", type: "search", placeholder: "Name, phone, email or village",
    "aria-label": "Search drivers",
  });
  const more = el("button", { onclick: () => run(more, load) }, "Load More");

  async function load() {
    const data = await call("admin_list_drivers", {
      p_search: query, p_limit: PAGE_SIZE, p_offset: offset,
    });
    offset += data.drivers.length;
    list.append(...data.drivers.map(card));
    count.textContent = data.total
      ? plural(data.total, "driver")
      : query ? "No driver matches this search." : "No drivers have registered yet.";
    more.hidden = offset >= data.total;
  }

  async function reload() {
    offset = 0;
    query = search.value.trim();
    list.replaceChildren();
    await load();
  }

  function card(d) {
    const action = (label, name, danger, question) => {
      const button = el("button", {
        class: danger ? "danger" : "",
        onclick: () => {
          if (question && !confirm(question)) return;
          run(button, async () => {
            await call("admin_update_driver", { p_driver_id: d.id, p_action: name });
            toast("Saved");
            await reload();
          });
        },
      }, label);
      return button;
    };
    return el("div", { class: "card row" },
      el("div", { class: "grow" },
        el("div", { class: "name" }, d.display_name,
          d.is_suspended ? tag("Suspended", "red")
            : tag(d.status || "offline", d.status === "available" ? "green" : ""),
          d.is_verified ? tag("Approved", "green") : tag("Waiting for approval", "amber")),
        el("div", {}, d.phone && el("a", { href: `tel:${d.phone}` }, d.phone),
          d.vehicle_number && ` · ${d.vehicle_number}`),
        d.email && el("div", { class: "muted" }, d.email),
        el("div", { class: "muted" },
          [d.village_locality, d.area && `Area: ${d.area}`].filter(Boolean).join(" · ")),
        el("div", { class: "muted" },
          `${plural(d.calls, "call tap")} · ${plural(d.reports, "report")} · Joined ${when(d.created_at)}`)),
      d.is_verified
        ? action("Remove Approval", "unverify", false,
          `Remove approval from ${d.display_name}? Passengers will no longer see this driver.`)
        : action("Approve", "verify", false,
          `Did you call ${d.phone} and confirm it belongs to ${d.display_name}?`),
      d.email && resetButton(d),
      d.is_suspended
        ? action("Unsuspend", "unsuspend")
        : action("Suspend", "suspend", true,
          `Suspend ${d.display_name}? Passengers will no longer see this driver.`));
  }

  function resetButton(d) {
    const button = el("button", {
      onclick: () => {
        if (!confirm(`Give ${d.display_name} a new password? The old one stops working.`)) return;
        run(button, async () => {
          const password = await call("admin_reset_password", { p_driver_id: d.id });
          alert(`New password for ${d.display_name}:\n\n${password}\n\nTell the driver by phone. It is shown only once.`);
        });
      },
    }, "Reset Password");
    return button;
  }

  const submit = el("button", { class: "main" }, "Search");
  view.replaceChildren(
    el("form", {
      class: "row", onsubmit: (e) => { e.preventDefault(); run(submit, reload); },
    }, search, submit),
    count, list, more);
  await load();
}

async function reports(view) {
  const filter = el("select", { "aria-label": "Report status", onchange: () => run(filter, load) },
    ...[["open", "Open"], ["reviewing", "Reviewing"], ["resolved", "Resolved"],
      ["dismissed", "Dismissed"], ["", "All"]].map(([value, text]) => el("option", { value }, text)));
  const list = el("div");

  async function load() {
    const rows = await call("admin_list_reports", { p_status: filter.value || null });
    list.replaceChildren(...(rows.length ? rows.map(card)
      : [el("p", { class: "muted" }, "No reports here.")]));
  }

  function card(r) {
    const status = el("select", {
      "aria-label": "Change status",
      onchange: () => run(status, async () => {
        await call("admin_set_report_status", { p_report_id: r.id, p_status: status.value });
        toast("Saved");
        await load();
      }),
    }, ...["open", "reviewing", "resolved", "dismissed"].map((value) =>
      el("option", { value, selected: value === r.status }, value[0].toUpperCase() + value.slice(1))));
    const suspend = el("button", {
      class: "danger",
      onclick: () => {
        if (!confirm(`Suspend ${r.driver_name}? Passengers will no longer see this driver.`)) return;
        run(suspend, async () => {
          await call("admin_update_driver", { p_driver_id: r.driver_id, p_action: "suspend" });
          toast("Driver suspended");
          await load();
        });
      },
    }, "Suspend Driver");
    return el("div", { class: "card row" },
      el("div", { class: "grow" },
        el("div", { class: "name" }, r.reason),
        el("div", {}, `${r.driver_name} · ${r.driver_phone || ""}`,
          r.is_suspended && tag("Suspended", "red")),
        el("div", { class: "muted" },
          `${when(r.created_at)} · ${plural(r.driver_reports, "report")} about this driver`)),
      status, r.is_suspended ? null : suspend);
  }

  view.replaceChildren(el("div", { class: "row" }, filter), el("br"), list);
  await load();
}

// ---------- Service areas ----------

const pointsOf = (area) =>
  area && area.boundary
    ? area.boundary.coordinates[0].slice(0, -1).map(([lng, lat]) => [lat, lng]) : [];

async function areas(view) {
  const rows = await call("admin_list_areas");
  view.replaceChildren(
    el("div", { class: "row" },
      el("p", { class: "muted grow" },
        "Passengers inside a boundary see its name. Drivers get the area where they go Available. Nobody is blocked outside."),
      el("button", { class: "main", onclick: () => editArea(view, null, rows) }, "Add Area")),
    ...(rows.length ? rows.map((a) => el("div", { class: "card row" },
      el("div", { class: "grow" },
        el("div", { class: "name" }, a.name, a.is_active ? tag("Active", "green") : tag("Off")),
        el("div", { class: "muted" }, [a.gram_panchayat, a.district].filter(Boolean).join(" · ")),
        el("div", { class: "muted" },
          `${a.boundary ? `${a.sq_km} sq km` : "No boundary drawn"} · ${plural(a.drivers, "driver")}`)),
      el("button", { onclick: () => editArea(view, a, rows) }, "Edit")))
      : [el("p", {}, "No service area yet. Add your first village or gram panchayat.")]));
}

function editArea(view, area, all) {
  let points = pointsOf(area);
  const name = el("input", { value: area ? area.name : "", maxLength: 80 });
  const panchayat = el("input", { value: (area && area.gram_panchayat) || "", maxLength: 80 });
  const district = el("input", { value: area ? area.district : "Murshidabad", maxLength: 80 });
  const active = el("input", { type: "checkbox", checked: area ? area.is_active : true });
  const help = el("p", { class: "muted" });
  const undo = el("button", { onclick: () => { points.pop(); draw(); } }, "Undo Point");
  const clear = el("button", { onclick: () => { points = []; draw(); } }, "Clear Boundary");
  const save = el("button", {
    class: "main",
    onclick: () => run(save, async () => {
      await call("admin_save_area", {
        p_id: area ? area.id : null, p_name: name.value, p_gram_panchayat: panchayat.value,
        p_district: district.value, p_is_active: active.checked,
        p_points: points.length ? points : null,
      });
      toast("Area saved");
      await show("areas");
    }),
  }, "Save Area");
  const remove = area && el("button", {
    class: "danger",
    onclick: () => {
      if (!confirm(`Delete ${area.name}? This cannot be undone.`)) return;
      run(remove, async () => {
        await call("admin_delete_area", { p_id: area.id });
        toast("Area deleted");
        await show("areas");
      });
    },
  }, "Delete Area");

  view.replaceChildren(el("div", { class: "card" },
    el("h2", {}, area ? `Edit ${area.name}` : "Add service area"),
    el("label", {}, "Area name", name),
    el("label", {}, "Gram panchayat (optional)", panchayat),
    el("label", {}, "District", district),
    el("label", { class: "check" }, active, "Active"),
    el("div", { id: "map" }), help,
    el("div", { class: "row" }, undo, clear),
    el("br"),
    el("div", { class: "row" }, save,
      el("button", { onclick: () => show("areas") }, "Cancel"), remove)));

  const map = L.map("map").setView(DEFAULT_CENTER, 13);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  for (const other of all) {
    if (area && other.id === area.id) continue;
    if (other.boundary) {
      L.polygon(pointsOf(other), { color: "#8a94a6", weight: 1, interactive: false }).addTo(map);
    }
  }
  const layer = L.layerGroup().addTo(map);

  function draw() {
    layer.clearLayers();
    L.polygon(points, { color: "#155eef", interactive: false }).addTo(layer);
    points.forEach((p, i) => {
      const dot = L.marker(p, {
        draggable: true, title: `Point ${i + 1}`,
        icon: L.divIcon({
          className: "", iconSize: [18, 18],
          html: '<div style="width:18px;height:18px;border-radius:9px;background:#155eef;border:3px solid #fff;box-shadow:0 0 3px #0008"></div>',
        }),
      }).addTo(layer);
      dot.on("dragend", () => {
        const at = dot.getLatLng().wrap();
        points[i] = [at.lat, at.lng];
        draw();
      });
    });
    undo.disabled = clear.disabled = points.length === 0;
    help.textContent = points.length < 3
      ? "Tap along the edge of the area, point by point, in order. At least 3 points."
      : `${points.length} points. Drag a point to adjust it, or tap to add another.`;
  }

  map.on("click", (event) => {
    const at = event.latlng.wrap();
    points.push([at.lat, at.lng]);
    draw();
  });
  if (points.length) map.fitBounds(points, { padding: [20, 20] });
  draw();
}

async function activity(view) {
  const LABELS = {
    driver_verify: "Approved", driver_unverify: "Removed approval",
    driver_reset_password: "Reset password",
    driver_suspend: "Suspended", driver_unsuspend: "Unsuspended",
    report_status: "Changed report status", area_save: "Saved area", area_delete: "Deleted area",
  };
  const rows = await call("admin_list_activity");
  view.replaceChildren(...(rows.length ? rows.map((r) => el("div", { class: "card" },
    el("div", { class: "name" }, `${LABELS[r.action] || r.action}: ${r.target || "deleted item"}`,
      r.metadata && r.metadata.status && tag(r.metadata.status)),
    el("div", { class: "muted" }, `${when(r.created_at)} · ${r.actor || "deleted admin"}`)))
    : [el("p", { class: "muted" }, "No admin activity yet.")]));
}

// ---------- Start ----------

signOutButton.addEventListener("click", async () => {
  await db.auth.signOut();
  showLogin();
});

if (!config.supabaseUrl || !config.supabaseAnonKey) {
  main.replaceChildren(el("div", { class: "card login" },
    el("h2", {}, "Setup needed"),
    el("p", {}, "Open admin/config.js and fill in your Supabase URL and anon key.")));
} else {
  db = supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
  start();
}
