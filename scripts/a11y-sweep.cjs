#!/usr/bin/env node
/* a11y-sweep — accessibility + mobile-layout gate.
 *
 * Two defect classes that page-load and contrast sweeps cannot see:
 *   1. axe-core WCAG 2.1 A/AA violations (labels, roles, alt text, heading
 *      order, landmark structure, duplicate ids, focusability). color-contrast
 *      is excluded here because /tmp/shot/contrast-audit.js measures it more
 *      precisely (effective background resolution + alpha compositing).
 *   2. Horizontal overflow at 375x812 — the single most common "visual error"
 *      on phones, invisible on a desktop viewport.
 *
 * Usage: BASE=http://localhost:3998 SESSION=<cookie> node scripts/a11y-sweep.js
 * Exit code 0 = clean, 1 = defects found.
 */
const WebSocket = require("ws");
const { spawn } = require("child_process");
const fs = require("fs");

const BASE = process.env.BASE || "http://localhost:3998";
const COOKIE = process.env.SESSION || "";
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PUBLIC = ["/", "/pricing", "/login", "/register", "/about", "/compare", "/contact", "/help", "/status", "/security"];
const PANELS = ["overview", "clients", "scheduling", "jobs", "invoices", "settings", "insights", "reports", "ai", "billing"];
const ROUTES = [...PUBLIC, ...PANELS.map((p) => `/dashboard?panel=${p}`)];

(async () => {
  const chrome = spawn("google-chrome", [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--remote-debugging-port=9226", "--window-size=1440,900", "about:blank",
  ], { stdio: "ignore", detached: true });
  await sleep(2500);
  const targets = await fetch("http://localhost:9226/json").then((r) => r.json());
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));

  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) =>
    new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });

  await send("Runtime.enable");
  await send("Page.enable");
  if (COOKIE) {
    await send("Network.setCookie", { name: "app_session_id", value: COOKIE, url: BASE });
  }

  const violations = new Map(); // ruleId -> { impact, help, nodes:[{page, target, summary}] }
  const overflow = [];

  for (const route of ROUTES) {
    await send("Page.navigate", { url: BASE + route });
    await sleep(2600);

    // ── axe-core WCAG 2.1 A/AA ────────────────────────────────────────────
    await send("Runtime.evaluate", { expression: AXE });
    const axe = await send("Runtime.evaluate", {
      expression: `axe.run(document, { runOnly: { type: "tag", values: ["wcag2a","wcag2aa","wcag21a","wcag21aa"] },
        rules: { "color-contrast": { enabled: false }, "region": { enabled: false } } })
        .then(r => JSON.stringify(r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help,
          nodes: v.nodes.slice(0,3).map(n => ({ target: n.target.join(" "), summary: (n.failureSummary||"").split("\\n")[0] })) }))))`,
      awaitPromise: true, returnByValue: true,
    });
    let found = [];
    try { found = JSON.parse(axe.result?.result?.value || "[]"); } catch { /* page failed to load */ }
    for (const v of found) {
      const entry = violations.get(v.id) || { impact: v.impact, help: v.help, nodes: [] };
      for (const n of v.nodes) entry.nodes.push({ page: route, ...n });
      violations.set(v.id, entry);
    }

    // ── mobile overflow at 375x812 ────────────────────────────────────────
    await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await sleep(900);
    const mob = await send("Runtime.evaluate", {
      expression: `(() => {
        const docW = document.documentElement.scrollWidth, vw = window.innerWidth;
        if (docW <= vw + 2) return JSON.stringify(null);
        const bad = [...document.querySelectorAll("body *")].filter(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > vw + 2 && getComputedStyle(el).position !== "fixed";
        }).slice(0, 4).map(el => ({
          tag: el.tagName.toLowerCase(),
          cls: (el.className || "").toString().slice(0, 60),
          right: Math.round(el.getBoundingClientRect().right),
          text: (el.textContent || "").trim().slice(0, 34),
        }));
        return JSON.stringify({ docW, vw, bad });
      })()`, returnByValue: true,
    });
    let o = null;
    try { o = JSON.parse(mob.result?.result?.value || "null"); } catch { /* ignore */ }
    if (o) overflow.push({ page: route, ...o });
    await send("Emulation.clearDeviceMetricsOverride");
  }

  // ── report ─────────────────────────────────────────────────────────────
  const totalNodes = [...violations.values()].reduce((a, v) => a + v.nodes.length, 0);
  console.log("=== AXE WCAG 2.1 A/AA (contrast excluded) ===");
  if (!violations.size) console.log("  no violations");
  for (const [ruleId, v] of [...violations.entries()].sort((a, b) => b[1].nodes.length - a[1].nodes.length)) {
    console.log(`  ${v.impact?.toUpperCase().padEnd(7)} ${ruleId}  x${v.nodes.length}  — ${v.help}`);
    for (const n of v.nodes.slice(0, 3)) console.log(`      ${n.page}  ${n.target.slice(0, 60)}  ${n.summary.slice(0, 70)}`);
  }
  console.log(`\n=== MOBILE OVERFLOW @375px ===`);
  if (!overflow.length) console.log("  no horizontal overflow");
  for (const o of overflow) {
    console.log(`  ${o.page}  docW=${o.docW} vw=${o.vw}`);
    for (const b of o.bad) console.log(`      <${b.tag} class="${b.cls}"> right=${b.right} "${b.text}"`);
  }
  console.log(`\nTOTAL: ${violations.size} rule(s), ${totalNodes} node(s), ${overflow.length} overflow page(s)`);
  process.exit(violations.size === 0 && overflow.length === 0 ? 0 : 1);
})();
