/** Flights: a short list; the selected flight's replay, signed log parts and the "Change one byte" test. */
import { $, $$, ACCOUNT_URL, BATCH_URL, badge, brokenRules, busy, client, data, esc, evidence, fail, flights, flightTime, hash, how, pageHead, POST_URL, result, RULE, when, type Flight } from "../core";
import { claimId } from "../core";
import { rerunRules } from "../cases";
import { show, simulated, disposeArenas } from "../scene";
import { headerBytes, hex, verifyHeaderBytes } from "../verify";
import { sha256 } from "@noble/hashes/sha2";
import type { Rec } from "../arena";

type Filter = "all" | "broken" | "safe" | "demo";
let filter: Filter = "all";
const outcomeOf = (f: Flight) => {
  const c = f.claims[f.claims.length - 1];
  if (!c) return badge("plain", "No claim");
  if (c.verdict?.breach) return badge("bad", `Rule broken`);
  if (c.status === "paid") return badge("warn", "Insurer approved");
  if (c.status === "review") return badge("warn", "With insurer");
  if (c.status === "rejected") return badge("ok", "Claim rejected");
  return badge("plain", "Claim open");
};
const matches = (f: Flight) =>
  filter === "all" ? true : filter === "demo" ? f.demo : filter === "broken" ? f.claims.some((c) => c.verdict?.breach) : !f.claims.some((c) => c.verdict?.breach);

export function render(params: string[]) {
  const id = params[0];
  const sel = flights.find((f) => f.id === id) ?? flights[0];
  return `
  <section class="wrap page">
    ${pageHead("Flights", "Every drone flight on chain. Pick one to replay it and check its signed record.")}
    <div class="fl-layout">
      <aside>
        <div class="fl-filter"><div class="seg">${(["all", "broken", "safe", "demo"] as Filter[]).map((k) => `<button data-f="${k}" class="${k === filter ? "on" : ""}">${{ all: "All", broken: "Rule broken", safe: "Safe", demo: "Judge runs" }[k]}</button>`).join("")}</div></div>
        <div class="fl-list" id="flList">${list(sel?.id)}</div>
      </aside>
      <div id="flDetail">${sel ? detail(sel) : `<div class="card empty">No flights on record yet.</div>`}</div>
    </div>
  </section>`;
}

function list(selId?: string) {
  const xs = flights.filter(matches);
  return xs.length
    ? xs.map((f) => `<a class="fl-item ${f.id === selId ? "on" : ""}" href="#/flights/${encodeURIComponent(f.id)}"><b>${esc(f.name)}</b><span>${esc(when(flightTime(f.id)))} · ${f.segs.length} signed parts ${f.demo ? "· judge run" : ""}</span><span>${outcomeOf(f)} ${f.intact ? badge("ok", "Signatures valid") : badge("bad", "Record broken")}</span></a>`).join("")
    : `<div class="empty card">None match.</div>`;
}

function detail(f: Flight) {
  const t = flightTime(f.id);
  return `<div class="stack">
    <div class="card">
      <div class="claim-head"><div><span class="role">${esc(f.drone)} · ${esc(f.demo ? "judge run" : "flight")}</span><h2 style="font-size:24px;margin-top:6px">${esc(f.name)}</h2></div><div class="btn-row">${outcomeOf(f)}${f.intact ? badge("ok", "All signatures valid") : badge("bad", "Record broken")}</div></div>
      <div class="evs">
        ${evidence("Flight ID", `<code>${esc(f.id)}</code>`)}
        ${evidence("Took off", esc(t ? t.toLocaleString("en-GB") : "—"))}
        ${evidence("Record", `${f.records} records in ${f.segs.length} signed parts, each sealed with ML-KEM-1024`)}
        ${evidence("Drone key", `ML-DSA-87 · <code>${esc(data.drones[f.drone]?.publicKey.slice(0, 20))}…</code>`)}
        ${f.claims.length ? evidence("Claims on it", f.claims.map((c) => `<a class="link" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}">${esc(claimId(c))}</a> ${c.verdict?.breach ? `· broke ${brokenRules(c.verdict).map((r) => esc(RULE[r] ?? r)).join(", ")}` : `· ${esc(c.status)}`}`).join("<br />")) : evidence("Claims on it", `None · <a class="link" href="#/claims/new/${encodeURIComponent(f.id)}">file one</a>`)}
      </div>
    </div>

    <div class="card">
      <div class="sec-h" style="margin-bottom:10px"><h2>Replay</h2><div class="seg" id="replaySeg"><button data-rp="sim" class="on">Simulated</button><button data-rp="real">Real record</button></div></div>
      <div class="view" id="replay"></div>
      <p class="tiny muted" id="replayNote" style="margin-top:8px"></p>
    </div>

    <div class="card" id="parts">
      <div class="sec-h" style="margin-bottom:10px"><h2>Signed log parts</h2><p>Pick a part to check its signature.</p></div>
      <div class="parts">${f.segs.map((s, i) => `<button class="part" data-part="${i}"><span class="pn">PART ${s.header.idx + 1}</span><span>${s.header.n} records · inbox post #${s.seq} · batch #${s.batch}</span>${badge(s.sigOk ? "ok" : "bad", s.sigOk ? "Valid" : "Invalid")}</button>`).join("")}</div>
      <div id="partOut" style="margin-top:16px"></div>
    </div>
  </div>`;
}

let flight: Flight | undefined;
let part = 0;
let bytes: Uint8Array;
let changed = -1;

function partView() {
  const f = flight!;
  const s = f.segs[part];
  const original = headerBytes(s.header);
  if (!bytes) bytes = original.slice();
  const ok = verifyHeaderBytes(bytes, s.signature, data.drones[f.drone].publicKey);
  const text = new TextDecoder().decode(bytes);
  const shown = changed >= 0 ? `${esc(text.slice(0, changed))}<mark>${esc(text[changed])}</mark>${esc(text.slice(changed + 1))}` : esc(text).replace(esc(`"flight":"${f.id}"`), `<mark style="background:#b9f22733;color:var(--lime)">${esc(`"flight":"${f.id}"`)}</mark>`);
  $$<HTMLButtonElement>("[data-part]").forEach((b) => b.classList.toggle("on", Number(b.dataset.part) === part));
  $("#partOut").innerHTML = `
    <div class="lab-box">
      <div class="verdict-big ${ok ? "ok" : "bad"}">${ok ? "✓ Valid" : "✕ Invalid"}<div><span>${ok ? "The drone's ML-DSA-87 signature matches these bytes." : `Byte ${changed} was changed. The same signature no longer matches.`}</span></div></div>
      <div><span class="tiny muted">Signed bytes of part ${s.header.idx + 1} (canonical JSON, ${bytes.length} bytes)${changed < 0 ? ". The highlighted field is the flight ID." : ""}</span><pre class="bytes">${shown}</pre></div>
      <div class="btn-row">
        <button class="btn primary" id="flip"${changed >= 0 ? " disabled" : ""}>Change one byte</button>
        <button class="btn" id="reset"${changed < 0 ? " disabled" : ""}>Reset</button>
        <button class="btn" id="onchain">Compare with QoreChain's copy</button>
      </div>
      <div id="chainOut"></div>
      <div class="evs">
        ${evidence("Inbox post", hash(String(s.seq), POST_URL(s.seq), "Posted data"), "Its data_hash is the SHA-256 of this part's full post.")}
        ${evidence("Settled in", hash(String(s.batch), BATCH_URL(s.batch), "Batch"))}
        ${evidence("Signed by drone", `${esc(f.drone)} · public key <code>${esc(data.drones[f.drone].publicKey.slice(0, 16))}…</code>`)}
        ${evidence("Operator", hash(data.rollup.creator, ACCOUNT_URL(data.rollup.creator), "Account"))}
      </div>
      ${how(`<ol><li>The bytes above are the header exactly as the drone signed it: keys sorted, no spaces.</li><li>Your browser hashes them with the domain tag <code>skyproof/segment-header/v1</code> and checks the ML-DSA-87 signature (${s.signature.length} bytes) against the drone's registered public key.</li><li>“Change one byte” flips one character in your local copy only. The signature was made over the original, so the check fails. Reset restores the original.</li><li>“Compare with QoreChain's copy” fetches the inbox post and checks its <code>data_hash</code> equals the SHA-256 of the post this page holds.</li></ol>`)}
    </div>`;
  $("#flip").onclick = () => {
    // Change a character inside the flight ID (or the record count): a real one-byte edit.
    const at = new TextDecoder().decode(bytes).indexOf(f.id) + f.id.length - 1;
    changed = at > 0 ? at : 10;
    bytes = bytes.slice();
    bytes[changed] = bytes[changed] === 0x31 ? 0x32 : 0x31;
    partView();
  };
  $("#reset").onclick = () => {
    bytes = original.slice();
    changed = -1;
    partView();
  };
  $("#onchain").onclick = async () => {
    const out = $("#chainOut");
    busy(out, "Asking QoreChain for inbox post…");
    try {
      const onChain = await client.rest.getPostedData(data.rollup.rollupId, s.seq);
      const mine = hex(sha256(Uint8Array.from(s.post.match(/../g) ?? [], (x) => parseInt(x, 16))));
      const same = onChain.dataHash.toLowerCase() === mine;
      out.innerHTML = result(same ? "ok" : "bad", same ? "Same bytes as on QoreChain" : "Different from QoreChain", `Inbox post #${s.seq} · block ${onChain.height.toLocaleString()} · data_hash <code>${esc(onChain.dataHash.slice(0, 16))}…</code>`);
    } catch (e) {
      out.innerHTML = result("warn", "QoreChain no longer serves this post's data", `${esc(e instanceof Error ? e.message : String(e))}. The signature check above still holds.`);
    }
  };
}

function replay(mode: "sim" | "real") {
  const f = flight!;
  disposeArenas();
  $$("[data-rp]").forEach((b) => b.classList.toggle("on", b.dataset.rp === mode));
  const root = $("#replay");
  if (mode === "sim") {
    root.innerHTML = "";
    simulated(root, f.scenario || "normal", { autoplay: true, compact: true });
    root.insertAdjacentHTML("afterbegin", `<span class="sim-label">Simulated flight</span>`);
    $("#replayNote").textContent = "A simulation of this flight's scenario. Switch to “Real record” to open the sealed parts with the demo investigator key and replay what the drone actually logged.";
    return;
  }
  busy(root, "Opening the sealed record with the demo investigator key…");
  rerunRules(f.id)
    .then((r) => {
      if (!root.isConnected) return;
      if (!r.open.permit) throw new Error("no permit for this drone");
      root.innerHTML = "";
      show(root, r.open.recs as Rec[], r.open.permit, r.verdict, { autoplay: true, compact: true });
      $("#replayNote").textContent = `The real record: ${r.parts} sealed parts opened in your browser, ${r.records} records${r.errors.length ? `, problems: ${r.errors.join("; ")}` : ", every record matches the drone-signed head"}.`;
    })
    .catch((e) => root.isConnected && fail(root, e));
}

export function ready(params: string[]) {
  flight = flights.find((f) => f.id === params[0]) ?? flights[0];
  $$<HTMLButtonElement>("[data-f]").forEach((b) => (b.onclick = () => {
    filter = b.dataset.f as Filter;
    $$("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    $("#flList").innerHTML = list(flight?.id);
  }));
  if (!flight) return;
  part = params[1] === "part" ? Math.min(flight.segs.length - 1, Math.max(0, Number(params[2]) || 0)) : 0;
  bytes = undefined as unknown as Uint8Array;
  changed = -1;
  $$<HTMLButtonElement>("[data-part]").forEach((b) => (b.onclick = () => {
    part = Number(b.dataset.part);
    bytes = undefined as unknown as Uint8Array;
    changed = -1;
    partView();
  }));
  $$<HTMLButtonElement>("[data-rp]").forEach((b) => (b.onclick = () => replay(b.dataset.rp as "sim" | "real")));
  partView();
  replay("sim");
  if (params[0]) requestAnimationFrame(() => (params[1] === "part" ? $("#parts") : $("#flDetail")).scrollIntoView({ block: "start" }));
}
