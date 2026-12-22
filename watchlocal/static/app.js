"use strict";
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const W = 480, H = 200, L = 44, R = 12, T = 12, B = 24;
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
const num = v => v == null ? "–" : v.toLocaleString();
const hours = m => m == null ? "–" : `${Math.floor(m / 60)}h` + (m % 60 ? ` ${m % 60}m` : "");
const clock = ts => new Date(ts * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit", timeZone: tz});
const dayName = d => new Date(d + "T12:00Z").toLocaleDateString([], {month: "short", day: "numeric", timeZone: "UTC"});

const FIELDS = [
  ["steps", "Steps", num], ["sleep_min", "Sleep", hours],
  ["sleep_deep", "Deep sleep", hours], ["sleep_light", "Light sleep", hours], ["sleep_rem", "REM sleep", hours],
  ["hr_resting", "Resting heart rate", v => v == null ? "–" : v + " bpm"],
  ["hr_avg", "Average heart rate", v => v == null ? "–" : v + " bpm"],
  ["spo2", "Blood oxygen", v => v == null ? "–" : v + "%"],
  ["stress", "Stress", num], ["pai_total", "PAI", num],
];

function ticks(lo, hi) {
  const raw = (hi - lo) / 4 || 1, p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max([1, 2, 5, 10].find(m => m * p >= raw) * p, 1);
  const out = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(v); if (v >= hi) break; }
  return out;
}

function tip(event, text) {
  const t = $("tip");
  t.hidden = !text;
  if (!text) return;
  t.textContent = text;
  t.style.left = Math.min(event.clientX + 12, innerWidth - t.offsetWidth - 8) + "px";
  t.style.top = Math.max(event.clientY - 40, 4) + "px";
}

const STAGES = [["sleep_deep", "Deep"], ["sleep_light", "Light"], ["sleep_rem", "REM"]];

// points: [{x, y, label, parts?}], x in 0..1. parts stack from the baseline. Returns a card.
function chart({title, sub, points, kind, format = num, xTicks, gap = Infinity, min, unit = 1, legend}) {
  const card = el("div", null, "card");
  card.append(el("h2", title), el("p", sub));
  const known = points.filter(p => p.y != null);
  if (!known.length) { card.append(el("div", "No readings", "empty")); return card; }
  if (legend) {
    const box = el("div", null, "legend");
    legend.forEach((name, i) => { const k = el("span", name); k.prepend(el("i", null, "s" + (i + 1))); box.append(k); });
    card.append(box);
  }
  const ys = known.map(p => p.y);
  const tk = ticks((kind === "bar" ? 0 : min ?? Math.min(...ys)) / unit, Math.max(...ys, 1) / unit).map(v => v * unit);
  const lo = tk[0], hi = tk.at(-1);
  const X = x => L + x * (W - L - R), Y = y => H - B - (y - lo) / (hi - lo || 1) * (H - T - B);
  const s = svg("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${title}, ${sub}`});
  for (const v of tk) s.append(svg("line", {class: "grid", x1: L, x2: W - R, y1: Y(v), y2: Y(v)}),
    svg("text", {x: L - 6, y: Y(v) + 4, "text-anchor": "end"}, format(v)));
  for (const [x, label] of xTicks) s.append(svg("text", {x: X(x), y: H - 6, "text-anchor": "middle"}, label));
  if (kind === "bar") {
    const w = Math.max(Math.min((W - L - R) / points.length - 2, 24), 1);
    for (const p of known) {
      const x = X(p.x) - w / 2, parts = p.parts || [p.y], last = parts.findLastIndex(v => v > 0);
      let sum = 0;
      parts.forEach((v, i) => {
        if (!v) return;
        const base = Y(sum);
        sum += v;
        // 2px gap between stacked parts; only the topmost end is rounded
        const top = Math.min(Y(sum) + (i < last ? 2 : 0), base), r = i === last ? Math.min(4, w / 2, base - top) : 0;
        s.append(svg("path", {class: "bar s" + (i + 1),
          d: `M${x},${base}V${top + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${base}z`}));
      });
    }
  } else {
    let d = "", last = null;
    known.forEach((p, i) => {
      const joined = last != null && p.x - last <= gap;
      d += `${joined ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`;
      const next = known[i + 1];
      if (!joined && !(next && next.x - p.x <= gap)) s.append(svg("circle", {class: "dot", cx: X(p.x), cy: Y(p.y), r: 4}));
      last = p.x;
    });
    s.append(svg("path", {class: "line", d}));
  }
  const cross = svg("line", {class: "cross", y1: T, y2: H - B, visibility: "hidden"});
  const hit = svg("rect", {x: L, y: 0, width: W - L - R, height: H, fill: "transparent"});
  s.append(cross, hit);
  hit.addEventListener("pointermove", e => {
    const box = hit.getBoundingClientRect(), x = (e.clientX - box.left) / box.width;
    const p = known.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a);
    cross.setAttribute("x1", X(p.x)); cross.setAttribute("x2", X(p.x));
    cross.setAttribute("visibility", "visible");
    tip(e, `${p.label}: ${format(p.y)}` + (p.parts ? ` (${p.parts.map((v, i) => `${legend[i]} ${format(v)}`).join(", ")})` : ""));
  });
  hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); tip(); });
  card.append(s);
  return card;
}

let request = 0;
async function draw() {
  const mine = ++request;
  const q = `device=${$("device").value}` + ($("date").value ? `&date=${$("date").value}` : "");
  const [days, day] = await Promise.all([get(`api/daily?${q}&days=${$("days").value}`), get(`api/day?${q}`)]);
  if (mine !== request) return;
  const today = days.at(-1);
  $("date").value = today.date;

  $("tiles").replaceChildren(...FIELDS.map(([key, label, f]) => {
    const t = el("div", null, "tile");
    t.append(el("span", label), el("b", f(today[key])));
    return t;
  }));

  const span = day.end - day.start;
  const within = rows => rows.map(([ts, y]) => ({x: (ts - day.start) / span, y, label: clock(ts)}));
  const dayTicks = [0, .25, .5, .75, 1].map(x => [x, clock(day.start + x * span)]);
  const slot = i => (i + .5) / days.length;
  const every = Math.ceil(days.length / 6);
  const trendTicks = days.map((d, i) => [slot(i), dayName(d.date)]).filter((_, i) => i % every === 0);
  const trend = key => days.map((d, i) => ({x: slot(i), y: d[key], label: dayName(d.date)}));
  const on = dayName(today.date), over = `last ${days.length} days`;
  $("charts").replaceChildren(
    chart({title: "Heart rate", sub: `bpm, 5-minute average, ${on}`, points: within(day.hr), gap: 1800 / span, xTicks: dayTicks}),
    chart({title: "Steps", sub: `per day, ${over}`, points: trend("steps"), kind: "bar", xTicks: trendTicks}),
    chart({title: "Sleep", sub: `per night, estimated stages, ${over}`, legend: STAGES.map(s => s[1]),
      points: trend("sleep_min").map((p, i) => ({...p, parts: STAGES.map(s => days[i][s[0]] || 0)})), kind: "bar", format: hours, unit: 60, xTicks: trendTicks}),
    chart({title: "Resting heart rate", sub: `bpm, ${over}`, points: trend("hr_resting"), xTicks: trendTicks}),
    chart({title: "Stress", sub: `0 to 100, ${on}`, points: within(day.stress), gap: 3600 / span, min: 0, xTicks: dayTicks}),
    chart({title: "Blood oxygen", sub: `%, ${on}`, points: within(day.spo2), gap: 7200 / span, xTicks: dayTicks}),
  );

  const head = el("tr");
  head.append(el("th", "Day"), ...FIELDS.map(f => el("th", f[1])));
  $("table").replaceChildren(head, ...[...days].reverse().map(d => {
    const tr = el("tr");
    tr.append(el("td", d.date), ...FIELDS.map(([key, , f]) => el("td", f(d[key]))));
    return tr;
  }));
}

const fail = e => { $("status").textContent = `Something went wrong: ${e.message}`; };

async function start() {
  const s = await get("api/status");
  tz = s.tz;
  const imp = s.last_import;
  if (!s.devices.length) {
    $("status").textContent = imp?.error ? `Last import failed: ${imp.error}`
      : "No data yet. Put a Gadgetbridge export in the inbox folder and reload in about 30 seconds.";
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
  $("device").addEventListener("change", () => { $("date").value = ""; describe(); draw().catch(fail); });
  for (const id of ["date", "days"]) $(id).addEventListener("change", () => draw().catch(fail));
  await draw();
}
start().catch(fail);
