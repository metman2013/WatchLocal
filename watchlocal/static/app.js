"use strict";
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const H = 200, L = 52, R = 12, T = 12, B = 26;
let tz = "UTC";

const get = async path => {
  const r = await fetch(path);
  if (!r.ok) throw new Error((await r.json()).error || r.statusText);
  return r.json();
};
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const svg = (tag, attrs, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};
// Spelled out because older Android browser engines lack at() and replaceChildren().
const last = list => list[list.length - 1];
const setChildren = (parent, ...children) => { parent.textContent = ""; parent.append(...children); };
const num = v => v == null ? "No data" : v.toLocaleString();
const hours = m => m == null ? "No data" : `${Math.floor(m / 60)} hr` + (m % 60 ? ` ${m % 60} min` : "");
const clock = ts => new Date(ts * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit", timeZone: tz});
const dayName = d => new Date(d + "T12:00Z").toLocaleDateString([], {month: "short", day: "numeric", timeZone: "UTC"});

const FIELDS = [
  ["steps", "Steps", num], ["sleep_min", "Sleep", hours],
  ["sleep_deep", "Deep sleep", hours], ["sleep_light", "Light sleep", hours], ["sleep_rem", "REM sleep", hours],
  ["hr_resting", "Resting heart rate", v => v == null ? "No data" : v + " bpm"],
  ["hr_avg", "Average heart rate", v => v == null ? "No data" : v + " bpm"],
  ["spo2", "Blood oxygen", v => v == null ? "No data" : v + "%"],
  ["stress", "Stress", num], ["pai_total", "PAI", num],
];

function ticks(lo, hi) {
  const raw = (hi - lo) / 4 || 1, p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max([1, 2, 5, 10].find(m => m * p >= raw) * p, 1);
  const out = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(v); if (v >= hi) break; }
  return out;
}

const STAGES = [["sleep_deep", "Deep"], ["sleep_light", "Light"], ["sleep_rem", "REM"]];

// Stripes and dots, so stacked parts differ by more than color.
function patterns(id) {
  const defs = svg("defs", {});
  const stripe = svg("pattern", {id: id + "-2", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)"});
  stripe.append(svg("rect", {class: "s2", width: 6, height: 6}), svg("rect", {class: "ink", width: 1.5, height: 6}));
  const dots = svg("pattern", {id: id + "-3", width: 6, height: 6, patternUnits: "userSpaceOnUse"});
  dots.append(svg("rect", {class: "s3", width: 6, height: 6}), svg("circle", {class: "ink", cx: 3, cy: 3, r: 1.3}));
  defs.append(stripe, dots);
  return defs;
}
const partFill = (id, i) => i ? {fill: `url(#${id}-${i + 1})`} : {class: "s1"};

const openTables = new Set();
let chartCount = 0;

// points: [{x, y, label, parts?}], x in 0..1. parts stack from the baseline.
// Returns a card: heading, text summary, plot, a slider that reads out each
// value by keyboard, touch or screen reader, and the same data as a table.
function chart({title, sub, points, kind, format = num, unitName = "", xTicks, gap = Infinity, min, unit = 1, legend}) {
  const id = "chart" + ++chartCount;
  const card = el("section", null, "card");
  const h = el("h3", title);
  h.id = id;
  card.setAttribute("aria-labelledby", id);
  card.append(h, el("p", sub));
  const known = points.filter(p => p.y != null);
  if (!known.length) { card.append(el("p", "No readings", "empty")); return card; }
  const say = v => format(v) + unitName;
  const ys = known.map(p => p.y);
  card.append(el("p", `Lowest ${say(Math.min(...ys))}, highest ${say(Math.max(...ys))}, latest ${say(last(ys))}.`));
  if (legend) {
    const box = el("ul", null, "legend");
    legend.forEach((name, i) => {
      const key = svg("svg", {width: 16, height: 16, "aria-hidden": "true"});
      if (i) key.append(patterns(id + "k" + i));
      key.append(svg("rect", {width: 16, height: 16, rx: 2, ...partFill(id + "k" + i, i)}));
      const item = el("li");
      item.append(key, name);
      box.append(item);
    });
    card.append(box);
  }

  const plot = el("div", null, "plot");
  const slider = el("input");
  Object.assign(slider, {type: "range", min: 0, max: known.length - 1, value: known.length - 1});
  slider.setAttribute("aria-label", `${title}: step through readings`);
  const readout = el("p", null, "readout");
  readout.setAttribute("aria-hidden", "true"); // the slider already speaks this text
  let cross, X;
  const select = i => {
    const p = known[i];
    const text = `${p.label}: ${say(p.y)}` + (p.parts ? ` (${p.parts.map((v, i) => `${legend[i]} ${format(v)}`).join(", ")})` : "");
    slider.value = i;
    slider.setAttribute("aria-valuetext", text);
    readout.textContent = text;
    cross?.setAttribute("x1", X(p.x));
    cross?.setAttribute("x2", X(p.x));
  };
  slider.addEventListener("input", () => select(+slider.value));

  const tk = ticks((kind === "bar" ? 0 : min ?? Math.min(...ys)) / unit, Math.max(...ys, 1) / unit).map(v => v * unit);
  const lo = tk[0], hi = last(tk);
  // Drawn at the card's real width, so text keeps its size on small screens.
  const render = W => {
    X = x => L + x * (W - L - R);
    const Y = y => H - B - (y - lo) / (hi - lo || 1) * (H - T - B);
    const s = svg("svg", {width: W, height: H, "aria-hidden": "true"});
    if (legend) s.append(patterns(id));
    for (const v of tk) s.append(svg("line", {class: "grid", x1: L, x2: W - R, y1: Y(v), y2: Y(v)}),
      svg("text", {x: L - 6, y: Y(v) + 4, "text-anchor": "end"}, format(v)));
    const every = Math.ceil(xTicks.length / Math.max(Math.floor((W - L) / 80), 1));
    xTicks.filter((_, i) => i % every === 0).forEach(([x, label]) => s.append(svg("text",
      {x: X(x), y: H - 6, "text-anchor": x > .95 ? "end" : x < .05 ? "start" : "middle"}, label)));
    if (kind === "bar") {
      const w = Math.max(Math.min((W - L - R) / points.length - 2, 24), 1);
      for (const p of known) {
        const x = X(p.x) - w / 2, parts = p.parts || [p.y], topPart = parts.reduce((t, v, i) => v > 0 ? i : t, -1);
        let sum = 0;
        parts.forEach((v, i) => {
          if (!v) return;
          const base = Y(sum);
          sum += v;
          // 2px gap between stacked parts; only the topmost end is rounded
          const top = Math.min(Y(sum) + (i < topPart ? 2 : 0), base), r = i === topPart ? Math.min(4, w / 2, base - top) : 0;
          s.append(svg("path", {...partFill(id, i),
            d: `M${x},${base}V${top + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${base}z`}));
        });
      }
    } else {
      let d = "", lastX = null;
      known.forEach((p, i) => {
        const joined = lastX != null && p.x - lastX <= gap;
        d += `${joined ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`;
        const next = known[i + 1];
        if (!joined && !(next && next.x - p.x <= gap)) s.append(svg("circle", {class: "dot", cx: X(p.x), cy: Y(p.y), r: 4}));
        lastX = p.x;
      });
      s.append(svg("path", {class: "line", d}));
    }
    cross = svg("line", {class: "cross", y1: T, y2: H - B});
    s.append(cross);
    setChildren(plot, s);
    select(+slider.value);
  };
  plot.addEventListener("pointermove", e => {
    const box = plot.getBoundingClientRect(), x = (e.clientX - box.left - L) / (box.width - L - R);
    let best = 0;
    known.forEach((p, i) => { if (Math.abs(p.x - x) < Math.abs(known[best].x - x)) best = i; });
    select(best);
  });
  let width = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.floor(entry.contentRect.width);
    if (w && w !== width) render(width = w);
  }).observe(plot);

  const details = el("details");
  details.open = openTables.has(title);
  const fill = () => {
    if (!details.open || details.querySelector("table")) return;
    details.append(table(`${title}, ${sub}`, [kind === "bar" || xTicks.day ? "Day" : "Time", title, ...(legend || [])],
      known.map(p => [p.label, say(p.y), ...(p.parts || []).map(format)])));
  };
  details.append(el("summary", `${title} as a table`));
  details.addEventListener("toggle", () => { openTables[details.open ? "add" : "delete"](title); fill(); });
  fill();
  card.append(plot, slider, readout, details);
  return card;
}

function table(caption, heads, rows) {
  const box = el("div", null, "scroll");
  box.tabIndex = 0; // lets keyboard users scroll it
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", caption);
  const t = el("table"), thead = el("thead"), tbody = el("tbody"), top = el("tr");
  const th = (text, scope) => { const e = el("th", text); e.scope = scope; return e; };
  top.append(...heads.map(h => th(h, "col")));
  thead.append(top);
  tbody.append(...rows.map(([first, ...rest]) => {
    const tr = el("tr");
    tr.append(th(first, "row"), ...rest.map(v => el("td", v)));
    return tr;
  }));
  t.append(el("caption", caption), thead, tbody);
  box.append(t);
  return box;
}

let request = 0;
async function draw(announce = false) {
  const mine = ++request;
  const q = `device=${$("device").value}` + ($("date").value ? `&date=${$("date").value}` : "");
  const [days, day] = await Promise.all([get(`api/daily?${q}&days=${$("days").value}`), get(`api/day?${q}`)]);
  if (mine !== request) return;
  const today = last(days);
  if (!$("date").value) $("date").value = today.date;

  setChildren($("tiles"), ...FIELDS.map(([key, label, f]) => {
    const t = el("div", null, "tile");
    t.append(el("dt", label), el("dd", f(today[key])));
    return t;
  }));

  const span = day.end - day.start;
  const within = rows => rows.map(([ts, y]) => ({x: (ts - day.start) / span, y, label: clock(ts)}));
  const dayTicks = [0, .25, .5, .75, 1].map(x => [x, clock(day.start + x * span)]);
  const slot = i => (i + .5) / days.length;
  const trendTicks = days.map((d, i) => [slot(i), dayName(d.date)]);
  trendTicks.day = true;
  const trend = key => days.map((d, i) => ({x: slot(i), y: d[key], label: dayName(d.date)}));
  const on = dayName(today.date), over = `last ${days.length} days`;
  setChildren($("charts"), 
    chart({title: "Heart rate", sub: `5-minute average, ${on}`, unitName: " bpm", points: within(day.hr), gap: 1800 / span, xTicks: dayTicks}),
    chart({title: "Steps", sub: `per day, ${over}`, points: trend("steps"), kind: "bar", xTicks: trendTicks}),
    chart({title: "Sleep", sub: `per night, estimated stages, ${over}`, legend: STAGES.map(s => s[1]),
      points: trend("sleep_min").map((p, i) => ({...p, parts: STAGES.map(s => days[i][s[0]] || 0)})), kind: "bar", format: hours, unit: 60, xTicks: trendTicks}),
    chart({title: "Resting heart rate", sub: `${over}`, unitName: " bpm", points: trend("hr_resting"), xTicks: trendTicks}),
    chart({title: "Stress", sub: `0 to 100, ${on}`, points: within(day.stress), gap: 3600 / span, min: 0, xTicks: dayTicks}),
    chart({title: "Blood oxygen", sub: `${on}`, unitName: "%", points: within(day.spo2), gap: 7200 / span, xTicks: dayTicks}),
  );

  setChildren($("table"), table(`Daily numbers, ${over}`, ["Day", ...FIELDS.map(f => f[1])],
    [...days].reverse().map(d => [d.date, ...FIELDS.map(([key, , f]) => f(d[key]))])));
  $("day-heading").textContent = `Summary for ${on}`;
  if (announce) $("announce").textContent = `Showing ${on} and the ${over}.`;
}

const fail = e => { $("error").textContent = `Something went wrong: ${e.message}. Reload the page to try again.`; };
const redraw = () => { $("error").textContent = ""; draw(true).catch(fail); };

async function start() {
  const s = await get("api/status");
  tz = s.tz;
  const imp = s.last_import;
  if (!s.devices.length) {
    $("status").textContent = imp?.error ? `Last import failed: ${imp.error}`
      : "No data yet. In the WatchLocal Android app, tap Sync now, then turn on hourly sync. When it says Synced, reload this page.";
    return;
  }
  for (const d of s.devices) { const o = el("option", d.name); o.value = d.id; $("device").append(o); }
  const describe = () => {
    const d = s.devices.find(d => d.id == $("device").value);
    $("status").textContent = [
      d.last_sample ? "Data up to " + new Date(d.last_sample * 1000).toLocaleString([], {dateStyle: "medium", timeStyle: "short", timeZone: tz}) : "No activity yet",
      d.battery != null && `battery ${d.battery}%`,
      imp?.error && `last import failed: ${imp.error}`].filter(Boolean).join(" · ");
  };
  describe();
  $("main").hidden = false;
  $("device").addEventListener("change", () => { $("date").value = ""; describe(); redraw(); });
  $("days").addEventListener("change", redraw);
  // Browsers fire "change" while a date is still being typed; wait for a complete one.
  let typing;
  $("date").addEventListener("change", () => {
    clearTimeout(typing);
    typing = setTimeout(() => { if ($("date").value && $("date").checkValidity()) redraw(); }, 600);
  });
  await draw();
}
start().catch(fail);
