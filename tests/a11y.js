// Accessibility checks against a running WatchLocal that has data (demo data is fine).
// Setup: npm install --no-save playwright axe-core && npx playwright install chromium
// Usage: node tests/a11y.js http://localhost:8080 [screenshot-folder]
const {chromium} = require("playwright");
const fs = require("fs");
const axe = fs.readFileSync(process.env.AXE_PATH || require.resolve("axe-core/axe.min.js"), "utf8");
const [url, shots] = process.argv.slice(2);
let failed = 0;
const check = (name, ok, info = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name} ${ok ? "" : info}`); };

async function view(browser, name, options) {
  const page = await (await browser.newContext({bypassCSP: true, ...options})).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector(".plot svg");
  await page.evaluate(axe);
  const scan = async when => {
    const r = await page.evaluate(() => axe.run({runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]}));
    check(`${name}: axe, ${when}`, !r.violations.length, JSON.stringify(r.violations.map(v => [v.id, v.nodes.map(n => n.html.slice(0, 120))])));
  };
  await scan("tables closed");
  if (shots) await page.screenshot({path: `${shots}/a11y-${name}.png`, fullPage: true});
  await page.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; }));
  await page.waitForTimeout(100);
  await scan("tables open");
  // WCAG 1.4.12: extra text spacing must not break the layout
  await page.addStyleTag({content: "* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }"});
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(`${name}: no sideways page scrolling, even with wide text spacing`, wide <= 0, `${wide}px over`);
  check(`${name}: no script errors`, !errors.length, errors.join("; "));
}

async function keyboard(browser) {
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForSelector(".plot svg");
  const reached = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    const f = await page.evaluate(() => {
      const e = document.activeElement;
      return e === document.body ? null : [e.id || e.getAttribute("aria-label") || e.textContent, getComputedStyle(e).outlineStyle];
    });
    if (!f) break;
    if (f[1] === "none") check(`focus is visible on ${f[0]}`, false);
    reached.push(f[0]);
  }
  check("keyboard starts at the skip link", reached[0] === "Skip to charts", reached[0]);
  for (const id of ["device", "date", "days"]) check(`keyboard reaches ${id}`, reached.includes(id));
  const sliders = await page.$$("input[type=range]");
  check("keyboard reaches every chart", sliders.length > 0 && reached.filter(r => /step through/.test(r)).length === sliders.length);
  const before = await sliders[0].getAttribute("aria-valuetext");
  await sliders[0].press("ArrowLeft");
  const after = await sliders[0].getAttribute("aria-valuetext");
  check("arrow keys step through a chart and say the value", before !== after && /\d+ bpm/.test(after), after);
  await page.selectOption("#days", "7");
  await page.waitForFunction(() => /7 days/.test(document.getElementById("announce").textContent), null, {timeout: 5000})
    .then(() => check("changes are announced", true), () => check("changes are announced", false));
  // Type a full date by keyboard; a redraw part way through would corrupt it.
  await page.focus("#date");
  await page.keyboard.type("12202026", {delay: 120});
  await page.waitForTimeout(900);
  check("a date can be typed", await page.inputValue("#date") === "2026-12-20", await page.inputValue("#date"));
}

(async () => {
  const browser = await chromium.launch();
  await Promise.all([
    view(browser, "light", {viewport: {width: 1100, height: 900}, colorScheme: "light"}),
    view(browser, "dark", {viewport: {width: 1100, height: 900}, colorScheme: "dark"}),
    // 320px wide is also what 400% zoom on a 1280px screen gives
    view(browser, "narrow", {viewport: {width: 320, height: 700}, colorScheme: "light"}),
    view(browser, "high-contrast", {viewport: {width: 1100, height: 900}, colorScheme: "dark", forcedColors: "active"}),
    keyboard(browser),
  ]);
  await browser.close();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
})();
