/**
 * Verify: paste a transaction hash or a batch number. The browser works out what
 * the record is and runs the checks that apply, against QoreChain directly.
 */
import { buildSettlementReceipt, decodeQledgerTx, qledgerWithdrawalsRoot, verifySettlementReceipt } from "@qorechain/rdk";
import { sha256 } from "@noble/hashes/sha2";
import { parseClaim, parseDecision } from "../../../rollup/src/flight/posts";
import {
  $, ACCOUNT_URL, BATCH_URL, badge, busy, claimForPayout, client, confirmedPayouts, data, esc, evidence, finalAt, finalIn, flights, hash, how, loadedAt, mins, pageHead, qor, result, RULE, short, txHash, when,
  type Batch,
} from "../core";
import { flightLink } from "../cases";
import { canonical, hex, parseHeaderPost, verifyHeader } from "../verify";

type Check = ["ok" | "bad" | "na", string, string];
const checks = (xs: Check[]) =>
  `<div class="checks">${xs.map(([s, t, d]) => `<div class="check ${s}"><span class="ci">${s === "ok" ? "✓" : s === "bad" ? "✕" : "–"}</span><div><b>${t}</b>${d ? `<div class="cd">${d}</div>` : ""}</div></div>`).join("")}</div>`;
const refreshed = () => `Data last refreshed ${when(loadedAt)}; read from QoreChain ${when(data.generatedAt)}.`;

export function render(params: string[]) {
  const sample = [...data.batches].reverse().find((b) => b.status === "finalized" && b.withdrawals.length) ?? data.batches[0];
  const payouts = confirmedPayouts().reverse();
  return `
  <section class="wrap page">
    ${pageHead("Verify", "Paste any SkyProof transaction hash or a batch number. Your browser identifies the record and checks it against QoreChain directly.")}
    <form class="card" id="vf">
      <div class="vbox"><input id="q" placeholder="Transaction hash (64 hex) or batch number" autocomplete="off" spellcheck="false" value="${esc(params[0] && !["batches", "payouts", "fraud"].includes(params[0]) ? params[0] : "")}" /><button class="btn primary">Verify</button>${sample ? `<button type="button" class="btn" id="try" data-b="${sample.index}">Try a completed batch</button>` : ""}</div>
      <div id="vOut" aria-live="polite"></div>
    </form>

    <section class="sec" id="batches">
      <div class="sec-h"><h2>Batch history</h2><p>${data.batches.length} batches anchored on QoreChain. Click one to verify it.</p></div>
      <div class="card flush"><div class="scroll"><table class="table">
        <thead><tr><th>Batch</th><th>Posts</th><th>Payouts</th><th>Status</th><th>Anchor transaction</th></tr></thead>
        <tbody>${[...data.batches].reverse().map((b) => `<tr data-b="${b.index}"><td><b>#${b.index}</b></td><td>${b.inboxEnd - b.inboxStart}</td><td>${b.withdrawals.length ? b.withdrawals.map((w) => `${qor(w.amount)} QOR`).join(", ") : '<span class="muted">—</span>'}</td><td>${statusOf(b)}</td><td>${txHash(b.tx)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">No batches yet. ${refreshed()}</td></tr>`}</tbody>
      </table></div></div>
    </section>

    <section class="sec" id="payouts">
      <div class="sec-h"><h2>Payouts confirmed</h2><p>${payouts.length} withdrawals executed, ${qor(payouts.reduce((s, p) => s + p.amount, 0n))} QOR in total.</p></div>
      <div class="card flush"><div class="scroll"><table class="table">
        <thead><tr><th>Withdrawal</th><th>Amount</th><th>To</th><th>Batch</th><th>Claim</th><th>Transaction</th></tr></thead>
        <tbody>${payouts.map((p) => { const c = claimForPayout(p.index); return `<tr><td>#${esc(p.index)}</td><td><b>${qor(p.amount)} QOR</b></td><td><code>${esc(short(p.recipient))}</code></td><td>#${p.batch.index}</td><td>${c ? `<a class="link" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}">${c.decision ? "Insurer approved" : "Rule broken"}</a>` : '<span class="muted">—</span>'}</td><td>${txHash(p.tx)}</td></tr>`; }).join("") || `<tr><td colspan="6" class="empty">No payouts yet. ${refreshed()}</td></tr>`}</tbody>
      </table></div></div>
    </section>

    ${auditSection()}

    <section class="sec" id="fraud">
      <div class="sec-h"><h2>Fraud-proof history</h2><p>Batches proven false on chain.</p></div>
      <div class="card flush"><div class="scroll"><table class="table">
        <thead><tr><th>Batch</th><th>Challenger</th><th>Penalty</th><th>Transaction</th></tr></thead>
        <tbody>${(data.fraud ?? []).map((f) => `<tr><td><b>#${esc(f.batch)}</b></td><td><code>${esc(short(f.challenger))}</code></td><td>${qor(f.slashed)} QOR slashed, ${qor(f.burned)} burned</td><td>${txHash(f.tx)}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">No fraud proofs. ${refreshed()}</td></tr>`}</tbody>
      </table></div></div>
      ${data.fraud?.length ? `<p class="muted tiny" style="margin-top:10px">A rogue second submitter posted a batch paying the whole claims pool to itself. QoreChain re-executed it, upheld the fraud proof and slashed its bond. The operator then settled an honest batch in its place.</p>` : ""}
    </section>
  </section>`;
}

/** The independent payout audit: every coin out of the claims pool matched to what was owed. */
function auditSection() {
  const a = data.audit;
  if (!a) return "";
  const bad = a.rows.filter((r) => !r.justified);
  const why = (r: string) => {
    const [id, ...rest] = r.split(": ");
    const f = flights.find((x) => x.id === id);
    const codes = rest.join(": ").split(", ").filter((c) => RULE[c]);
    return `${esc(f ? f.name : id)}: ${codes.length ? `broke ${codes.map((c) => esc(RULE[c])).join(", ")}` : esc(rest.join(": "))}`;
  };
  return `<section class="sec" id="audit">
      <div class="sec-h"><h2>Independent payout audit</h2><p>Checked ${esc(when(a.checkedAt))} from ${a.batches} batches, with no saved state.</p></div>
      ${result(bad.length ? "bad" : "ok", bad.length ? `${bad.length} payout(s) from the claims pool are not justified` : `All ${a.rows.length} payouts from the claims pool are justified`, "A separate program rebuilt everything from QoreChain, worked out what the rules and the insurer allowed, and matched every real withdrawal from the pool against it. Anyone can rerun it: npm run audit in rollup/.")}
      <div class="card flush" style="margin-top:12px"><div class="scroll"><table class="table"><thead><tr><th>Batch</th><th>Paid</th><th>To</th><th>Owed because</th></tr></thead>
        <tbody>${a.rows.map((r) => `<tr><td>#${r.batch}</td><td><b>${qor(r.amount)} QOR</b></td><td><code>${esc(short(r.recipient))}</code></td><td>${r.justified ? "" : badge("bad", "Not justified")} ${why(r.reason)}</td></tr>`).join("")}</tbody></table></div></div>
    </section>`;
}

function statusOf(b: Batch) {
  if (b.status === "finalized") return badge("ok", "Final");
  const left = finalIn(b);
  return left > 0 ? badge("live", `Challenge window · ${mins(left)}`) : badge("warn", b.status);
}

/* ---------- a batch ---------- */

async function verifyBatch(i: number): Promise<string> {
  const b = data.batches.find((x) => x.index === i);
  const raw = await fetch(`/api/rest/qorechain/rdk/v1/batch/${data.rollup.rollupId}/${i}`).then((r) => r.json());
  if (!raw.batch) return result("bad", `Batch #${i} doesn't exist on QoreChain`, `The rollup has ${data.batches.length} batches (0 to ${data.batches.length - 1}).`);
  const cb = raw.batch as Record<string, string>;
  const list: Check[] = [];
  // 1. settlement receipt: anchor + ML-DSA signature, read from chain
  let receipt: Awaited<ReturnType<typeof buildSettlementReceipt>> | undefined;
  try {
    receipt = await buildSettlementReceipt(client, data.rollup.rollupId, i);
    const v = await verifySettlementReceipt(receipt, { client });
    const names: Record<string, string> = { rollupLayerBinding: "Rollup belongs to its layer", batchStateRoot: "Batch state root equals the anchor's", anchorOnChain: "Anchor found on chain, every field equal", creatorAuthority: "Signer key read from chain, not from the receipt", pqcSignature: "Anchor's ML-DSA-87 signature verifies", chainBinding: "Receipt names this chain" };
    for (const [k, ok] of Object.entries(v.checks ?? {})) list.push([ok ? "ok" : "bad", names[k] ?? k, ""]);
    list.unshift([v.valid ? "ok" : "bad", v.valid ? "Settlement receipt valid" : "Settlement receipt not valid", `Mode: ${esc(v.mode)}${v.reason ? ` · ${esc(v.reason)}` : ""}`]);
  } catch (e) {
    list.push(["bad", "Settlement receipt", esc(e instanceof Error ? e.message : String(e))]);
  }
  // 2. withdrawals root recomputed here
  const chainRoot = (cb.withdrawals_root ?? "").toLowerCase();
  if (b) {
    const ws = b.withdrawals.filter((w) => w.index !== undefined).map((w) => ({ index: BigInt(w.index!), recipient: w.recipient, amount: BigInt(w.amount) }));
    const mine = ws.length ? hex(qledgerWithdrawalsRoot(data.chainId, data.rollup.rollupId, ws)) : "";
    list.push([mine === chainRoot ? "ok" : "bad", ws.length ? `Withdrawals root recomputed in your browser from ${ws.length} withdrawal${ws.length > 1 ? "s" : ""}` : "No withdrawals: the chain's withdrawals root is empty", ws.length ? `Computed <code>${esc(short(mine, 10))}</code> · on chain <code>${esc(short(chainRoot || "(empty)", 10))}</code>` : `On chain: <code>${esc(chainRoot || "(empty)")}</code>`]);
  } else list.push(["na", "Withdrawals root", "This batch is newer than the page's data. Reload in a minute to recompute it."]);
  // 3. state root
  list.push(["na", "State root: as anchored", `The receipt checks the anchored root equals the batch's (<code>${esc(short(cb.state_root ?? "", 10))}</code>). A full state replay runs in the watchtower, not in this page.`]);
  // 4. watchtower re-execution
  const w = data.watchtower?.find((x) => x.batch === i);
  list.push(w ? [w.valid ? "ok" : "bad", w.valid ? "Watchtower re-executed it: roots match" : "Watchtower: roots differ", esc(w.note)] : ["na", "Watchtower re-execution", "Not in this page's data yet."]);
  // 5. challenge deadline
  const subT = Number(cb.submitted_time ?? b?.submittedTime ?? 0);
  const left = finalIn({ submittedTime: subT });
  list.push([cb.status === "finalized" || left === 0 ? "ok" : "na", cb.status === "finalized" ? "Challenge window over: final" : `Challenge window open: ${mins(left)} left`, `Deadline ${esc(when(finalAt({ submittedTime: subT })))} (submitted ${esc(when(subT * 1000))} + ${(data.rollup.challengeWindowSec ?? 3600) / 60} min)`]);

  return `${result(list.every((x) => x[0] !== "bad") ? "ok" : "bad", `Batch #${i}: ${list.every((x) => x[0] !== "bad") ? "every check passed" : "a check failed"}`, `${esc(cb.status)} · inbox posts ${esc(cb.inbox_start)}–${esc(cb.inbox_end)} · ${esc(cb.tx_count)} transactions`)}
    ${checks(list)}
    <div class="evs">
      ${evidence("Batch on chain", hash(String(i), BATCH_URL(i), "Batch"))}
      ${b?.tx ? evidence("Anchor transaction", txHash(b.tx), "MsgSubmitBatch: its anchor_signature is the ML-DSA-87 signature checked above.") : ""}
      ${receipt ? evidence("Anchor receipt", `algorithm ${esc(receipt.algorithm)} · main-chain height ${receipt.mainChainHeight.toLocaleString()} · signature <code>${esc(short(receipt.pqcSignature, 10))}</code>`) : ""}
      ${evidence("Roots", `state <code>${esc(short(cb.state_root ?? "", 8))}</code> · prev <code>${esc(short(cb.prev_state_root ?? "", 8))}</code> · withdrawals <code>${esc(short(chainRoot || "(empty)", 8))}</code>`)}
      ${b?.withdrawals.length ? evidence("Withdrawals", b.withdrawals.map((x) => `#${esc(x.index)}: ${qor(x.amount)} QOR → <code>${esc(short(x.recipient))}</code>${x.index && data.withdrawalsExecuted?.[x.index] ? ` · executed ${txHash(data.withdrawalsExecuted[x.index])}` : ""}`).join("<br />")) : ""}
    </div>
    ${receipt ? `<details class="how"><summary>Show the receipt (the bytes that were checked)</summary><pre class="bytes">${esc(JSON.stringify(receipt, null, 2))}</pre></details>` : ""}
    ${how(`<ol><li>The receipt is rebuilt from chain state: the batch, its anchor and the creator's registered ML-DSA-87 key, then the anchor signature is verified (<code>verifySettlementReceipt</code> in the QoreChain RDK).</li><li>The withdrawals root is recomputed here with the RDK's qledger tree (<code>qledgerWithdrawalsRoot</code>) from the withdrawals this page reads, and compared with the chain's.</li><li>The deadline is the batch's submit time plus the rollup's ${(data.rollup.challengeWindowSec ?? 3600) / 60}-minute challenge window.</li></ol>`)}`;
}

/* ---------- a transaction ---------- */

async function verifyTx(h: string): Promise<string> {
  const r = await fetch(`/api/rest/cosmos/tx/v1beta1/txs/${h}`).then((x) => x.json());
  if (!r.tx_response) return result("bad", "Unknown transaction", `QoreChain testnet has no transaction <code>${esc(short(h, 10))}</code>. Check the hash, or it may be on another network.`);
  const t = r.tx_response;
  const msgs: Record<string, string>[] = r.tx?.body?.messages ?? [];
  const type = (m: Record<string, string>) => String(m["@type"]).split(".").pop()!;
  const base = evidence("Transaction", txHash(h)) + evidence("Block", `${Number(t.height).toLocaleString()} · ${esc(when(t.timestamp))} · ${t.code === 0 ? "success" : `failed (code ${t.code})`}`) + evidence("Messages", msgs.map((m) => `<code>${esc(type(m))}</code>`).join(" "));
  const ours = msgs.filter((m) => m.rollup_id === data.rollup.rollupId);
  if (!ours.length) return `${result("warn", "Not a SkyProof transaction", `It is a real QoreChain transaction, but none of its messages touch rollup ${esc(data.rollup.rollupId)}.`)}<div class="evs">${base}</div>`;

  const m = ours.find((x) => type(x) !== "MsgDepositToRollup") ?? ours[0];
  const kind = type(m);
  if (kind === "MsgSubmitBatch") return `${result("ok", `Batch anchor: batch #${esc(m.batch_index)}`, "Running the batch checks.")}<div class="evs">${base}</div><div style="margin-top:14px">${await verifyBatch(Number(m.batch_index))}</div>`;
  if (kind === "MsgExecuteWithdrawal") {
    const b = data.batches.find((x) => x.index === Number(m.batch_index));
    const w = b?.withdrawals.find((x) => x.index === m.withdrawal_index);
    const c = claimForPayout(m.withdrawal_index);
    const list: Check[] = [
      [w ? "ok" : "na", w ? `Withdrawal #${esc(m.withdrawal_index)} is in batch #${esc(m.batch_index)}` : "Withdrawal not in this page's data yet", w ? `The batch lists ${qor(w.amount)} QOR to <code>${esc(short(w.recipient))}</code>` : ""],
      [w && w.recipient === m.recipient && w.amount === m.amount ? "ok" : w ? "bad" : "na", "Recipient and amount match the batch", `${qor(m.amount)} QOR → <code>${esc(short(m.recipient))}</code>`],
      [t.code === 0 ? "ok" : "bad", t.code === 0 ? "Executed: QoreChain checked the Merkle proof against the batch's withdrawals root" : "Execution failed", ""],
    ];
    return `${result(list.every((x) => x[0] !== "bad") ? "ok" : "bad", `Payout: ${qor(m.amount)} QOR to ${esc(short(m.recipient))}`, c ? `Settles claim ${esc(c.flight)} (${c.decision ? "insurer approved" : "rule broken"}).` : "")}${checks(list)}<div class="evs">${base}${evidence("Recipient", hash(m.recipient, ACCOUNT_URL(m.recipient), "Balance"))}${c ? evidence("Claim", `<a class="link" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}">Open its timeline</a>`) : ""}</div>`;
  }
  if (kind === "MsgChallengeBatch") {
    const f = data.fraud?.find((x) => x.tx.toUpperCase() === h.toUpperCase());
    return `${result(t.code === 0 ? "ok" : "bad", `Fraud proof against batch #${esc(m.batch_index)}`, t.code === 0 ? "QoreChain re-executed the batch, upheld the proof and slashed the submitter's bond." : "The challenge failed.")}<div class="evs">${base}${evidence("Challenger", `<code>${esc(m.challenger)}</code>`)}${f ? evidence("Penalty", `${qor(f.slashed)} QOR slashed, ${qor(f.burned)} burned`) : ""}</div>`;
  }
  if (kind === "MsgPostRollupData") {
    const p = Uint8Array.from(atob(m.data), (ch) => ch.charCodeAt(0));
    const magic = new TextDecoder().decode(p.subarray(0, 5));
    const list: Check[] = [];
    let title = "Rollup post";
    let detail = "";
    let extra = "";
    if (magic === "SKYH1") {
      const { header, signature } = parseHeaderPost(hex(p));
      const key = data.drones[header.drone]?.publicKey;
      const ok = !!key && verifyHeader(header, signature, key);
      title = `Signed flight log part ${header.idx + 1} of ${esc(header.flight)}`;
      list.push([ok ? "ok" : "bad", ok ? "Drone's ML-DSA-87 signature verifies in your browser" : "Signature does not verify", `Drone ${esc(header.drone)} · registered key <code>${esc(key?.slice(0, 16) ?? "?")}…</code>`]);
      const f = flights.find((x) => x.id === header.flight);
      list.push([f ? "ok" : "na", f ? "Part of a flight on record" : "Flight not in this page's data yet", f ? flightLink(f.id) : ""]);
      extra = `<details class="how" open><summary>The signed bytes</summary><pre class="bytes">${esc(canonical(header))}</pre></details>`;
    } else if (magic === "SKYB1") {
      const hh = hex(sha256(p));
      const owner = data.headers.map((x) => parseHeaderPost(x.post).header).find((x) => x.body === hh);
      title = "Sealed flight record (ML-KEM-1024 ciphertext)";
      list.push([owner ? "ok" : "na", owner ? `SHA-256 matches the body hash in a drone-signed header` : "No signed header in this page's data names this body", owner ? `Part ${owner.idx + 1} of ${flightLink(owner.flight)}` : `<code>${esc(short(hh, 10))}</code>`]);
      detail = `${p.length.toLocaleString()} bytes. Only a key holder can open it (try the Q-Day Lab).`;
    } else if (magic === "SKYC1") {
      const c = parseClaim(p)!;
      title = `Claim filing for ${esc(c.flight)}`;
      const dep = msgs.find((x) => type(x) === "MsgDepositToRollup");
      list.push([dep ? "ok" : "na", dep ? `Deposit of ${qor(dep.amount)} QOR in the same transaction` : "No deposit (filed before deposits existed)", ""]);
      const known = data.claims.find((x) => x.flight === c.flight && x.victim === m.poster);
      list.push([known ? "ok" : "na", known ? "Claim on record" : "Not in this page's data yet", known ? `<a class="link" href="#/claims/${encodeURIComponent(known.flight)}/${encodeURIComponent(known.victim)}">Open its timeline</a>` : ""]);
      extra = `<pre class="bytes">${esc(JSON.stringify(c, null, 2))}</pre>`;
    } else if (magic === "SKYI1") {
      const d = parseDecision(p)!;
      title = `Insurer decision: ${d.approve ? "approve" : "reject"}`;
      list.push([m.poster === data.insurer ? "ok" : "bad", m.poster === data.insurer ? "Signed by the rollup's insurer" : "Not signed by the rollup's insurer: the watchtower ignores it", `<code>${esc(m.poster)}</code>`]);
      extra = `<pre class="bytes">${esc(JSON.stringify(d, null, 2))}</pre>`;
    } else if (decodeQledgerTx(p)) {
      const q = decodeQledgerTx(p)!;
      title = q.recipient ? `Watchtower payout: ${qor(q.amount)} QOR to ${esc(short(q.recipient))}` : "Ledger transfer";
      detail = "A signed qledger transaction. It becomes a withdrawal in the batch that executes it.";
    } else title = `Rollup post (${p.length} bytes)`;
    return `${result(list.some((x) => x[0] === "bad") ? "bad" : "ok", title, detail)}${list.length ? checks(list) : ""}<div class="evs">${base}${evidence("Poster", `<code>${esc(m.poster)}</code>`)}</div>${extra}`;
  }
  return `${result("ok", `SkyProof transaction: ${esc(kind)}`)}<div class="evs">${base}</div>`;
}

async function run(q: string) {
  const out = $("#vOut");
  const v = q.trim().replace(/^0x/i, "");
  if (!v) return;
  busy(out, "Asking QoreChain…");
  try {
    if (/^\d{1,7}$/.test(v)) out.innerHTML = await verifyBatch(Number(v));
    else if (/^[0-9a-f]{64}$/i.test(v)) out.innerHTML = await verifyTx(v.toUpperCase());
    else out.innerHTML = result("bad", "Not a transaction hash or a batch number", "A transaction hash is 64 hexadecimal characters; a batch number is a whole number like 12.");
  } catch (e) {
    out.innerHTML = result("bad", "Couldn't reach QoreChain", esc(e instanceof Error ? e.message : String(e)));
  }
}

export function ready(params: string[]) {
  $("#vf").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $<HTMLInputElement>("#q").value;
    history.replaceState(null, "", `#/verify/${encodeURIComponent(q.trim())}`);
    run(q);
  });
  document.getElementById("try")?.addEventListener("click", (e) => {
    const b = (e.currentTarget as HTMLElement).dataset.b!;
    $<HTMLInputElement>("#q").value = b;
    run(b);
  });
  document.querySelectorAll<HTMLTableRowElement>("tr[data-b]").forEach((tr) =>
    tr.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a,button")) return;
      $<HTMLInputElement>("#q").value = tr.dataset.b!;
      run(tr.dataset.b!);
      $("#vf").scrollIntoView({ behavior: "smooth" });
    }),
  );
  if (params[0] && ["batches", "payouts", "fraud"].includes(params[0])) requestAnimationFrame(() => document.getElementById(params[0])?.scrollIntoView({ block: "start" }));
  else if (params[0]) run(params[0]);
}

