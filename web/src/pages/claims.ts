/** Claims: a public claim form, a lookup by address, and one timeline per claim. */
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { parseClaim } from "../../../rollup/src/flight/posts";
import { FLEET } from "../../../rollup/src/flight/fleet";
import {
  $, $$, ACCOUNT_URL, badge, busy, claimId, client, data, depositOf, esc, every, evidence, fail, flights, flightTime, hash, how, pageHead, payoutFor, qor, refreshData, result, short, svc, txHash, when,
  type Claim, type Flight,
} from "../core";
import { flightLink, resolveTxs, stageOf, timeline } from "../cases";
import { balanceUqor, CLAIM_FUNDS_QOR, createWallet, fileClaim, fileFingerprint, forgetWallet, loadWallet, restoreWallet, sendQor, type ClaimWallet } from "../wallet";

const FILED_KEY = "skyproof.filed.v1";
const filed = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(FILED_KEY) ?? "{}");
  } catch {
    return {};
  }
};
const remember = (flight: string, victim: string, tx: string) => {
  try {
    localStorage.setItem(FILED_KEY, JSON.stringify({ ...filed(), [`${flight}|${victim}`]: tx }));
  } catch {
    /* the timeline still finds it once it is in a batch */
  }
};

export function statusBadge(c: Claim) {
  const s = stageOf(c).stage;
  if (s === "paid") return badge("ok", `Paid ${qor(payoutFor(c)!.amount)} QOR`);
  if (s === "payout") return badge("live", "Payout in challenge window");
  if (s === "rejected") return badge("bad", c.decision ? "Rejected by insurer" : "Rejected");
  if (s === "review") return badge("warn", c.missing ? "No record · with insurer" : "With insurer");
  if (s === "judged") return badge("live", "Payout being signed");
  return badge("plain", "Waiting for the watchtower");
}

export function render(params: string[]) {
  if (params[0] && params[0] !== "new" && params[1]) return claimPage(params[0], params[1]);
  const rows = [...data.claims].reverse();
  return `
  <section class="wrap page">
    ${pageHead("Claims", "Hurt by a drone? File a claim with a 1 QOR deposit. If the drone broke a safety rule you're paid automatically: compensation plus your deposit back. If not, an insurer reviews it.", `<div class="btn-row"><a class="btn primary" href="#/claims/new" id="toForm">File a claim</a><a class="btn" href="#lookup" id="toLookup">Track my claim</a></div>`)}
    <div class="card flush">
      <div class="scroll"><table class="table">
        <thead><tr><th>Claim</th><th>Flight</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows.map((c) => `<tr data-href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}"><td><b>${esc(claimId(c))}</b><span class="muted block tiny">“${esc(c.note.slice(0, 70))}${c.note.length > 70 ? "…" : ""}”</span></td><td>${flightLink(c.flight)}</td><td>${statusBadge(c)}</td><td><a class="link" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}">Timeline →</a></td></tr>`).join("") || `<tr><td colspan="4" class="empty">No claims yet. Data read ${esc(when(data.generatedAt))}.</td></tr>`}</tbody>
      </table></div>
    </div>

    <section class="sec" id="lookup">
      <div class="sec-h"><h2>Track my claim</h2><p>Enter the address that filed it, or your payout address.</p></div>
      <form class="card" id="lk"><div class="row"><input id="addr" placeholder="qor1…" autocomplete="off" spellcheck="false" /><button class="btn primary">Find</button></div><div id="lkOut" aria-live="polite"></div></form>
    </section>

    <section class="sec" id="file">
      <div class="sec-h"><h2>File a claim</h2><p>Signed with a quantum-safe key (ML-DSA-87), straight from this page.</p></div>
      <div class="card" id="fileBox"></div>
    </section>
  </section>`;
}

/* ---------- one claim's page ---------- */

function claimPage(flight: string, victim: string) {
  const c = data.claims.find((x) => x.flight === flight && x.victim === victim);
  const tx = filed()[`${flight}|${victim}`];
  const st = stageOf(c, !!tx);
  return `
  <section class="wrap page">
    <a class="back" href="#/claims">← All claims</a>
    <div class="grid-2" style="align-items:start">
      <div class="card">
        <div class="claim-head"><div><span class="role">Claim ${esc(c ? claimId(c) : "just filed")}</span><h1 style="font-size:28px;margin-top:6px">${c ? `“${esc(c.note)}”` : "Your claim"}</h1></div>${c ? statusBadge(c) : badge("plain", "Filed")}</div>
        ${st.next ? `<div class="result wait" style="margin-top:14px"><span class="r-icon">→</span><div><b>Next</b><span>${esc(st.next)}</span></div></div>` : ""}
        <div class="evs">
          ${evidence("Flight", flightLink(flight) + `<br /><code class="tiny">${esc(flight)}</code>`)}
          ${evidence("Claimant", hash(victim, ACCOUNT_URL(victim), "Account"))}
          ${c?.payTo ? evidence("Payout address", hash(c.payTo, ACCOUNT_URL(c.payTo), "Balance")) : ""}
          ${c ? evidence("Deposit", `${qor(depositOf(c))} QOR · refunded with a payout, kept if rejected`) : ""}
          ${c?.when || c?.where ? evidence("When / where", `${esc(c.when ?? "—")} · ${esc(c.where ?? "—")}`) : ""}
          ${c?.evidence ? evidence("Photo fingerprint", `<code>${esc(short(c.evidence, 10))}</code>`, "The photo stays with the claimant; the insurer checks it matches.") : ""}
        </div>
        ${how(`<p>Every line of the timeline comes from QoreChain: the filing is a transaction from the claimant, the batch is anchored on chain, the verdict comes from the drone's signed record, an insurer decision is a signed post, and the payout is a withdrawal in a batch's <code>withdrawals_root</code>, executed after the one-hour challenge window. Batches carry no claim ID, so a payout is matched to its claim by payout address.</p>`)}
      </div>
      <div class="card"><h2 style="font-size:20px">Timeline</h2><div id="tl">${timeline(flight, victim, tx)}</div></div>
    </div>
  </section>`;
}

/* ---------- the list page ---------- */

async function liveClaimsOf(addr: string) {
  const q = encodeURIComponent(`message.sender='${addr}'`);
  const r = await fetch(`/api/rest/cosmos/tx/v1beta1/txs?query=${q}&pagination.limit=50&order_by=ORDER_BY_DESC`).then((x) => x.json());
  const out: { flight: string; note: string; txhash: string; height: number }[] = [];
  for (const t of r.tx_responses ?? []) {
    if (t.code !== 0) continue;
    for (const m of t.tx?.body?.messages ?? []) {
      if (!String(m["@type"]).endsWith("MsgPostRollupData") || m.rollup_id !== data.rollup.rollupId) continue;
      const c = parseClaim(Uint8Array.from(atob(m.data), (ch) => ch.charCodeAt(0)));
      if (c) out.push({ flight: c.flight, note: c.note, txhash: t.txhash, height: Number(t.height) });
    }
  }
  return out;
}

export function ready(params: string[]) {
  if (params[0] && params[0] !== "new" && params[1]) {
    const [flight, victim] = params;
    resolveTxs($("#tl"));
    every(20_000, async () => {
      if (await refreshData().catch(() => false)) {
        const el = document.getElementById("tl");
        if (el) {
          el.innerHTML = timeline(flight, victim, filed()[`${flight}|${victim}`]);
          resolveTxs(el);
        }
      }
    });
    return;
  }
  $$<HTMLTableRowElement>("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => {
    if (!(e.target as HTMLElement).closest("a")) location.hash = tr.dataset.href!;
  }));
  $("#toForm").onclick = (e) => {
    e.preventDefault();
    $("#file").scrollIntoView({ behavior: "smooth" });
  };
  $("#toLookup").onclick = (e) => {
    e.preventDefault();
    $("#lookup").scrollIntoView({ behavior: "smooth" });
  };
  $("#lk").addEventListener("submit", async (e) => {
    e.preventDefault();
    const addr = $<HTMLInputElement>("#addr").value.trim().toLowerCase();
    const out = $("#lkOut");
    if (!/^qor1[02-9ac-hj-np-z]{20,90}$/.test(addr)) {
      out.innerHTML = result("bad", "That isn't a QoreChain address", "It starts with qor1.");
      return;
    }
    busy(out, "Reading your claims from QoreChain…");
    await refreshData().catch(() => false);
    const mine = data.claims.filter((c) => c.victim === addr || c.payTo === addr);
    let fresh: Awaited<ReturnType<typeof liveClaimsOf>> = [];
    try {
      fresh = (await liveClaimsOf(addr)).filter((l) => !mine.some((c) => c.flight === l.flight));
    } catch {
      /* the saved data is still shown */
    }
    for (const l of fresh) remember(l.flight, addr, l.txhash);
    out.innerHTML = mine.length || fresh.length
      ? `<div class="stack" style="margin-top:14px">${mine.map((c) => `<a class="card" style="text-decoration:none;padding:14px 16px" href="#/claims/${encodeURIComponent(c.flight)}/${encodeURIComponent(c.victim)}"><div class="claim-head"><b>${esc(claimId(c))} · “${esc(c.note.slice(0, 60))}”</b>${statusBadge(c)}</div></a>`).join("")}${fresh.map((l) => `<a class="card" style="text-decoration:none;padding:14px 16px" href="#/claims/${encodeURIComponent(l.flight)}/${encodeURIComponent(addr)}"><div class="claim-head"><b>Just filed · “${esc(l.note.slice(0, 60))}”</b>${badge("plain", "Waiting for the next batch")}</div></a>`).join("")}</div>`
      : `<p class="muted" style="margin-top:12px">No claims from this address on QoreChain.</p>`;
  });
  const want = params[0] === "new" ? params[1] : undefined;
  renderFileBox(loadWallet(), flights.some((f) => f.id === want) ? want : undefined);
  if (params[0] === "new") requestAnimationFrame(() => $("#file").scrollIntoView({ block: "start" }));
}

/* ---------- file a claim ---------- */

const PAY_KEY = "skyproof.payTo";
const savedPayTo = () => {
  try {
    return localStorage.getItem(PAY_KEY) ?? "";
  } catch {
    return "";
  }
};
const QOR_ADDR = /^qor1[02-9ac-hj-np-z]{38,90}$/;
const distM = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => Math.hypot((a.lat - b.lat) * 111_320, (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
function flightWindow(f: Flight): { start?: number; end?: number } {
  const start = flightTime(f.id)?.getTime();
  if (start === undefined) return {};
  const hs = f.segs.map((s) => s.height);
  const span = hs.length ? (Math.max(...hs) - Math.min(...hs)) * 2000 : 0;
  return { start, end: start + Math.max(60_000, span + 30_000) };
}

function renderFileBox(w: ClaimWallet | undefined, flight?: string) {
  const box = $("#fileBox");
  if (!w) {
    box.innerHTML = `
      <div class="field">
        <div class="result ok"><span class="r-icon">i</span><div><b>No wallet needed.</b><span>A claim on QoreChain must be signed by an account with a quantum-safe (ML-DSA-87) key and carry a 1 QOR deposit. Most people don't have one, so this page makes a claim wallet for you. Its key is created in your browser and never leaves it, and it is yours: your payout and your deposit back land in it, and you can send them on to any other QoreChain wallet whenever you like. If you already have one, you can have the payout sent there directly (step 6).</span></div></div>
        <div class="btn-row"><button class="btn primary lg" id="wNew">Start my claim</button><button type="button" class="linkbtn" id="wHave">I filed before: restore my claim wallet</button></div>
        <div class="result warn"><span class="r-icon">!</span><div><b>Judges: the live demo does all of this in one click.</b><span><a class="link" href="#/demo">Open the live demo</a>. It funds a fresh wallet from the demo faucet.</span></div></div>
        <form id="wRestore" hidden class="field"><label><span>Your 24 recovery words</span><textarea id="wWords" rows="2" autocomplete="off" spellcheck="false"></textarea></label><button class="btn">Restore</button></form>
        <div id="fileOut" aria-live="polite"></div>
      </div>`;
    $("#wNew").onclick = async () => {
      try {
        localStorage.removeItem(PAY_KEY);
      } catch {
        /* nothing to forget */
      }
      renderFileBox(await createWallet(), flight);
    };
    $("#wHave").onclick = () => ($("#wRestore").hidden = false);
    $("#wRestore").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        renderFileBox(await restoreWallet($<HTMLTextAreaElement>("#wWords").value), flight);
      } catch (err) {
        fail($("#fileOut"), err);
      }
    });
    return;
  }
  box.innerHTML = `
    <div class="field">
      <div class="ev" style="border:1px solid var(--line);border-radius:12px"><span class="ev-k">Your claim wallet</span><span class="ev-v">${hash(w.address, ACCOUNT_URL(w.address), "Balance")} <span class="badge plain" id="wBal">Checking…</span></span></div>
      <div id="wFund" hidden>${result("warn", `Fund your claim wallet with ${CLAIM_FUNDS_QOR} test QOR`, "That is the 1 QOR deposit (back with your payout) plus network fees. Send it from any QoreChain wallet, or judges can use the demo faucet below. This page checks every few seconds.")}
        <p class="tiny" style="margin-top:8px"><button type="button" class="btn sm" id="wFaucet">Judges: fund it from the demo faucet</button> <span class="muted" id="wFaucetOut">Sends 1.6 test QOR to this new, empty address.</span></p></div>
      <form id="claimForm" class="field">
        <label><span>2. Where did it happen?</span><small>Click the map. Circles are where each registered drone may fly; red ones are no-fly zones.</small></label>
        <div id="cMap" class="claim-map"></div>
        <p class="tiny muted" id="cPinNote">No place chosen yet.</p>
        <div class="grid-2">
          <label><span>3. When?</span><input type="datetime-local" id="cWhen" /><small><button type="button" class="linkbtn" id="cDemoTime">Use a time a flight was in the air</button></small></label>
          <label><span>Drone ID, if you saw it <em class="muted">(optional)</em></span><select id="cDrone"><option value="">No / not sure</option>${Object.keys(data.drones).map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("")}</select></label>
        </div>
        <fieldset><legend>4. Which flight?</legend><p class="tiny muted" id="cHint"></p><div id="cMatch"></div></fieldset>
        <label><span>5. What happened?</span><textarea id="cNote" rows="3" maxlength="280" required placeholder="e.g. The parcel fell on my car near the drop point."></textarea></label>
        <label><span>Describe the place <em class="muted">(optional, public)</em></span><input id="cWhere" maxlength="140" placeholder="e.g. car park behind 12 Main St" /></label>
        <fieldset><legend>6. Where should the payout go?</legend>
          <label class="match-row"><input type="radio" name="cPay" value="self" checked /><span class="grow"><b>My claim wallet</b><span class="muted block tiny">The wallet this page made for you, shown above. Simplest.</span></span></label>
          <label class="match-row"><input type="radio" name="cPay" value="own" /><span class="grow"><b>A QoreChain wallet I already have</b><span class="muted block tiny">Only if you have one. Paste its address (qor1…).</span><input id="cPayTo" placeholder="qor1…" class="mono" autocomplete="off" spellcheck="false" /></span></label>
        </fieldset>
        <label><span>Photo proof <em class="muted">(optional)</em></span><input type="file" id="cPhoto" accept="image/*" /><small>The photo stays on your device. Only its SHA-256 fingerprint goes on chain.</small><small class="mono" id="cPhotoHash"></small></label>
        <div class="btn-row"><button class="btn primary lg" id="cSend" disabled>Pay the 1 QOR deposit and file</button><span class="tiny muted">Deposit refunded with your payout · fees about 0.3 QOR</span></div>
      </form>
      <div id="fileOut" aria-live="polite"></div>
      <div class="money" id="wMoney">
        <h4>This wallet and its money are yours</h4>
        <p class="tiny muted">It is an ordinary QoreChain account. Nobody else, not SkyProof and not the insurer, holds its key. Your payout lands here, and you can get it out in either of two ways.</p>
        <div class="money-step"><b>1. Keep your 24 recovery words.</b><span class="tiny muted">They are the wallet. With them you can open it again on any device ("I filed before: restore my claim wallet"). Write them down: if you clear this browser without them, the wallet is gone.</span>
          <p class="mono words" id="wWordsShow" hidden>${esc(w.mnemonic)}</p>
          <div class="btn-row"><button type="button" class="btn sm" id="wShow">Show words</button><button type="button" class="btn sm" id="wCopyWords">Copy words</button></div></div>
        <form class="money-step" id="wSend"><b>2. Send your QOR to another wallet.</b><span class="tiny muted">Any QoreChain address: a wallet app, an exchange account, a friend. Signed quantum-safe like every SkyProof transaction.</span>
          <div class="grid-2"><label><span>To address</span><input id="wTo" class="mono" placeholder="qor1…" autocomplete="off" spellcheck="false" required /></label>
          <label><span>Amount (QOR)</span><input id="wAmt" type="number" min="0.000001" step="0.000001" placeholder="e.g. 6" /></label></div>
          <div class="btn-row"><button class="btn primary sm" id="wSendAll" type="button">Send everything</button><button class="btn sm" id="wSendAmt">Send this amount</button><span class="tiny muted">A small network fee is taken from the balance</span></div>
          <div id="wSendOut" aria-live="polite"></div></form>
        <p class="tiny"><button type="button" class="linkbtn" id="wForget">Remove this wallet from this browser</button></p>
      </div>
    </div>`;
  let funded = false;
  const refresh = async () => {
    try {
      const b = await balanceUqor(w.address);
      funded = Number(b) / 1e6 >= CLAIM_FUNDS_QOR - 0.05;
      $("#wBal").className = `badge ${funded ? "ok" : "warn"}`;
      $("#wBal").textContent = `${qor(b)} QOR`;
      $("#wFund").hidden = funded;
      $<HTMLButtonElement>("#cSend").disabled = !funded;
    } catch {
      $("#wBal").textContent = "Balance unavailable";
    }
  };
  refresh();
  every(8000, () => document.body.contains(box) && !funded && refresh());
  $("#wFaucet").onclick = async () => {
    const out = $("#wFaucetOut");
    $<HTMLButtonElement>("#wFaucet").disabled = true;
    out.innerHTML = `<i class="spin"></i> Asking the demo faucet…`;
    try {
      const r = await svc<{ tx: string }>("/fund", { address: w.address });
      out.innerHTML = `Sent: ${txHash(r.tx)}`;
      setTimeout(refresh, 4000);
    } catch (e) {
      out.innerHTML = `<span class="alert">${esc(e instanceof Error ? e.message : String(e))}</span>`;
      $<HTMLButtonElement>("#wFaucet").disabled = false;
    }
  };
  $("#wShow").onclick = () => {
    const p = $("#wWordsShow");
    p.hidden = !p.hidden;
    $("#wShow").textContent = p.hidden ? "Show words" : "Hide words";
  };
  $("#wCopyWords").onclick = async () => {
    try {
      await navigator.clipboard.writeText(w.mnemonic);
      $("#wCopyWords").textContent = "Copied";
    } catch {
      $("#wWordsShow").hidden = false;
    }
  };
  const sendOut = async (amount: bigint | "all") => {
    const out = $("#wSendOut");
    const to = $<HTMLInputElement>("#wTo").value.trim();
    if (!QOR_ADDR.test(to)) return void (out.innerHTML = result("bad", "That isn't a QoreChain address", "It should start with qor1."));
    if (to === w.address) return void (out.innerHTML = result("bad", "That is this wallet", "Paste the address of the wallet you want to send to."));
    if (amount !== "all" && amount <= 0n) return void (out.innerHTML = result("bad", "Enter an amount", "Or use Send everything."));
    const btns = [$<HTMLButtonElement>("#wSendAll"), $<HTMLButtonElement>("#wSendAmt")];
    btns.forEach((b) => (b.disabled = true));
    try {
      const r = await sendQor(client, w, to, amount, (step) => busy(out, step));
      out.innerHTML = result("ok", `Sent ${qor(r.amountUqor)} QOR`, `To ${esc(short(to))}. Fee ${qor(r.feeUqor)} QOR.`) + evidence("Transfer", txHash(r.txhash), "MsgSend from your claim wallet, confirmed on QoreChain.");
      funded = false;
      refresh();
    } catch (e) {
      fail(out, e);
    } finally {
      btns.forEach((b) => (b.disabled = false));
    }
  };
  $("#wSendAll").onclick = () => sendOut("all");
  $("#wSend").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = Number($<HTMLInputElement>("#wAmt").value);
    sendOut(Number.isFinite(v) ? BigInt(Math.round(v * 1e6)) : 0n);
  });
  $("#wForget").onclick = () => {
    if ($("#wForget").dataset.sure !== "1") {
      $("#wForget").dataset.sure = "1";
      $("#wForget").textContent = "Click again: I saved my words";
      return;
    }
    forgetWallet();
    renderFileBox(undefined, flight);
  };

  // which flight: by place and time
  let picked = flight ?? "";
  let pin: { lat: number; lon: number } | undefined;
  const dronesHere = () => Object.entries(data.drones).filter(([, d]) => !pin || (d.permit && distM(pin, d.permit.area) <= d.permit.area.r)).map(([id]) => id);
  const noRecordId = (d: string) => `${d}@${$<HTMLInputElement>("#cWhen").value || "unknown-time"}`;
  const renderMatch = () => {
    const drone = $<HTMLSelectElement>("#cDrone").value;
    const whenV = $<HTMLInputElement>("#cWhen").value;
    const t = whenV ? new Date(whenV).getTime() : NaN;
    const here = dronesHere();
    const all = flights
      .filter((f) => (!drone || f.drone === drone) && here.includes(f.drone))
      .map((f) => {
        const { start, end } = flightWindow(f);
        const off = Number.isNaN(t) || start === undefined ? 0 : t < start ? start - t : t > end! ? t - end! : 0;
        return { f, start, end, off };
      })
      .sort((a, b) => (Number.isNaN(t) ? (b.start ?? 0) - (a.start ?? 0) : a.off - b.off));
    const cands = all.filter((c) => Number.isNaN(t) || c.off <= 3 * 3600_000).slice(0, 8);
    const others = cands.length ? [] : all.slice(0, 4);
    const nrDrones = drone ? [drone] : pin && here.length ? here : ["unknown-drone"];
    const nrIds = nrDrones.map(noRecordId);
    if (!picked || ![...cands.map((c) => c.f.id), ...others.map((c) => c.f.id), ...nrIds].includes(picked)) picked = cands.find((c) => c.off === 0)?.f.id ?? cands[0]?.f.id ?? nrIds[0];
    const row = (c: (typeof cands)[number]) => `<label class="match-row"><input type="radio" name="cPick" value="${esc(c.f.id)}"${c.f.id === picked ? " checked" : ""} /><span class="grow"><b>${esc(c.f.name)}</b><span class="muted block tiny">Drone ${esc(c.f.drone)} · took off ${esc(when(c.start))}</span></span>${!Number.isNaN(t) && c.off === 0 ? badge("ok", "In the air then") : ""}</label>`;
    $("#cHint").textContent = pin || !Number.isNaN(t) ? "Closest matches first." : "Click the map or give the time to find the drone.";
    $("#cMatch").innerHTML =
      (cands.length ? cands.map(row).join("") : `<p class="tiny muted">No flight matches${others.length ? "; nearest ones below" : ""}.</p>${others.map(row).join("")}`) +
      nrDrones.map((d, k) => `<label class="match-row"><input type="radio" name="cPick" value="${esc(nrIds[k])}"${picked === nrIds[k] ? " checked" : ""} /><span class="grow"><b>My flight isn't listed${d === "unknown-drone" ? "" : `: claim against ${esc(d)}`}</b><span class="muted block tiny">If the operator publishes no record in time, the insurer reviews it knowing they kept none.</span></span></label>`).join("");
    $$<HTMLInputElement>('input[name="cPick"]').forEach((r) => r.addEventListener("change", () => (picked = r.value)));
  };
  const repick = () => {
    picked = "";
    renderMatch();
  };
  $("#cDemoTime").onclick = () => {
    const here = dronesHere();
    const f = flights.find((x) => here.includes(x.drone));
    const at = f && flightTime(f.id);
    if (!at) return;
    const d = new Date(at.getTime() + 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    $<HTMLInputElement>("#cWhen").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    repick();
  };
  if (flight) $<HTMLSelectElement>("#cDrone").value = flights.find((x) => x.id === flight)?.drone ?? "";
  const areas = Object.entries(data.drones).filter(([, d]) => d.permit);
  const map = L.map($("#cMap"), { scrollWheelZoom: false }).setView([19.08, 72.85], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
  areas.forEach(([id, d]) => {
    const a = d.permit!.area;
    L.circle([a.lat, a.lon], { radius: a.r, color: "#0a6cff", weight: 2, fillOpacity: 0.08 }).addTo(map).bindTooltip(`${id} · ${FLEET[id]?.area ?? "permit area"}`);
    for (const z of d.permit!.noFly) L.circle([z.lat, z.lon], { radius: z.r, color: "#ff6b5e", weight: 1, dashArray: "4", fillOpacity: 0.15 }).addTo(map).bindTooltip("No-fly zone");
  });
  if (areas.length) {
    const pts = areas.flatMap(([, d]) => {
      const a = d.permit!.area;
      const dl = a.r / 111_320;
      const dn = dl / Math.cos((a.lat * Math.PI) / 180);
      return [L.latLng(a.lat - dl, a.lon - dn), L.latLng(a.lat + dl, a.lon + dn)];
    });
    map.fitBounds(L.latLngBounds(pts), { padding: [10, 10] });
  }
  let marker: L.CircleMarker | undefined;
  map.on("click", (e: L.LeafletMouseEvent) => {
    pin = { lat: Math.round(e.latlng.lat * 1e5) / 1e5, lon: Math.round(e.latlng.lng * 1e5) / 1e5 };
    marker?.remove();
    marker = L.circleMarker([pin.lat, pin.lon], { radius: 8, color: "#ffffff", fillColor: "#0a6cff", fillOpacity: 1, weight: 2 }).addTo(map);
    const here = dronesHere();
    $("#cPinNote").innerHTML = `Pinned ${pin.lat}, ${pin.lon}. ${here.length ? `Drones allowed here: <b>${here.map(esc).join(", ")}</b>.` : "No registered drone may fly here."}`;
    repick();
  });
  setTimeout(() => map.invalidateSize(), 60);
  $("#cDrone").addEventListener("change", repick);
  $("#cWhen").addEventListener("change", repick);
  renderMatch();

  let evidenceHash: string | undefined;
  $<HTMLInputElement>("#cPhoto").addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    evidenceHash = f ? await fileFingerprint(f) : undefined;
    $("#cPhotoHash").textContent = evidenceHash ? `Fingerprint: ${evidenceHash}` : "";
  });
  $("#claimForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const flightId = picked;
    const pf = flights.find((x) => x.id === flightId);
    const drone = pf?.drone ?? (flightId.includes("@") ? flightId.split("@")[0] : $<HTMLSelectElement>("#cDrone").value);
    const note = $<HTMLTextAreaElement>("#cNote").value.trim();
    const whenV = $<HTMLInputElement>("#cWhen").value;
    const ownPay = $<HTMLInputElement>('input[name="cPay"][value="own"]').checked;
    const payTo = ownPay ? $<HTMLInputElement>("#cPayTo").value.trim().toLowerCase() : "";
    const out = $("#fileOut");
    if (ownPay && !QOR_ADDR.test(payTo)) return void (out.innerHTML = result("bad", "That payout address isn't a QoreChain address"));
    if (!note) return;
    if (flightId.includes("@") && (!whenV || (!pin && drone === "unknown-drone"))) return void (out.innerHTML = result("bad", "Say when it happened and click where", "For a flight that isn't listed, the claim must name what to look for."));
    if (!data.claimsPool) return void (out.innerHTML = result("bad", "Claims are paused", "The site's data has no claims pool yet."));
    const desc = $<HTMLInputElement>("#cWhere").value.trim();
    const where = [pin ? `${pin.lat},${pin.lon}` : "", desc].filter(Boolean).join(" · ");
    const send = $<HTMLButtonElement>("#cSend");
    send.disabled = true;
    try {
      const claim = { flight: flightId, note, ...(whenV ? { when: whenV } : {}), ...(where ? { where } : {}), ...(evidenceHash ? { evidence: evidenceHash } : {}), ...(drone && drone !== "unknown-drone" ? { drone } : {}), ...(payTo && payTo !== w.address ? { payTo } : {}) };
      const r = await fileClaim(client, w, { rollupId: data.rollup.rollupId, poolAccount: data.claimsPool.account, depositUqor: BigInt(data.claimsPool.depositUqor), claim }, (step) => busy(out, step));
      remember(flightId, w.address, r.txhash);
      location.hash = `#/claims/${encodeURIComponent(flightId)}/${encodeURIComponent(w.address)}`;
    } catch (err) {
      fail(out, err);
      send.disabled = !funded;
    }
  });
}

