/** The role desks: operator, insurer, investigator. Opened from the live demo or the home page. */
import { FLEET } from "../../../rollup/src/flight/fleet";
import {
  $, $$, ACCOUNT_URL, badge, brokenRules, busy, client, data, depositOf, esc, every, evidence, fail, flights, flightTime, hash, isDemoClaim, pageHead, payoutUqor, qor, result, ruleList, short, svc, txHash, when, withBodies,
  type Claim,
} from "../core";
import { flightLink } from "../cases";
import { statusBadge } from "./claims";
import { drawFlight, openFlight, type InvestigatorData } from "../investigator";
import { show } from "../scene";
import { fileFingerprint, keysFromFile, postDecision, type SigningKeys } from "../wallet";
import type { Rec } from "../arena";

const back = (params: string[]) => (params[0] === "demo" ? `<a class="back" href="#/demo">← Back to your demo run</a>` : "");
const DEMO_CODE = "skyproof-demo";

/* ================= insurer ================= */

const practiceClaim = () => data.claims.findIndex((c) => c.decision && c.evidence && !c.missing);

function reviewCard(c: Claim, i: number) {
  return `<div class="card review" data-i="${i}">
    <div class="review-head"><div class="grow"><b>“${esc(c.note)}”</b><span class="muted block tiny">by <code>${esc(short(c.victim))}</code></span></div>${isDemoClaim(c) ? badge("plain", "Judge demo claim") : ""}${c.status === "review" ? badge("warn", "Waiting for you") : statusBadge(c)}</div>
    <div class="evs">
      ${evidence("Flight", flightLink(c.flight))}
      ${evidence("Rules check", c.missing ? "Operator published no record in time" : "No rule broken in the signed record")}
      ${evidence("When / where", `${esc(c.when ?? "—")} · ${esc(c.where ?? "—")}`)}
      ${evidence("Deposit", `${qor(depositOf(c))} QOR (kept if you reject)`)}
      ${evidence("Photo", c.evidence ? `fingerprint <code>${esc(c.evidence.slice(0, 20))}…</code> <label class="btn sm" style="margin-left:8px">Check a photo<input type="file" accept="image/*" hidden data-photo="${i}" /></label>` : '<span class="muted">none filed</span>')}
    </div>
    <div class="btn-row">${c.missing ? "" : `<button class="btn sm" data-open="${i}">Open the sealed flight record</button>`}</div>
    <div id="rv${i}"></div>
    <label><span>Your reason (stored on chain)</span><input data-reason="${i}" maxlength="140" placeholder="e.g. Photo matches the filing and the flight path." /></label>
    <div class="btn-row"><button class="btn primary" data-decide="${i}" data-approve="1" disabled>Approve: pay ${qor(payoutUqor())} QOR + deposit</button><button class="btn" data-decide="${i}" data-approve="0" disabled>Reject: keep the deposit</button></div>
  </div>`;
}

export const insurer = {
  render(params: string[]) {
    const review = data.claims.map((c, i) => [c, i] as const).filter(([c]) => c.status === "review");
    const decided = data.claims.filter((c) => c.decision);
    const practice = practiceClaim();
    return `<section class="wrap page">
      ${back(params)}
      ${pageHead("Insurer desk", "Claims the rules couldn't settle come here: no rule was broken, or the operator published no record. A person decides, and the decision is signed and posted on chain.")}
      <div class="card"><div class="grid-2">
        <label><span>Demo code (judges)</span><input id="insCode" placeholder="type ${DEMO_CODE}" autocomplete="off" spellcheck="false" /><small id="insNote">The real insurer key is never published. The demo code lets the SkyProof service sign with it only for judges' own demo claims.</small></label>
        <label><span>Or the insurer key file</span><input type="file" id="insKey" accept=".json" /><small id="insWho">Not signed in.</small></label>
      </div></div>
      ${practice >= 0 ? `<section class="sec" id="insPractice" hidden><div class="sec-h"><h2>Practice claim</h2><p>Already decided on chain (${data.claims[practice].decision?.approve ? "approved" : "rejected"}). Deciding it here is a dry run. Photos to test: <a class="link" href="/demo-photo.png" download>the real one</a> · <a class="link" href="/demo-photo-wrong.png" download>a different one</a></p></div>${reviewCard(data.claims[practice], practice)}</section>` : ""}
      <section class="sec"><div class="sec-h"><h2>Waiting for review (${review.length})</h2></div><div class="stack">${review.map(([c, i]) => reviewCard(c, i)).join("") || `<div class="card empty">Nothing to review. Claims appear here when the rules find no breach.</div>`}</div></section>
      <section class="sec"><div class="sec-h"><h2>Decided</h2></div><div class="card flush"><div class="scroll"><table class="table"><thead><tr><th>Claim</th><th>Decision</th><th>Reason</th></tr></thead>
        <tbody>${decided.map((c) => `<tr><td><a class="link" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}">“${esc(c.note.slice(0, 60))}”</a></td><td>${statusBadge(c)}</td><td>${esc(c.decision!.reason)}</td></tr>`).join("") || `<tr><td colspan="3" class="empty">No decisions yet</td></tr>`}</tbody></table></div></div></section>
    </section>`;
  },
  ready() {
    let keys: SigningKeys | undefined;
    let kem: { address: string; seed: string } | undefined;
    let demo = false;
    const practice = practiceClaim();
    $<HTMLInputElement>("#insCode").addEventListener("input", async (e) => {
      const v = (e.target as HTMLInputElement).value.trim().toLowerCase();
      if (v.length < DEMO_CODE.length) return;
      if (v !== DEMO_CODE) return void ($("#insNote").innerHTML = `<span class="alert">Wrong code.</span>`);
      try {
        const k = await fetch("/demo-investigator.json").then((r) => r.json());
        if (!keys) kem = { address: k.address, seed: k.mlkem1024Seed };
        demo = true;
        const box = document.getElementById("insPractice");
        if (box) box.hidden = false;
        $$<HTMLButtonElement>(`[data-decide="${practice}"]`).forEach((b) => (b.disabled = false));
        const mine = data.claims.map((c, i) => [c, i] as const).filter(([c]) => isDemoClaim(c) && c.status === "review");
        for (const [, i] of mine) $$<HTMLButtonElement>(`[data-decide="${i}"]`).forEach((b) => (b.disabled = false));
        $("#insNote").innerHTML = `✓ Demo mode on. ${mine.length ? `<b>${mine.length} judge demo claim${mine.length > 1 ? "s" : ""}</b> waiting: deciding one posts a real, signed decision.` : "File a claim on a safe flight in the live demo to decide a real one."}`;
      } catch {
        $("#insNote").innerHTML = `<span class="alert">The demo key isn't published on this site.</span>`;
      }
    });
    $<HTMLInputElement>("#insKey").addEventListener("change", async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const k = JSON.parse(await file.text());
        if (k.role !== "insurer" || !k.secp256k1PrivateKey || !k.mldsa87) throw new Error("not an insurer key");
        if (data.insurer && k.address !== data.insurer) throw new Error("this key is not the rollup's insurer");
        keys = keysFromFile(k);
        kem = { address: k.address, seed: k.mlkem1024Seed };
        $("#insWho").innerHTML = `Signed in as <code>${esc(short(k.address))}</code>. The key stays in this page.`;
        $$<HTMLButtonElement>("[data-decide]").forEach((b) => (b.disabled = false));
      } catch (err) {
        $("#insWho").innerHTML = `<span class="alert">${esc(err instanceof Error ? err.message : String(err))}</span>`;
      }
    });
    $$<HTMLInputElement>("[data-photo]").forEach((inp) =>
      inp.addEventListener("change", async () => {
        const i = Number(inp.dataset.photo);
        const f = inp.files?.[0];
        if (!f) return;
        const same = (await fileFingerprint(f)) === data.claims[i].evidence;
        $(`#rv${i}`).innerHTML = result(same ? "ok" : "bad", same ? "Same photo the claimant filed on chain" : "Not the photo the claimant filed", "Compared by SHA-256 fingerprint.");
      }),
    );
    $$<HTMLButtonElement>("[data-open]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const i = Number(btn.dataset.open);
        if (!kem) return void ($(`#rv${i}`).innerHTML = result("warn", "Type the demo code or load the key file first", "It opens the sealed record."));
        try {
          await withBodies();
          const r = openFlight(data as unknown as InvestigatorData, data.claims[i].flight, kem);
          $(`#rv${i}`).innerHTML = `${ruleList(brokenRules(r.verdict))}<p class="tiny muted" style="margin-top:8px">${r.segments} sealed parts opened · ${r.recs.length} records${r.errors.length ? ` · problems: ${esc(r.errors.join("; "))}` : " · all match the drone's signatures"}</p>${r.permit ? `<div class="mapbox" style="margin-top:10px;max-width:420px">${drawFlight(r.recs, r.permit, r.verdict)}</div>` : ""}`;
        } catch (err) {
          fail($(`#rv${i}`), err);
        }
      }),
    );
    $$<HTMLButtonElement>("[data-decide]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const i = Number(btn.dataset.decide);
        const c = data.claims[i];
        const approve = btn.dataset.approve === "1";
        const reason = $<HTMLInputElement>(`[data-reason="${i}"]`).value.trim();
        const out = $(`#rv${i}`);
        if (!reason) return void (out.innerHTML = result("warn", "Write a reason first", "It is stored on chain with your decision."));
        const lock = (v: boolean) => $$<HTMLButtonElement>(`[data-decide="${i}"]`).forEach((b) => (b.disabled = v));
        if (demo && !keys && i !== practice && isDemoClaim(c)) {
          lock(true);
          busy(out, "Signing with the insurer's key and posting the decision…");
          try {
            const r = await svc<{ tx: string }>("/decide", { code: DEMO_CODE, flight: c.flight, victim: c.victim, approve, reason });
            out.innerHTML = `${result(approve ? "ok" : "bad", `${approve ? "Approved" : "Rejected"}: signed with the insurer's key and posted`, `The watchtower ${approve ? "pays the claimant" : "keeps the deposit"} on its next check.`)}<div class="evs">${evidence("Decision", txHash(r.tx))}</div>`;
          } catch (err) {
            fail(out, err);
            lock(false);
          }
          return;
        }
        if (demo && (i === practice || !keys)) {
          out.innerHTML = `${result(approve ? "ok" : "bad", `Dry run: ${approve ? "approved" : "rejected"}. Nothing was posted.`, `The real decision on chain for this claim: ${c.decision?.approve ? "approved" : "rejected"}, “${esc(c.decision?.reason ?? "")}”.`)}<pre class="bytes">${esc(JSON.stringify({ flight: c.flight, victim: c.victim, approve, reason }, null, 2))}</pre>`;
          return;
        }
        if (!keys) return;
        lock(true);
        try {
          const r = await postDecision(client, keys, data.rollup.rollupId, { flight: c.flight, victim: c.victim, approve, reason }, (s) => busy(out, s));
          out.innerHTML = `${result(approve ? "ok" : "bad", `${approve ? "Approved" : "Rejected"}: decision signed and posted`, `Block ${r.height.toLocaleString()}`)}<div class="evs">${evidence("Decision", txHash(r.txhash))}</div>`;
        } catch (err) {
          fail(out, err);
          lock(false);
        }
      }),
    );
  },
};

/* ================= investigator ================= */

export const investigator = {
  render(params: string[]) {
    const pick = flights.find((f) => f.id === params[1]) ?? flights[0];
    return `<section class="wrap page">
      ${back(params)}
      ${pageHead("Investigator desk", "Every flight's full record is on QoreChain, sealed with ML-KEM-1024. Only a key holder can open it. The investigator holds a read key: it can open any flight, but cannot decide claims or move money.")}
      <div class="card"><div class="grid-3" style="align-items:end">
        <label><span>1. Demo code</span><input id="invCode" placeholder="type ${DEMO_CODE}" autocomplete="off" spellcheck="false" /><small id="invNote">Try a wrong code first: the record stays sealed.</small></label>
        <label><span>2. Flight</span><select id="invFlight">${flights.map((f) => `<option value="${esc(f.id)}"${f === pick ? " selected" : ""}>${esc(f.name)} · ${esc(when(flightTime(f.id)))}</option>`).join("")}</select></label>
        <button class="btn primary" id="invOpen" disabled>3. Open the record</button>
      </div><p class="tiny muted" style="margin-top:10px">Or load a key file: <input type="file" id="invKey" accept=".json" style="width:auto;padding:4px" /></p></div>
      <div id="invOut" class="sec"></div>
    </section>`;
  },
  ready() {
    let key: { address: string; seed: string } | undefined;
    const btn = $<HTMLButtonElement>("#invOpen");
    $<HTMLInputElement>("#invCode").addEventListener("input", async (e) => {
      const v = (e.target as HTMLInputElement).value.trim().toLowerCase();
      if (v.length < DEMO_CODE.length) {
        key = undefined;
        btn.disabled = true;
        return;
      }
      if (v !== DEMO_CODE) {
        key = undefined;
        btn.disabled = true;
        $("#invNote").innerHTML = `<span class="alert">Wrong code. Without the key nobody can read the record, not even this website.</span>`;
        return;
      }
      try {
        const k = await fetch("/demo-investigator.json").then((r) => r.json());
        key = { address: k.address, seed: k.mlkem1024Seed };
        btn.disabled = false;
        $("#invNote").innerHTML = `✓ Demo investigator key loaded (<code>${esc(short(k.address))}</code>).`;
      } catch {
        $("#invNote").innerHTML = `<span class="alert">The demo key isn't published on this site.</span>`;
      }
    });
    $<HTMLInputElement>("#invKey").addEventListener("change", async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const k = JSON.parse(await file.text());
        key = { address: k.address, seed: k.mlkem1024Seed };
        btn.disabled = !key.address || !key.seed;
      } catch {
        $("#invNote").innerHTML = `<span class="alert">That isn't a key file.</span>`;
      }
    });
    btn.addEventListener("click", async () => {
      if (!key) return;
      const out = $("#invOut");
      busy(out, "Opening the sealed parts in your browser…");
      try {
        await withBodies();
        const r = openFlight(data as unknown as InvestigatorData, $<HTMLSelectElement>("#invFlight").value, key);
        out.innerHTML = `<div class="inv"><div class="view" id="invView"></div><div class="card">${result(r.verdict.breach ? "bad" : "ok", r.verdict.breach ? "Rule broken" : "No rule broken", `${r.segments} parts opened · ${r.recs.length} records${r.errors.length ? " · problems found" : " · all match the signed record"}`)}${ruleList(brokenRules(r.verdict))}${r.permit ? `<div class="mapbox" style="margin-top:12px">${drawFlight(r.recs, r.permit, r.verdict)}</div>` : ""}</div></div>`;
        if (r.permit) show($("#invView"), r.recs as Rec[], r.permit, r.verdict, { autoplay: true, compact: true });
      } catch (err) {
        fail(out, err);
      }
    });
  },
};

/* ================= operator ================= */

const SC = [
  ["cheating", "Operator ignores a “No”"],
  ["wind", "Too windy, flew anyway"],
  ["normal", "Normal delivery"],
  ["people_below", "Drone waits for a person"],
];

export const operator = {
  render(params: string[]) {
    const op = data.rollup.creator;
    const pending = data.claims.filter((c) => c.status === "open" || c.status === "review");
    const paid = data.claims.filter((c) => c.status === "paid");
    const cost = (c: Claim) => payoutUqor() + depositOf(c);
    return `<section class="wrap page">
      ${back(params)}
      ${pageHead("Operator desk", "Everything QoreChain holds about this operator's drones. Nobody can edit any of it, not even the operator.")}
      <div class="grid-4">
        <div class="card total"><b id="opBond">${qor(data.rollup.escrowBalance ?? data.rollup.stakeAmount)} QOR</b><span>bond locked in the rollup</span></div>
        <div class="card total"><b>${Object.keys(data.drones).length} · ${flights.length}</b><span>drones · flights on record</span></div>
        <div class="card total"><b>${pending.length}</b><span>claims pending (up to ${qor(pending.reduce((s, c) => s + cost(c), 0n))} QOR)</span></div>
        <div class="card total"><b>${paid.length}</b><span>claims paid · ${qor(paid.reduce((s, c) => s + cost(c), 0n))} QOR</span></div>
      </div>
      <div class="evs">${evidence("Operator (rollup creator)", hash(op, ACCOUNT_URL(op), "Account"))}</div>

      <section class="sec"><div class="sec-h"><h2>Fly a demo flight</h2><p>Every part is signed (ML-DSA-87), sealed (ML-KEM-1024) and posted as its own transaction.</p></div>
        <div class="card"><div class="row" style="flex-wrap:wrap"><select id="opSc" style="flex:1;min-width:200px">${SC.map(([s, t]) => `<option value="${s}">${esc(t)}</option>`).join("")}</select><select id="opDrone" style="flex:1;min-width:200px">${Object.keys(data.drones).filter((d) => FLEET[d]).map((d) => `<option value="${esc(d)}">${esc(d)} · ${esc(FLEET[d].area.split(",")[0])}</option>`).join("")}</select><button class="btn primary" id="opFly">Fly it on QoreChain</button></div><div id="opOut" style="margin-top:12px"></div></div>
      </section>

      <section class="sec"><div class="sec-h"><h2>Live inbox</h2><p id="opNote">Reading the rollup's inbox on QoreChain…</p></div>
        <div class="card flush"><div class="scroll"><table class="table"><thead><tr><th>Post</th><th>From</th><th>Size</th><th>Block</th></tr></thead><tbody id="opLive"></tbody></table></div></div></section>

      <section class="sec"><div class="sec-h"><h2>Drones</h2></div>
        <div class="card flush"><div class="scroll"><table class="table"><thead><tr><th>Drone</th><th>Area</th><th>Flights</th><th>Records</th><th>Rule breaks</th></tr></thead><tbody>${Object.entries(data.drones).map(([id, d]) => {
          const fl = flights.filter((f) => f.drone === id);
          const breaks = fl.filter((f) => f.claims.some((c) => c.verdict?.breach)).length;
          return `<tr><td><b>${esc(id)}</b><span class="muted block tiny">ML-DSA-87 <code>${esc(d.publicKey.slice(0, 14))}…</code></span></td><td>${esc(FLEET[id]?.area ?? "—")}</td><td>${fl.length}</td><td>${fl.reduce((n, f) => n + f.records, 0)}</td><td>${breaks ? badge("bad", String(breaks)) : badge("ok", "None")}</td></tr>`;
        }).join("")}</tbody></table></div></div></section>

      <section class="sec"><div class="sec-h"><h2>Claims against you</h2></div>
        <div class="card flush"><div class="scroll"><table class="table"><thead><tr><th>Claim</th><th>Flight</th><th>Status</th></tr></thead><tbody>${data.claims.map((c) => `<tr><td><a class="link" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}">“${esc(c.note.slice(0, 50))}”</a></td><td>${flightLink(c.flight)}</td><td>${statusBadge(c)}</td></tr>`).join("") || `<tr><td colspan="3" class="empty">No claims</td></tr>`}</tbody></table></div></div>
        <p class="muted tiny" style="margin-top:10px">A bond exit waits while any claim is open or with the insurer, so a victim can always be paid.</p></section>
    </section>`;
  },
  ready() {
    const op = data.rollup.creator;
    $("#opFly").onclick = async () => {
      const b = $<HTMLButtonElement>("#opFly");
      const out = $("#opOut");
      b.disabled = true;
      busy(out, "Flying and posting each signed, sealed part to QoreChain… (about a minute)");
      try {
        const r = await svc<{ flight: string; txs: string[]; drone: string }>("/fly", { scenario: $<HTMLSelectElement>("#opSc").value, drone: $<HTMLSelectElement>("#opDrone").value });
        out.innerHTML = `${result("ok", `Flight posted: ${r.txs.length} transactions`, `It joins the flight list after the next batch (about a minute).`)}<div class="evs">${evidence("Flight ID", `<code>${esc(r.flight)}</code>`)}${evidence("First part", txHash(r.txs[0]))}</div>`;
      } catch (e) {
        fail(out, e);
      } finally {
        b.disabled = false;
      }
    };
    const known = new Map(data.posts.map((p) => [`${p.height}|${p.poster}`, p]));
    const label = (poster: string, height: number) => {
      const k = known.get(`${height}|${poster}`);
      if (k) return k.kind === "header" ? "Flight part (signed header)" : k.kind === "sealed body" ? "Flight part (sealed record)" : k.kind === "withdrawal" ? "Watchtower payout" : k.kind[0].toUpperCase() + k.kind.slice(1);
      if (poster.startsWith("deposit:")) return "Deposit";
      if (poster === op) return "Operator post";
      if (poster === data.insurer) return "Insurer decision";
      return "Claim or other post";
    };
    const tick = async () => {
      if (!document.getElementById("opLive")) return;
      try {
        const [inbox, roll] = await Promise.all([client.rest.getInbox(data.rollup.rollupId), client.rest.getRollup(data.rollup.rollupId)]);
        const head = inbox.headSequence;
        const seqs = Array.from({ length: Math.min(10, head) }, (_, i) => head - i);
        const rows = await Promise.all(seqs.map((q) => client.rest.getPostedData(data.rollup.rollupId, q).catch(() => undefined)));
        if (!document.getElementById("opLive")) return;
        $("#opLive").innerHTML = rows.map((r, i) => (r ? `<tr><td><b>#${r.sequence}</b> ${esc(label(r.poster, r.height))}</td><td><code>${r.poster.replace("deposit:", "") === op ? "you" : esc(short(r.poster.replace("deposit:", "")))}</code></td><td>${r.size.toLocaleString()} B</td><td>${r.height.toLocaleString()}</td></tr>` : `<tr><td colspan="4" class="muted">#${seqs[i]} no longer kept by the chain</td></tr>`)).join("");
        $("#opNote").textContent = `${head.toLocaleString()} posts · ${inbox.consumedSequence.toLocaleString()} settled${head > inbox.consumedSequence ? ` · ${head - inbox.consumedSequence} waiting for the next batch` : ""} · updates every 10 s`;
        if (roll.escrowBalance) $("#opBond").textContent = `${qor(roll.escrowBalance)} QOR`;
      } catch {
        if (document.getElementById("opNote")) $("#opNote").textContent = "Couldn't reach QoreChain right now.";
      }
    };
    tick();
    every(10_000, tick);
  },
};
