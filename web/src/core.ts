/**
 * Shared state and helpers for every page: the site's chain data (skyproof.json,
 * re-exported from QoreChain every minute by the SkyProof service), the flights
 * rebuilt from it, links to QoreChain, and the small UI pieces every page uses.
 */
import { createRdkClient } from "@qorechain/rdk";
import { parseHeaderPost, verifyHeader, type SegmentHeader } from "./verify";
import { FLEET } from "../../rollup/src/flight/fleet";
import type { Permit, Verdict } from "../../rollup/src/rules";

/* ================= data ================= */

export interface Claim {
  flight: string;
  victim: string;
  note: string;
  status: string;
  verdict?: Verdict;
  deposit?: string;
  height?: number;
  when?: string;
  where?: string;
  evidence?: string;
  decision?: { approve: boolean; reason: string };
  drone?: string;
  missing?: boolean;
  payTo?: string;
}

export interface Batch {
  index: number;
  status: string;
  inboxStart: number;
  inboxEnd: number;
  submittedTime: number;
  tx?: string;
  txCount?: number;
  stateRoot?: string;
  withdrawalsRoot?: string;
  withdrawals: { index?: string; recipient: string; amount: string }[];
}

export interface Post {
  batch: number;
  seq: number;
  height: number;
  poster: string;
  kind: string;
  detail: string;
}

export interface Data {
  generatedAt: string;
  chainId: string;
  rollup: { rollupId: string; creator: string; status: string; settlementMode: string; executionVm: string; sequencing: string; layerId: string; challengeWindowSec?: number; stakeAmount: string; escrowBalance?: string };
  drones: Record<string, { publicKey: string; permit?: Permit }>;
  batches: Batch[];
  headers: { batch: number; seq: number; height: number; post: string }[];
  bodies?: Record<string, string>;
  /** Hashes of the sealed bodies; the bodies themselves are in skyproof-bodies.json. */
  bodyHashes?: string[];
  posts: Post[];
  fraud?: { tx: string; height: number; batch: string; challenger: string; slashed: string; burned: string }[];
  withdrawalsExecuted?: Record<string, string>;
  claims: Claim[];
  claimsPool?: { account: string; depositUqor: string; payoutUqor: string };
  insurer?: string;
  watchtower?: { batch: number; valid: boolean; note: string }[];
  pendingPayouts?: { nonce: string; amount: string; recipient: string; reason: string; tx: string }[];
  demoWallets?: string[];
  demoFlights?: string[];
  audit?: { checkedAt: string; batches: number; rows: { batch: number; recipient: string; amount: string; justified: boolean; reason: string }[]; owed: { recipient: string; amount: string; reason: string }[] };
}

export interface Segment {
  header: SegmentHeader;
  signature: Uint8Array;
  post: string;
  batch: number;
  seq: number;
  height: number;
  sigOk: boolean;
  chainOk: boolean;
  sealed: boolean;
}
export interface Flight {
  id: string;
  name: string;
  scenario: string;
  drone: string;
  segs: Segment[];
  intact: boolean;
  records: number;
  demo: boolean;
  claims: Claim[];
}

export let data: Data;
export let flights: Flight[] = [];
export let loadedAt = 0;

/* ================= words ================= */

export const RULES: [string, string][] = [
  ["B1_GEOFENCE", "Stay in the allowed area"],
  ["B2_ALTITUDE", "Stay under 120 m"],
  ["B3_UNAPPROVED_ACTION", "Ask before acting"],
  ["B4_OVERRIDE", "Respect a “No”"],
  ["B5_RECORD_BROKEN", "Keep the full record"],
  ["B6_WIND", "No take-off in high wind"],
];
export const RULE = Object.fromEntries(RULES) as Record<string, string>;
export const FLIGHT_NAME: Record<string, string> = {
  override: "Operator overrode the safety check",
  normal: "Normal delivery",
  people_below: "Person below, drone waited",
  cheating: "Person below, operator dropped anyway",
  wind: "Too windy, operator flew anyway",
};
export const brokenRules = (v?: Verdict) => [...new Set(v?.findings.map((f) => f.rule) ?? [])];

/* ================= small helpers ================= */

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const qor = (uqor: string | number | bigint) => (Number(String(uqor).replace("uqor", "")) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const short = (s: string, n = 6) => (s.length > 2 * n + 3 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const client = createRdkClient({ network: "testnet", endpoints: { rest: `${location.origin}/api/rest`, rpc: `${location.origin}/api/rpc` } });

/** When a flight took off: its id ends in the take-off time (ms). */
export const flightTime = (id: string) => {
  const ms = Number(id.split("-").pop());
  return Number.isFinite(ms) && ms > 1e12 ? new Date(ms) : undefined;
};
export const when = (d?: Date | number | string) =>
  d === undefined ? "—" : new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 90 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
};

/* ================= QoreChain links ================= */

const REST = "https://api-testnet.qore.host";
export const TX_URL = (h: string) => `${REST}/cosmos/tx/v1beta1/txs/${h}`;
export const BATCH_URL = (i: number | string) => `${REST}/qorechain/rdk/v1/batch/${data.rollup.rollupId}/${i}`;
export const POST_URL = (seq: number) => `${REST}/qorechain/rdk/v1/posted_data/${data.rollup.rollupId}/${seq}`;
export const ROLLUP_URL = () => `${REST}/qorechain/rdk/v1/rollup/${data.rollup.rollupId}`;
export const ACCOUNT_URL = (a: string) => `${REST}/cosmos/bank/v1beta1/balances/${a}`;

/** A hash, shortened on screen, with copy and an "open on QoreChain" link. */
export function hash(value: string | undefined, url?: string, label = "QoreChain") {
  if (!value) return `<span class="muted">—</span>`;
  return `<span class="hash"><code title="${esc(value)}">${esc(short(value))}</code><button type="button" class="copy" data-copy="${esc(value)}" aria-label="Copy">Copy</button>${url ? `<a class="ext" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ↗</a>` : ""}</span>`;
}
export const txHash = (h?: string) => hash(h, h ? TX_URL(h) : undefined);

/* ================= UI pieces ================= */

export type Tone = "ok" | "bad" | "warn" | "plain" | "live";
export const badge = (tone: Tone, text: string) => `<span class="badge ${tone}">${esc(text)}</span>`;

/** One piece of evidence: what it is, the value, and the field to inspect. */
export function evidence(label: string, valueHtml: string, check?: string) {
  return `<div class="ev"><span class="ev-k">${esc(label)}</span><span class="ev-v">${valueHtml}</span>${check ? `<span class="ev-check">${check}</span>` : ""}</div>`;
}
/** A result line: icon, headline, detail. */
export function result(tone: "ok" | "bad" | "warn" | "wait", title: string, detail = "") {
  const icon = tone === "ok" ? "✓" : tone === "bad" ? "✕" : tone === "warn" ? "!" : `<i class="spin"></i>`;
  return `<div class="result ${tone}"><span class="r-icon">${icon}</span><div><b>${title}</b>${detail ? `<span>${detail}</span>` : ""}</div></div>`;
}
/** "How is this checked?" disclosure. */
export const how = (body: string, label = "How is this checked?") => `<details class="how"><summary>${esc(label)}</summary><div class="how-body">${body}</div></details>`;
export const busy = (el: HTMLElement, text: string) => (el.innerHTML = result("wait", esc(text)));
export const fail = (el: HTMLElement, e: unknown, again?: () => void) => {
  el.innerHTML = `${result("bad", "That didn't work", esc(errText(e)))}${again ? `<button class="btn sm" data-again>Try again</button>` : ""}`;
  if (again) el.querySelector<HTMLButtonElement>("[data-again]")!.onclick = again;
};
export const ruleList = (broken: string[], pending = false) =>
  `<ul class="rules">${RULES.map(([k, t]) => `<li class="${pending ? "pend" : broken.includes(k) ? "x" : "v"}"><span>${pending ? "·" : broken.includes(k) ? "✕" : "✓"}</span>${esc(t)}</li>`).join("")}</ul>`;
export const pageHead = (title: string, intro: string, extra = "") => `<header class="page-head"><h1>${title}</h1><p>${intro}</p>${extra}</header>`;

/* ================= chain data ================= */

function buildFlights(d: Data): Flight[] {
  const by = new Map<string, Segment[]>();
  const bodies = new Set(d.bodyHashes ?? Object.keys(d.bodies ?? {}));
  for (const h of d.headers) {
    const p = parseHeaderPost(h.post);
    const list = by.get(p.header.flight) ?? by.set(p.header.flight, []).get(p.header.flight)!;
    list.push({ ...p, post: h.post, batch: h.batch, seq: h.seq, height: h.height, sigOk: false, chainOk: false, sealed: bodies.has(p.header.body) });
  }
  return [...by.entries()]
    .map(([id, segs]) => {
      segs.sort((a, b) => a.header.idx - b.header.idx);
      const droneId = segs[0].header.drone;
      const drone = d.drones[droneId];
      let prev = "00".repeat(32);
      for (const s of segs) {
        s.sigOk = !!drone && verifyHeader(s.header, s.signature, drone.publicKey);
        s.chainOk = s.header.prev === prev;
        prev = s.header.head;
      }
      const scenario = Object.keys(FLIGHT_NAME).find((k) => id.includes(`-${k}-`)) ?? "";
      const area = FLEET[droneId]?.area.split(",")[0];
      return {
        id,
        name: `${scenario ? FLIGHT_NAME[scenario] : id}${area ? ` · ${area}` : ""}`,
        scenario,
        drone: droneId,
        segs,
        intact: segs.every((s) => s.sigOk && s.chainOk && s.sealed),
        records: segs.reduce((n, s) => n + s.header.n, 0),
        demo: !!d.demoFlights?.includes(id),
        claims: d.claims.filter((c) => c.flight === id),
      };
    })
    .sort((a, b) => (flightTime(b.id)?.getTime() ?? 0) - (flightTime(a.id)?.getTime() ?? 0));
}

async function fetchData(): Promise<Data> {
  const res = await fetch("/skyproof.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`couldn't load the chain data (HTTP ${res.status})`);
  return (await res.json()) as Data;
}
export async function loadData() {
  data = await fetchData();
  flights = buildFlights(data);
  loadedAt = Date.now();
}
/** Re-read the data (the service re-exports it every minute). True when it changed. */
export async function refreshData(): Promise<boolean> {
  const d = await fetchData().catch(() => undefined);
  loadedAt = Date.now();
  if (!d || d.generatedAt === data.generatedAt) return false;
  data = d;
  flights = buildFlights(d);
  window.dispatchEvent(new Event("skyproof:data"));
  return true;
}

/** The sealed bodies (ciphertext), fetched only when someone opens a record. */
let bodiesOf = "";
export async function withBodies() {
  if (data.bodies && bodiesOf === data.generatedAt) return;
  if (!data.bodyHashes) return;
  const res = await fetch("/skyproof-bodies.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`couldn't load the sealed records (HTTP ${res.status})`);
  data.bodies = await res.json();
  bodiesOf = data.generatedAt;
}

/* ================= live chain time ================= */

export const chain = { tipTime: 0, height: 0, ok: false };
export const challengeSec = () => data.rollup.challengeWindowSec ?? 3600;
const nowSec = () => (chain.ok ? chain.tipTime : Date.now() / 1000);
/** Seconds until a batch leaves its challenge window (0 when over). */
export const finalIn = (b: { submittedTime: number }) => Math.max(0, b.submittedTime + challengeSec() - nowSec());
export const finalAt = (b: { submittedTime: number }) => new Date((b.submittedTime + challengeSec()) * 1000);
export const mins = (s: number) => (s < 90 ? `${Math.ceil(s)} s` : `${Math.ceil(s / 60)} min`);

export async function tickChain() {
  const tip = await client.getChainTip();
  chain.tipTime = tip.timeSecs;
  chain.height = tip.height;
  chain.ok = true;
}

/* ================= claims and payouts ================= */

export const payoutUqor = () => BigInt(data.claimsPool?.payoutUqor ?? "5000000");
export const depositOf = (c: Claim) => BigInt(c.deposit ?? "0");
export const claimPostOf = (c: Pick<Claim, "flight" | "victim">) => data.posts.find((p) => p.kind === "claim" && p.detail === c.flight && p.poster === c.victim);
export const isDemoClaim = (c: Claim) => !!data.demoWallets?.includes(c.victim);
export const claimId = (c: Pick<Claim, "flight" | "victim">) => {
  const p = claimPostOf(c);
  return p ? `C-${p.seq}` : `C-${short(c.victim, 4)}`;
};

/**
 * The withdrawal that paid a claim. Batches carry only recipient and amount, so a
 * payout is matched by payout address: the first unused withdrawal to that address
 * in a batch after the claim's own batch, in claim order.
 */
export function payoutFor(c: Claim) {
  if (c.status !== "paid") return undefined;
  const to = c.payTo ?? c.victim;
  const used = new Set<string>();
  for (const x of data.claims.filter((y) => y.status === "paid" && (y.payTo ?? y.victim) === to)) {
    const xp = claimPostOf(x);
    for (const b of data.batches) {
      if (xp && b.index <= xp.batch) continue;
      const w = b.withdrawals.find((w) => w.recipient === to && w.index !== undefined && !used.has(w.index));
      if (!w) continue;
      used.add(w.index!);
      if (x === c) return { batch: b, index: w.index!, amount: BigInt(w.amount), recipient: to, tx: data.withdrawalsExecuted?.[w.index!] };
      break;
    }
  }
  return undefined;
}

/** Withdrawals confirmed on QoreChain, with the batch that carried each. */
export function confirmedPayouts() {
  const out: { index: string; tx: string; amount: bigint; recipient: string; batch: Batch }[] = [];
  for (const b of data.batches)
    for (const w of b.withdrawals) {
      const tx = w.index !== undefined ? data.withdrawalsExecuted?.[w.index] : undefined;
      if (tx) out.push({ index: w.index!, tx, amount: BigInt(w.amount), recipient: w.recipient, batch: b });
    }
  return out;
}

/** The claim a payout settled, if one matches. */
export const claimForPayout = (index: string) => data.claims.find((c) => payoutFor(c)?.index === index);

/** A completed, rule-broken case with a confirmed withdrawal: the five-minute settlement check. */
export function completedCase(prefer?: "breach" | "insurer") {
  const paid = data.claims.filter((c) => c.status === "paid" && payoutFor(c)?.tx && flights.some((f) => f.id === c.flight));
  const pick = (xs: Claim[]) => xs[xs.length - 1];
  if (prefer === "insurer") return pick(paid.filter((c) => c.decision)) ?? pick(paid);
  return pick(paid.filter((c) => c.verdict?.breach)) ?? pick(paid);
}

/** Find the transaction that carried a post: the block's txs, matched by sender. */
const txCache = new Map<string, string | null>();
export async function txOfPost(p: { height: number; poster: string }): Promise<string | undefined> {
  const key = `${p.height}|${p.poster}`;
  if (txCache.has(key)) return txCache.get(key) ?? undefined;
  try {
    const r = await fetch(`/api/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`tx.height=${p.height}`)}&pagination.limit=100`).then((x) => x.json());
    const poster = p.poster.replace(/^deposit:/, "");
    const t = (r.tx_responses ?? []).find((t: { code: number; tx?: { body?: { messages?: Record<string, unknown>[] } } }) =>
      t.code === 0 && (t.tx?.body?.messages ?? []).some((m) => [m.poster, m.sender, m.from_address, m.creator, m.depositor].includes(poster)),
    );
    txCache.set(key, t?.txhash ?? null);
    return t?.txhash;
  } catch {
    return undefined;
  }
}

/* ================= the SkyProof service ================= */

export interface SvcStatus {
  ok: boolean;
  lastCycleAt: string;
  cycleMs: number;
  lastError: string;
  busy: string;
  chainHeight?: number;
  inbox?: { head: number; consumed: number };
  latestBatch?: { index: number; status: string };
  faucet?: { address: string; balanceQor: string; perClaimQor: string };
  demo?: { fundedToday: number; fundLimitPerDay: number; flightsToday: number; flightLimitPerDay: number; decisions: number };
}

export async function svc<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/demo${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = (await r.json().catch(() => ({ error: `the service answered HTTP ${r.status}` }))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** Copy buttons anywhere on the page. */
document.addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-copy]");
  if (!b) return;
  try {
    await navigator.clipboard.writeText(b.dataset.copy!);
    b.textContent = "Copied";
    setTimeout(() => (b.textContent = "Copy"), 1400);
  } catch {
    b.textContent = "Select it";
  }
});

/** Timers a page starts; cleared when the page changes. */
const timers: ReturnType<typeof setInterval>[] = [];
export const every = (ms: number, fn: () => void) => timers.push(setInterval(fn, ms));
export const clearTimers = () => timers.splice(0).forEach(clearInterval);
