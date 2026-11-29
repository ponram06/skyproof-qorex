/**
 * A claim's full story, read from the chain data: the timeline every claim page
 * shows, the "completed case" card judges use to check settlement in minutes,
 * decoding a filing straight from QoreChain, and re-running the six rules in the
 * browser with the demo investigator key.
 */
import { parseClaim, parseDecision } from "../../rollup/src/flight/posts";
import { judge, type Verdict } from "../../rollup/src/rules";
import { openFlight, type InvestigatorData } from "./investigator";
import {
  ACCOUNT_URL, BATCH_URL, brokenRules, claimId, claimPostOf, data, depositOf, esc, evidence, finalAt, finalIn, flights, hash, mins, payoutFor, payoutUqor, qor, RULE, short, txHash, txOfPost, when, withBodies,
  type Claim,
} from "./core";

export const flightName = (id: string) => flights.find((f) => f.id === id)?.name ?? id;
export const flightLink = (id: string) => {
  const f = flights.find((x) => x.id === id);
  if (f) return `<a class="link" href="#/flights/${encodeURIComponent(id)}">${esc(f.name)}</a>`;
  const [drone, at] = id.split("@");
  return `<b>${esc(drone)}</b> at ${esc((at ?? "").replace("T", " "))} <span class="muted">(no published flight)</span>`;
};

/** The watchtower's signed payout post for a paid claim (it lands in the payout batch). */
export function payoutPostOf(c: Claim) {
  const pay = payoutFor(c);
  if (!pay) return undefined;
  return data.posts.find((p) => p.kind === "withdrawal" && p.batch === pay.batch.index && p.detail.endsWith(`→ ${pay.recipient}`) && p.detail.startsWith(`${pay.amount} uqor`));
}
export const decisionPostOf = (c: Claim) => data.posts.filter((p) => p.kind === "insurer decision" && p.detail.endsWith(` ${c.flight}`) && p.poster === data.insurer).pop();

export type Stage = "filed" | "batched" | "judged" | "review" | "decided" | "payout" | "paid" | "rejected";

/** Where a claim is now, and what happens next. */
export function stageOf(c?: Claim, filed = false): { stage: Stage; next: string } {
  if (!c) return filed ? { stage: "filed", next: "The next batch includes the claim (about a minute)." } : { stage: "filed", next: "" };
  const post = claimPostOf(c);
  if (c.status === "open") return post ? { stage: "batched", next: c.missing === undefined ? "The watchtower checks the flight's signed record against the six rules." : "Waiting for the operator's record." } : { stage: "filed", next: "The next batch includes the claim." };
  if (c.status === "review") return { stage: "review", next: "The insurer reviews it and signs approve or reject on chain." };
  if (c.status === "rejected") return { stage: "rejected", next: "" };
  const pay = payoutFor(c);
  if (pay?.tx) return { stage: "paid", next: "" };
  if (pay) return finalIn(pay.batch) > 0 ? { stage: "payout", next: `The challenge window ends ${when(finalAt(pay.batch))}; then the withdrawal executes.` } : { stage: "payout", next: "The window is over; the service executes the withdrawal within a minute." };
  return { stage: "judged", next: "The watchtower's payout goes into the next batch." };
}

type Row = ["done" | "now" | "bad" | "next", string, string];

/** The claim's timeline: every event with the record or transaction behind it. */
export function timeline(flight: string, victim: string, filedTx?: string): string {
  const c = data.claims.find((x) => x.flight === flight && x.victim === victim);
  const post = claimPostOf({ flight, victim });
  const rows: Row[] = [];
  rows.push(["done", "Claim filed with a 1 QOR deposit", filedTx ? txHash(filedTx) : post ? `<span data-resolve="${post.height}|${esc(victim)}">Block ${post.height.toLocaleString()} · finding the transaction…</span>` : ""]);
  if (!post) {
    rows.push(["now", "Waiting for the next batch", "The service settles waiting posts about once a minute. Every post goes in, in order, so nobody can drop a claim."]);
    rows.push(["next", "Watchtower checks the six rules", ""]);
    return list(rows);
  }
  rows.push(["done", `Included in batch #${post.batch}`, hash(String(post.batch), BATCH_URL(post.batch), "Batch") + ` <span class="muted">· inbox post #${post.seq}</span>`]);
  if (!c || c.status === "open") {
    rows.push(["now", c?.missing === undefined && c ? "Watchtower checking the record" : "Waiting for the operator's record", "If the operator publishes no record within the grace period, the claim goes to the insurer marked “no record”."]);
    rows.push(["next", "Verdict", ""]);
    return list(rows);
  }
  const broken = brokenRules(c.verdict);
  if (c.verdict?.breach) rows.push(["bad", `Rule broken: ${broken.map((r) => esc(RULE[r] ?? r)).join(", ")}`, `${esc(c.verdict.findings[0]?.detail ?? "")}. Proven from the drone's signed record, so no review is needed.`]);
  else if (c.missing) rows.push(["done", "No record published: sent to the insurer", "The operator published no flight for that drone and time."]);
  else rows.push(["done", "No rule broken: sent to the insurer", "The signed record shows all six rules kept, so a person decides."]);
  if (!c.verdict?.breach) {
    const dp = decisionPostOf(c);
    if (c.decision)
      rows.push([c.decision.approve ? "done" : "bad", `Insurer ${c.decision.approve ? "approved" : "rejected"} the claim`, `“${esc(c.decision.reason)}”${dp ? `<br /><span data-resolve="${dp.height}|${esc(dp.poster)}">Signed decision in block ${dp.height.toLocaleString()} · finding the transaction…</span>` : ""}`]);
    else {
      rows.push(["now", "With the insurer", "A person reviews it and signs approve or reject."]);
      rows.push(["next", "Payout if approved", `${qor(payoutUqor())} QOR plus the deposit back.`]);
      return list(rows);
    }
  }
  if (c.status === "rejected") {
    rows.push(["bad", "Closed: no payout", `The deposit of ${qor(depositOf(c))} QOR stays in the claims pool.`]);
    return list(rows);
  }
  const pay = payoutFor(c);
  if (!pay) {
    rows.push(["now", "Watchtower signing the payout", "It goes into the next batch."]);
    return list(rows);
  }
  const pp = payoutPostOf(c);
  rows.push(["done", `Payout of ${qor(pay.amount)} QOR in batch #${pay.batch.index}`, `${hash(String(pay.batch.index), BATCH_URL(pay.batch.index), "Batch")} <span class="muted">· withdrawal #${esc(pay.index)} to ${esc(short(pay.recipient))}, matched by payout address${pp ? ` · watchtower post #${pp.seq}` : ""}</span>`]);
  if (pay.tx) rows.push(["done", "Paid: withdrawal confirmed on QoreChain", txHash(pay.tx)]);
  else if (finalIn(pay.batch) > 0) {
    rows.push(["now", `Challenge window: ${mins(finalIn(pay.batch))} left`, `For one hour anyone can prove the batch wrong. It ends ${esc(when(finalAt(pay.batch)))}.`]);
    rows.push(["next", "Withdrawal executes", "Then the QOR is in the wallet."]);
  } else rows.push(["now", "Window over: executing the withdrawal", "The service sends it within a minute."]);
  return list(rows);
}

const list = (rows: Row[]) =>
  `<ol class="timeline">${rows.map(([st, t, d]) => `<li class="${st}"><span class="d">${st === "done" ? "✓" : st === "bad" ? "✕" : ""}</span><div><b>${t}</b>${d ? `<div class="tl-d">${d}</div>` : ""}</div></li>`).join("")}</ol>`;

/** Fill "finding the transaction…" placeholders with the real hash. */
export async function resolveTxs(root: ParentNode) {
  for (const el of [...root.querySelectorAll<HTMLElement>("[data-resolve]")]) {
    const [h, poster] = el.dataset.resolve!.split("|");
    const tx = await txOfPost({ height: Number(h), poster });
    if (!el.isConnected) return;
    el.removeAttribute("data-resolve");
    el.innerHTML = tx ? txHash(tx) : `Block ${Number(h).toLocaleString()} (transaction not found by the node)`;
  }
}

/** An earlier, completed case: flight, decision, amount and the withdrawal, clearly labelled. */
export function caseCard(c: Claim, label = "Earlier case · already settled") {
  const pay = payoutFor(c)!;
  const post = claimPostOf(c);
  const dep = depositOf(c);
  return `<div class="card earlier">
    <span class="tag-earlier">${esc(label)}</span>
    <h3 style="font-size:19px;margin:10px 0 4px">${c.decision ? "Insurer approved" : `Rule broken: ${brokenRules(c.verdict).map((r) => esc(RULE[r] ?? r)).join(", ")}`} · paid ${qor(pay.amount)} QOR</h3>
    <p class="muted tiny">Claim ${esc(claimId(c))} · “${esc(c.note)}”</p>
    <div class="evs">
      ${evidence("Flight", flightLink(c.flight) + `<br /><code class="tiny">${esc(c.flight)}</code>`)}
      ${evidence("Claim filed", post ? `<span data-resolve="${post.height}|${esc(c.victim)}">block ${post.height.toLocaleString()}…</span>` : "—", "The filing names this flight ID and the claimant.")}
      ${evidence("Decision", c.decision ? `Insurer ${c.decision.approve ? "approved" : "rejected"}: “${esc(c.decision.reason)}”` : `Watchtower: ${esc(c.verdict?.findings[0]?.detail ?? "rule broken")}`)}
      ${evidence("Payout batch", hash(String(pay.batch.index), BATCH_URL(pay.batch.index), "Batch"), `<span>withdrawals_root covers withdrawal #${esc(pay.index)}: ${qor(pay.amount)} QOR to ${esc(short(pay.recipient))}.</span>`)}
      ${evidence("Amount", `${qor(payoutUqor())} QOR compensation + ${qor(dep)} QOR deposit back = <b>${qor(pay.amount)} QOR</b>`)}
      ${evidence("Withdrawal", txHash(pay.tx), "MsgExecuteWithdrawal: the recipient and amount match the line above.")}
      ${evidence("Wallet", hash(pay.recipient, ACCOUNT_URL(pay.recipient), "Balance"))}
    </div>
  </div>`;
}

/** Read a SkyProof transaction from QoreChain and decode the post it carries (a claim or an insurer decision). */
export async function decodePost(txhash: string) {
  const r = await fetch(`/api/rest/cosmos/tx/v1beta1/txs/${txhash}`).then((x) => x.json());
  if (!r.tx_response) throw new Error(r.message ?? "transaction not found");
  const msgs: Record<string, string>[] = r.tx?.body?.messages ?? [];
  const post = msgs.find((m) => String(m["@type"]).endsWith("MsgPostRollupData"));
  const dep = msgs.find((m) => String(m["@type"]).endsWith("MsgDepositToRollup"));
  if (!post) throw new Error("this transaction carries no rollup post");
  const bytes = Uint8Array.from(atob(post.data), (ch) => ch.charCodeAt(0));
  const claim = parseClaim(bytes);
  const decision = parseDecision(bytes);
  return { claim, decision, poster: post.poster, rollup: post.rollup_id, deposit: dep?.amount, height: Number(r.tx_response.height ?? 0), code: Number(r.tx_response.code ?? -1), time: String(r.tx_response.timestamp ?? "") };
}

/** A decode button's output: the fields a judge compares, read from the chain just now. */
export function decodedView(d: Awaited<ReturnType<typeof decodePost>>, expect: { flight?: string; poster?: string }) {
  const m = (a?: string, b?: string) => (b === undefined ? "" : a === b ? ` <span class="badge ok">matches</span>` : ` <span class="badge bad">differs</span>`);
  const body = d.claim ?? d.decision;
  return `<div class="evs">
    ${evidence("Status", d.code === 0 ? `Success · block ${d.height.toLocaleString()}` : `Failed (code ${d.code})`)}
    ${evidence("Rollup", esc(d.rollup))}
    ${evidence("Poster (signer)", `<code>${esc(d.poster)}</code>${m(d.poster, expect.poster)}`)}
    ${d.claim ? evidence("flight", `<code>${esc(d.claim.flight)}</code>${m(d.claim.flight, expect.flight)}`) : ""}
    ${d.decision ? evidence("decision", `${d.decision.approve ? "approve" : "reject"} · flight <code>${esc(d.decision.flight)}</code>${m(d.decision.flight, expect.flight)}`) : ""}
    ${d.deposit ? evidence("Deposit", `${qor(d.deposit)} QOR into the claims pool`) : ""}
  </div>
  <pre class="bytes">${esc(JSON.stringify(body, null, 2))}</pre>`;
}

/* ---------- the demo investigator key: opens sealed records in the browser ---------- */

let demoKey: { address: string; seed: string } | undefined;
export async function loadDemoKey() {
  if (!demoKey) {
    const res = await fetch("/demo-investigator.json");
    if (!res.ok) throw new Error("the demo investigator key isn't published on this site");
    const k = await res.json();
    demoKey = { address: k.address, seed: k.mlkem1024Seed };
  }
  return demoKey;
}

/** Open a flight's sealed record with the demo key and re-run the six rules here. */
export async function rerunRules(flightId: string): Promise<{ verdict: Verdict; records: number; parts: number; errors: string[]; open: ReturnType<typeof openFlight> }> {
  const key = await loadDemoKey();
  await withBodies();
  const open = openFlight(data as unknown as InvestigatorData, flightId, key);
  const permit = open.permit;
  const verdict = permit ? judge(open.recs as never, permit, open.errors) : open.verdict;
  return { verdict, records: open.recs.length, parts: open.segments, errors: open.errors, open };
}
