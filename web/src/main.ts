import "./polyfill";
import { $, $$, chain, clearTimers, data, esc, loadData, qor, refreshData, short, tickChain, txOfPost, TX_URL, claimForPayout, flights, confirmedPayouts } from "./core";
import { disposeArenas } from "./scene";
import * as home from "./pages/home";
import * as demo from "./pages/demo";
import * as flightsPage from "./pages/flights";
import * as claims from "./pages/claims";
import * as verify from "./pages/verifyPage";
import * as lab from "./pages/lab";
import * as judges from "./pages/judges";
import * as desks from "./pages/desks";

export interface Page {
  render(params: string[]): string;
  ready?(params: string[]): void;
}

const pages: Record<string, Page> = {
  "": home,
  demo,
  flights: flightsPage,
  claims,
  verify,
  lab,
  judges,
  insurer: desks.insurer,
  investigate: desks.investigator,
  operator: desks.operator,
};
// Old links keep working.
const ALIAS: Record<string, string> = { proof: "verify", tour: "judges" };

function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const name = ALIAS[parts[0]] ?? parts[0];
  const key = name in pages ? name : "";
  const page = pages[key];
  clearTimers();
  disposeArenas();
  $("#app").innerHTML = page.render(parts.slice(1));
  page.ready?.(parts.slice(1));
  $$(".links a").forEach((a) => a.classList.toggle("on", a.dataset.r === key || (key === "insurer" && a.dataset.r === "demo")));
  document.body.classList.remove("menu-open");
  $("#menu").setAttribute("aria-expanded", "false");
  document.title = key ? `${$(".links a.on")?.textContent?.trim() || key[0].toUpperCase() + key.slice(1)} · SkyProof` : "SkyProof · Every drone flight, on the record";
  if (!parts[1]) window.scrollTo(0, 0);
}

/* ---------- the live activity ticker: every entry opens its transaction ---------- */

interface Tick {
  at: number;
  kind: string;
  tone: "ok" | "bad" | "";
  text: string;
  tx: string;
}
const timeOfHeight = (h: number) => (chain.ok ? (chain.tipTime - (chain.height - h) * 2) * 1000 : 0);
let resolved: Tick[] = [];

function ticks(): Tick[] {
  const out: Tick[] = [];
  for (const b of data.batches) if (b.tx) out.push({ at: b.submittedTime * 1000, kind: "BATCH", tone: "", text: `Batch #${b.index} anchored · ${b.inboxEnd - b.inboxStart} posts`, tx: b.tx });
  for (const p of confirmedPayouts()) {
    const c = claimForPayout(p.index);
    out.push({ at: (p.batch.submittedTime + (data.rollup.challengeWindowSec ?? 3600)) * 1000, kind: "PAID", tone: "ok", text: `${qor(p.amount)} QOR to ${short(p.recipient, 5)}${c ? (c.decision ? " · insurer approved" : " · rule broken") : ""}`, tx: p.tx });
  }
  for (const f of data.fraud ?? []) out.push({ at: timeOfHeight(f.height), kind: "FRAUD PROOF", tone: "bad", text: `Batch #${f.batch} proven false · ${qor(f.slashed)} QOR bond slashed`, tx: f.tx });
  out.push(...resolved);
  return out.sort((a, b) => b.at - a.at).slice(0, 14);
}

function renderTicker() {
  const items = ticks();
  if (!items.length) {
    $("#ticker").innerHTML = "";
    return;
  }
  const row = items
    .map((t) => `<a href="${esc(TX_URL(t.tx))}" target="_blank" rel="noopener" title="Open transaction ${esc(t.tx)} on QoreChain"><span class="k ${t.tone}">${esc(t.kind)}</span><span>${esc(t.text)}</span><span class="t">${esc(short(t.tx, 4))} ↗</span></a>`)
    .join("");
  $("#ticker").innerHTML = `<div class="ticker" aria-label="Latest activity on QoreChain"><span class="ticker-label">LIVE ON CHAIN</span><div class="ticker-track">${row}${row}</div></div>`;
}

/** Claims and insurer decisions carry no hash in the data: find their transactions by block. */
async function resolvePosts() {
  const latest = data.posts.filter((p) => p.kind === "claim" || p.kind === "insurer decision").slice(-5);
  const out: Tick[] = [];
  for (const p of latest) {
    const tx = await txOfPost(p);
    if (!tx) continue;
    const f = flights.find((x) => x.id === p.detail);
    out.push(p.kind === "claim"
      ? { at: timeOfHeight(p.height), kind: "CLAIM", tone: "", text: `Victim filed a claim${f ? ` · ${f.name.split(" · ")[0]}` : ""}`, tx }
      : { at: timeOfHeight(p.height), kind: "INSURER", tone: "", text: "Signed decision posted", tx });
  }
  resolved = out;
  renderTicker();
}

/* ---------- boot ---------- */

async function live() {
  const tick = async () => {
    try {
      await tickChain();
      $("#live").className = "live on";
      $("#live").textContent = `block ${chain.height.toLocaleString()}`;
    } catch {
      $("#live").className = "live";
      $("#live").textContent = "chain offline";
    }
  };
  await tick();
  setInterval(tick, 20_000);
  setInterval(() => refreshData().catch(() => undefined), 60_000);
}

const showGenerated = () => ($("#generated").textContent = `Data read from QoreChain ${new Date(data.generatedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · `);

async function main() {
  try {
    await loadData();
  } catch (e) {
    $("#app").innerHTML = `<div class="wrap loading"><p class="alert">Couldn't load the chain data (${esc(e instanceof Error ? e.message : String(e))}). Please refresh.</p></div>`;
    return;
  }
  showGenerated();
  $("#menu").addEventListener("click", () => {
    const open = document.body.classList.toggle("menu-open");
    $("#menu").setAttribute("aria-expanded", String(open));
  });
  window.addEventListener("hashchange", route);
  window.addEventListener("skyproof:data", () => {
    showGenerated();
    renderTicker();
  });
  route();
  renderTicker();
  await live().catch(() => undefined);
  renderTicker();
  resolvePosts().catch(() => undefined);
}

main();
