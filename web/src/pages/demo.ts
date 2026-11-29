/**
 * The live demo: one saved run, one current step, one main button. Every step is
 * a real QoreChain testnet transaction made by the judge's browser or by the
 * SkyProof service, and every completed step shows the record behind it.
 */
import {
  $, $$, ACCOUNT_URL, BATCH_URL, brokenRules, busy, claimPostOf, client, completedCase, data, depositOf, errText, esc, every, evidence, fail, finalAt, finalIn, flights, hash, how, mins, payoutFor, payoutUqor, POST_URL, qor, refreshData, result, RULE, ruleList, short, sleep, svc, txHash, when,
  type Claim, type SvcStatus,
} from "../core";
import { caseCard, decodePost, decodedView, payoutPostOf, rerunRules, resolveTxs } from "../cases";
import { drawFlight } from "../investigator";
import { simulated, disposeArenas } from "../scene";
import { balanceUqor, fileClaim, newWallet, type ClaimWallet } from "../wallet";

interface DemoRun {
  scenario?: string;
  flight?: string;
  flyTxs?: string[];
  wallet?: ClaimWallet;
  fundTx?: string;
  claimTx?: string;
  note?: string;
  decision?: { approve: boolean; tx: string; reason: string };
}
const RUN_KEY = "skyproof.liveDemo.v1";
let run: DemoRun = {};
const loadRun = () => {
  try {
    run = JSON.parse(localStorage.getItem(RUN_KEY) ?? "{}") as DemoRun;
  } catch {
    run = {};
  }
};
const saveRun = () => {
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify(run));
  } catch {
    /* the run still works for this visit */
  }
};

const SC: { s: string; title: string; what: string; tone: "risky" | "safe" }[] = [
  { s: "cheating", title: "Operator ignores a “No”", what: "Rule broken: paid automatically", tone: "risky" },
  { s: "wind", title: "Too windy, flew anyway", what: "Rule broken: paid automatically", tone: "risky" },
  { s: "normal", title: "Normal delivery", what: "No rule broken: you decide as insurer", tone: "safe" },
  { s: "people_below", title: "Drone waits for a person", what: "No rule broken: you decide as insurer", tone: "safe" },
];
const STEPS = ["Operator flies", "Victim files a claim", "Watchtower judges", "Insurer reviews", "Claimant paid"];

type St = "done" | "now" | "todo" | "skip";
const claim = (): Claim | undefined => (run.flight && run.wallet ? data.claims.find((c) => c.flight === run.flight && c.victim === run.wallet!.address) : undefined);
function states(): St[] {
  const c = claim();
  const s1: St = run.flight ? "done" : "now";
  const s2: St = run.claimTx ? "done" : s1 === "done" ? "now" : "todo";
  const s3: St = c && c.status !== "open" ? "done" : s2 === "done" ? "now" : "todo";
  const s4: St = s3 !== "done" ? "todo" : c!.verdict?.breach ? "skip" : c!.decision || c!.status === "rejected" || c!.status === "paid" ? "done" : "now";
  const pay = c ? payoutFor(c) : undefined;
  const s5: St = c?.status === "rejected" || pay?.tx ? "done" : s4 === "done" || s4 === "skip" ? "now" : "todo";
  return [s1, s2, s3, s4, s5];
}
const current = () => {
  const s = states();
  const i = s.findIndex((x) => x === "now");
  return i < 0 ? 4 : i;
};

let view = 0;
let svcState: SvcStatus | undefined;
let showEarlier = false;

export function render() {
  loadRun();
  view = current();
  return `
  <section class="wrap page">
    <div class="demo-top">
      <header class="page-head" style="margin:0">
        <h1>Live demo</h1>
        <p>Play every role in one claim, live on QoreChain testnet. No wallet needed. Your run is saved in this browser, so you can leave and come back.</p>
      </header>
      <div class="stack" style="justify-items:end;gap:8px">
        <div class="svc" id="svc"><span class="dot"></span><span>Checking the SkyProof service…</span></div>
        <button class="btn sm" id="reset">Start a new run</button>
      </div>
    </div>
    <nav class="stepper" id="stepper" aria-label="Steps"></nav>
    <div class="stage" id="stage"></div>
  </section>`;
}

function renderStepper() {
  const s = states();
  $("#stepper").innerHTML = STEPS.map((t, i) => {
    const st = s[i];
    const tag = st === "done" ? "✓ DONE" : st === "skip" ? "SKIPPED" : st === "now" ? "NOW" : `STEP ${i + 1}`;
    return `<button data-v="${i}" class="${st === "done" || st === "skip" ? "done" : st === "now" ? "now" : ""}${i === view ? " view" : ""}"${st === "todo" ? " disabled" : ""}><i>${tag}</i><b>${i + 1}. ${esc(t)}</b></button>`;
  }).join("");
  $$<HTMLButtonElement>("[data-v]").forEach((b) => (b.onclick = () => {
    view = Number(b.dataset.v);
    paint(true);
  }));
}

/* ---------- the stage: left = what to do, right = the evidence ---------- */

let painted = "";
function signature() {
  const c = claim();
  const pay = c ? payoutFor(c) : undefined;
  return JSON.stringify([view, states(), c?.status, c?.decision, pay?.batch.index, pay?.tx, flights.some((f) => f.id === run.flight), claimPostOf(c ?? { flight: "", victim: "" })?.batch, showEarlier, !!svcState]);
}

function paint(force = false) {
  if (!document.getElementById("stage")) return;
  const sig = signature();
  if (!force && sig === painted) return;
  painted = sig;
  disposeArenas();
  renderStepper();
  const st = states()[view];
  const left = [step1, step2, step3, step4, step5][view]();
  const cur = current();
  const next = (st === "done" || st === "skip") && view < cur ? `<button class="btn primary" id="next" style="margin-top:18px">Continue to step ${cur + 1}: ${esc(STEPS[cur])} →</button>` : "";
  $("#stage").innerHTML = `<div class="card stage-main ${st === "now" ? "hot" : ""}">${left.main}${next}</div><div class="card stage-ev">${left.ev}</div>`;
  document.getElementById("next")?.addEventListener("click", () => {
    view = cur;
    paint(true);
    $("#stepper").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  left.after?.();
  resolveTxs($("#stage"));
}

type Panel = { main: string; ev: string; after?: () => void };
const head = (i: number, role: string, title: string, lead: string) => `<span class="role">Step ${i + 1} · ${role}</span><h2>${title}</h2><p class="lead">${lead}</p>`;
const evHead = (t = "Evidence") => `<h3>${t}</h3>`;
const nothingYet = (what: string) => `${evHead()}<p class="muted tiny" style="margin-top:8px">${what}</p>`;
const budgetLow = () => !!svcState?.faucet && Number(svcState.faucet.balanceQor) < Number(svcState.faucet.perClaimQor);
const dayFull = (k: "fund" | "fly") => !!svcState?.demo && (k === "fund" ? svcState.demo.fundedToday >= svcState.demo.fundLimitPerDay : svcState.demo.flightsToday >= svcState.demo.flightLimitPerDay);

function pausedNote(why: string) {
  const c = completedCase();
  return `${result("warn", "Live runs are paused", esc(why))}${c ? `<p class="tiny muted" style="margin-top:10px">You can still validate the whole flow on a settled case:</p><div style="margin-top:10px">${caseCard(c)}</div>` : ""}`;
}

/* 1. the operator flies */
let chosen = "cheating";
function step1(): Panel {
  const f = flights.find((x) => x.id === run.flight);
  if (!run.flight) {
    if (dayFull("fly")) return { main: head(0, "Drone operator", "Fly a demo route", "") + pausedNote("Today's demo flights are used up."), ev: nothingYet("The replay and its signed log transactions appear here.") };
    return {
      main: `${head(0, "Drone operator", "Fly a demo route", "Pick what happens. The drone signs every part of its log with ML-DSA-87 and posts each one to QoreChain.")}
        <div class="stage-act">
          <div class="choices">${SC.map((x) => `<button class="choice ${x.tone}" data-sc="${x.s}" aria-pressed="${x.s === chosen}"><b>${esc(x.title)}</b><span>${esc(x.what)}</span></button>`).join("")}</div>
          <button class="btn primary lg" id="go">Fly a demo route</button>
          <div id="out" aria-live="polite"></div>
          <p class="tiny muted">About a minute: each log part is its own transaction.</p>
        </div>`,
      ev: nothingYet("The replay, the flight ID and the signed log transactions appear here.") + earlierOffer(),
      after() {
        earlierWire();
        $$<HTMLButtonElement>("[data-sc]").forEach((b) => (b.onclick = () => {
          chosen = b.dataset.sc!;
          $$("[data-sc]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        }));
        $("#go").onclick = fly;
      },
    };
  }
  const sc = SC.find((x) => x.s === run.scenario);
  const txs = run.flyTxs ?? [];
  return {
    main: `${head(0, "Drone operator", "Flown and posted", `“${esc(sc?.title ?? run.scenario)}”. ${txs.length} transactions, one per signed log part.`)}
      <div class="view" id="replay" style="margin-top:16px"><span class="sim-label">Simulated flight · same scenario</span></div>
      <p class="tiny muted" style="margin-top:8px">The replay is a simulation of the scenario you picked. The real record is sealed on chain; step 3 opens it.</p>`,
    ev: `${evHead()}
      <div class="evs">
        ${evidence("Flight ID", `<code>${esc(run.flight)}</code>`)}
        ${evidence("Signed log parts", f ? `${f.segs.length} parts · ${f.records} records · ${f.intact ? '<span class="badge ok">signatures valid</span>' : '<span class="badge bad">check failed</span>'}` : `${txs.length} transactions <span class="muted">(listed on Flights after the next batch, about a minute)</span>`)}
        ${txs.slice(0, 3).map((t, i) => evidence(`Log transaction ${i + 1}`, txHash(t))).join("")}
        ${txs.length > 3 ? evidence("", `<span class="muted">and ${txs.length - 3} more</span>`) : ""}
      </div>
      <div class="result ok" style="margin-top:14px"><span class="r-icon">→</span><div><b>Check: open a log part and match its flight ID.</b><span>${f ? `<a class="link" href="#/flights/${encodeURIComponent(f.id)}/part/0">Open part 1 of this flight</a>: its signed header shows <code>flight</code> = the ID above.` : "The parts appear on the Flights page once the next batch settles."}</span></div></div>
      ${how(`<p>Each part is a <code>MsgPostRollupData</code> to rollup <code>${esc(data.rollup.rollupId)}</code>: a header signed by the drone's ML-DSA-87 key (flight ID, part number, hash of the previous part, hash of the sealed body) and a body sealed with ML-KEM-1024. The Flights page re-checks every signature in your browser.</p>`)}`,
    after() {
      simulated($("#replay"), run.scenario ?? "normal", { autoplay: true, compact: true });
    },
  };
}

async function fly() {
  const out = $("#out");
  $<HTMLButtonElement>("#go").disabled = true;
  const t0 = Date.now();
  busy(out, "Flying and posting each signed, sealed part to QoreChain…");
  const tick = setInterval(() => {
    if (!out.isConnected) return clearInterval(tick);
    busy(out, `Flying and posting each signed, sealed part to QoreChain… ${Math.round((Date.now() - t0) / 1000)} s`);
  }, 1000);
  try {
    const r = await svc<{ flight: string; txs: string[] }>("/fly", { scenario: chosen, drone: "SKY-001" });
    run = { scenario: chosen, flight: r.flight, flyTxs: r.txs };
    saveRun();
    view = 0;
    paint(true);
  } catch (e) {
    fail(out, e);
    const b = document.getElementById("go") as HTMLButtonElement | null;
    if (b) b.disabled = false;
  } finally {
    clearInterval(tick);
  }
}

/* 2. the victim files a claim */
function step2(): Panel {
  if (!run.claimTx) {
    if (budgetLow() || dayFull("fund"))
      return { main: head(1, "Person on the ground", "File a claim for this flight", "") + pausedNote(budgetLow() ? "The demo faucet is nearly empty." : "Today's demo wallets are used up."), ev: nothingYet("The filing transaction appears here.") };
    const note = run.scenario === "wind" ? "The parcel blew onto my parked car and dented the roof." : "The parcel fell on me near the drop point.";
    return {
      main: `${head(1, "Person on the ground", "File a claim for this flight", "Your browser makes a fresh wallet with a quantum-safe key. The demo faucet funds it with 1.25 test QOR: the 1 QOR refundable deposit plus about 0.15 QOR of network fees.")}
        <div class="stage-act">
          <label><span>What happened?</span><textarea id="note" rows="2" maxlength="280">${esc(note)}</textarea></label>
          <button class="btn primary lg" id="go">File a claim for this flight</button>
          <div id="out" aria-live="polite"></div>
        </div>`,
      ev: nothingYet("The filing hash, the claimant address and the deposit appear here."),
      after() {
        $("#go").onclick = fileIt;
      },
    };
  }
  return {
    main: `${head(1, "Person on the ground", "Claim filed", `“${esc(run.note)}”`)}
      <p class="muted" style="margin-top:12px">Signed in your browser with ML-DSA-87 and posted with a 1 QOR deposit into the claims pool. The deposit comes back with the payout; a false claim loses it.</p>`,
    ev: `${evHead()}
      <div class="evs">
        ${evidence("Filing transaction", txHash(run.claimTx))}
        ${evidence("Claimant", hash(run.wallet!.address, ACCOUNT_URL(run.wallet!.address), "Balance"))}
        ${evidence("Flight ID", `<code>${esc(run.flight)}</code>`)}
        ${evidence("Deposit", `${qor(data.claimsPool?.depositUqor ?? "1000000")} QOR into the claims pool`)}
        ${evidence("Funded by", txHash(run.fundTx), "The demo faucet's transfer to your new wallet.")}
      </div>
      <div class="result ok" style="margin-top:14px"><span class="r-icon">→</span><div><b>Check: match this flight ID and claimant in the filing.</b><span><button class="linkbtn" id="decode">Decode the filing from QoreChain</button></span></div></div>
      <div id="decoded"></div>`,
    after() {
      $("#decode").onclick = async () => {
        const out = $("#decoded");
        busy(out, "Reading the transaction from QoreChain…");
        try {
          out.innerHTML = decodedView(await decodePost(run.claimTx!), { flight: run.flight, poster: run.wallet!.address });
        } catch (e) {
          fail(out, e);
        }
      };
    },
  };
}

async function fileIt() {
  const out = $("#out");
  const note = $<HTMLTextAreaElement>("#note").value.trim() || "Hurt by the drone's parcel.";
  $<HTMLButtonElement>("#go").disabled = true;
  try {
    if (!data.claimsPool) throw new Error("The site's data has no claims pool.");
    run.wallet ??= await newWallet();
    saveRun();
    if (!run.fundTx) {
      busy(out, "Asking the demo faucet to fund your new wallet…");
      const f = await svc<{ tx: string }>("/fund", { address: run.wallet.address });
      run.fundTx = f.tx;
      saveRun();
    }
    busy(out, "Waiting for the QOR to arrive…");
    for (let i = 0; i < 30 && (await balanceUqor(run.wallet.address)) < 1_450_000n; i++) await sleep(3000);
    const r = await fileClaim(client, run.wallet, { rollupId: data.rollup.rollupId, poolAccount: data.claimsPool.account, depositUqor: BigInt(data.claimsPool.depositUqor), claim: { flight: run.flight!, note, drone: "SKY-001" } }, (s) => busy(out, s));
    run.claimTx = r.txhash;
    run.note = note;
    saveRun();
    view = 1;
    paint(true);
  } catch (e) {
    fail(out, e);
    const b = document.getElementById("go") as HTMLButtonElement | null;
    if (b) b.disabled = false;
  }
}

/* 3. the watchtower judges */
function step3(): Panel {
  const c = claim();
  const post = claimPostOf({ flight: run.flight ?? "", victim: run.wallet?.address ?? "" });
  if (!c || c.status === "open") {
    const waiting = svcState?.inbox && svcState.inbox.head > svcState.inbox.consumed ? `${svcState.inbox.head - svcState.inbox.consumed} post(s) waiting for the next batch.` : "";
    return {
      main: `${head(2, "Watchtower", "Checking the six rules", "The always-on watchtower settles your claim into a batch, opens the sealed flight record with its key and checks it against six safety rules.")}
        <div class="stage-act">${result("wait", post ? `Your claim is in batch #${post.batch}. Judging…` : "Waiting for the batch that includes your claim", `Usually one to two minutes. ${esc(waiting)} This page checks every 15 seconds.`)}${ruleList([], true)}</div>`,
      ev: `${evHead()}<div class="evs">${post ? evidence("Claim included in", hash(String(post.batch), BATCH_URL(post.batch), "Batch"), `Inbox post #${post.seq} is your claim.`) : evidence("Claim included in", '<span class="muted">next batch</span>')}</div>${earlierOffer()}`,
      after: earlierWire,
    };
  }
  const broken = brokenRules(c.verdict);
  const pp = payoutPostOf(c);
  const verdictLine = c.verdict?.breach
    ? result("bad", `Rule broken: ${broken.map((r) => esc(RULE[r] ?? r)).join(", ")}`, `${esc(c.verdict.findings[0]?.detail ?? "")}. A proven breach needs no review: the watchtower pays automatically.`)
    : c.missing
      ? result("warn", "No record published", "The operator published no record for this flight in time, so the claim goes to the insurer marked “no record”.")
      : result("ok", "No rule broken", "The drone kept all six rules, so the claim goes to the insurer for a human decision.");
  return {
    main: `${head(2, "Watchtower", "The verdict", "Decided by the rules from the drone's signed record. No person was involved.")}
      <div class="stage-act">${verdictLine}${c.missing ? "" : ruleList(broken)}</div>`,
    ev: `${evHead()}
      <div class="evs">
        ${post ? evidence("Claim judged in", hash(String(post.batch), BATCH_URL(post.batch), "Batch"), `Your claim is inbox post #${post.seq} of this batch.`) : ""}
        ${evidence("Supporting record", `<a class="link" href="#/flights/${encodeURIComponent(c.flight)}">The flight's signed parts</a>`, "Each part's ML-DSA-87 signature verifies in your browser.")}
        ${pp ? evidence("Watchtower payout post", `${hash(String(pp.seq), POST_URL(pp.seq), "Inbox post")} <span data-resolve="${pp.height}|${esc(pp.poster)}">· finding the transaction…</span>`, `In batch #${pp.batch}: ${esc(pp.detail.replace(/^(\d+) uqor/, (_, a) => `${qor(a)} QOR`))}.`) : ""}
      </div>
      ${c.missing ? "" : `<div class="result ok" style="margin-top:14px"><span class="r-icon">→</span><div><b>Check: re-run the six rules yourself.</b><span><button class="linkbtn" id="rerun">Open the sealed record with the demo investigator key and judge it in this browser</button></span></div></div><div id="rerunOut"></div>`}
      ${how(`<p>The watchtower opens each flight's sealed body with its ML-KEM-1024 key, checks every record hashes to the drone-signed header, then runs the same rules code you can run here (<code>rollup/src/rules.ts</code>). A breach becomes a payout the watchtower signs and posts to the inbox, so it lands in the next batch.</p>`)}`,
    after() {
      document.getElementById("rerun")?.addEventListener("click", async () => {
        const out = $("#rerunOut");
        busy(out, "Downloading the sealed parts and opening them here…");
        try {
          const r = await rerunRules(c.flight);
          const mine = brokenRules(r.verdict);
          const same = mine.length === broken.length && mine.every((x) => broken.includes(x));
          out.innerHTML = `${result(same ? "ok" : "bad", same ? "Same result as the watchtower" : "Different result from the watchtower", `${r.parts} sealed parts opened · ${r.records} records${r.errors.length ? ` · problems: ${esc(r.errors.join("; "))}` : " · every record matches the drone's signed head"}`)}${ruleList(mine)}`;
        } catch (e) {
          fail(out, e);
        }
      });
    },
  };
}

/* 4. the insurer reviews (only when no rule was broken) */
function step4(): Panel {
  const c = claim()!;
  const s = states()[3];
  if (s === "skip")
    return {
      main: `${head(3, "Insurer", "Not needed: the breach is proven", "The signed record proves a rule was broken, so nobody has to decide. Start a new run with a safe flight to try the insurer's side.")}`,
      ev: `${evHead()}<p class="muted tiny" style="margin-top:8px">No decision is posted for a proven breach. The payout comes straight from the watchtower (step 3).</p>`,
    };
  if (s === "now" && !run.decision) {
    return {
      main: `${head(3, "Insurer", "Review this claim", c.missing ? "The operator published no record. Decide with what the claimant filed." : "The drone broke no rule, so a person decides. Your decision is signed with the insurer's key and posted on chain.")}
        <div class="stage-act">
          <label><span>Your reason (stored on chain)</span><input id="reason" maxlength="140" value="Demo: reviewed the sealed record and the claimant's account." /></label>
          <div class="btn-row"><button class="btn primary lg" data-ap="1">Approve: pay ${qor(payoutUqor())} QOR + deposit</button><button class="btn lg" data-ap="0">Reject: keep the deposit</button></div>
          <div id="out" aria-live="polite"></div>
          <p class="tiny muted">The full <a class="link" href="#/insurer/demo">insurer desk</a> also checks the claimant's photo. The <a class="link" href="#/investigate/demo">investigator desk</a> opens any sealed record. Both bring you back here.</p>
        </div>`,
      ev: `${evHead("Sealed evidence")}
        <p class="muted tiny" style="margin-top:6px">The public sees only ciphertext. The investigator's ML-KEM-1024 key opens it in your browser.</p>
        <button class="btn" id="open" style="margin-top:12px">Open the sealed record</button><div id="openOut"></div>`,
      after() {
        $("#open").onclick = async () => {
          const out = $("#openOut");
          busy(out, "Opening the sealed parts…");
          try {
            const r = await rerunRules(c.flight);
            out.innerHTML = `${result(r.verdict.breach ? "bad" : "ok", r.verdict.breach ? "Rule broken" : "No rule broken", `${r.parts} parts opened · ${r.records} records`)}${ruleList(brokenRules(r.verdict))}${r.open.permit ? `<div class="mapbox" style="margin-top:12px">${drawFlight(r.open.recs, r.open.permit, r.verdict)}</div>` : ""}`;
          } catch (e) {
            fail(out, e);
          }
        };
        $$<HTMLButtonElement>("[data-ap]").forEach((b) => (b.onclick = async () => {
          const approve = b.dataset.ap === "1";
          const reason = $<HTMLInputElement>("#reason").value.trim();
          $$<HTMLButtonElement>("[data-ap]").forEach((x) => (x.disabled = true));
          busy($("#out"), "Signing with the insurer's key and posting the decision…");
          try {
            const r = await svc<{ tx: string; reason: string }>("/decide", { code: "skyproof-demo", flight: run.flight, victim: run.wallet!.address, approve, reason });
            run.decision = { approve, tx: r.tx, reason: r.reason };
            saveRun();
            paint(true);
          } catch (e) {
            fail($("#out"), e);
            $$<HTMLButtonElement>("[data-ap]").forEach((x) => (x.disabled = false));
          }
        }));
      },
    };
  }
  const d = run.decision ?? (c.decision ? { ...c.decision, tx: "" } : undefined);
  return {
    main: `${head(3, "Insurer", d ? `You ${d.approve ? "approved" : "rejected"} the claim` : "Decision", d ? `“${esc(d.reason)}”` : "")}
      <p class="muted" style="margin-top:12px">${d?.approve ? "The watchtower carries it out on its next check: it signs the payout and posts it into the next batch." : "The deposit stays in the claims pool. Nothing is paid."}</p>`,
    ev: `${evHead()}
      <div class="evs">
        ${evidence("Decision transaction", d?.tx ? txHash(d.tx) : '<span class="muted">—</span>')}
        ${evidence("Signed by", hash(data.insurer ?? "", data.insurer ? ACCOUNT_URL(data.insurer) : undefined, "Account"), "Only this insurer address can decide claims.")}
        ${evidence("Seen by the watchtower", c.decision ? `Yes: ${c.decision.approve ? "approve" : "reject"}` : '<span class="muted">on its next check</span>')}
      </div>
      ${d?.tx ? `<div class="result ok" style="margin-top:14px"><span class="r-icon">→</span><div><b>Check: the decision names your flight and is signed by the insurer.</b><span><button class="linkbtn" id="decode">Decode the decision from QoreChain</button></span></div></div><div id="decoded"></div>` : ""}`,
    after() {
      document.getElementById("decode")?.addEventListener("click", async () => {
        const out = $("#decoded");
        busy(out, "Reading the transaction from QoreChain…");
        try {
          out.innerHTML = decodedView(await decodePost(d!.tx), { flight: run.flight, poster: data.insurer });
        } catch (e) {
          fail(out, e);
        }
      });
    },
  };
}

/* 5. the claimant is paid */
function step5(): Panel {
  const c = claim()!;
  if (c.status === "rejected")
    return {
      main: `${head(4, "Claimant", "Claim rejected", c.decision ? `The insurer rejected it: “${esc(c.decision.reason)}”` : "The signed record shows every rule kept.")}${result("bad", "No payout", `The ${qor(depositOf(c))} QOR deposit stays in the claims pool.`)}`,
      ev: `${evHead()}<p class="muted tiny" style="margin-top:8px">The signed decision is in step 4.</p>`,
    };
  const pay = payoutFor(c);
  if (pay?.tx)
    return {
      main: `<div class="paid"><span class="role">Step 5 · Claimant</span><div class="big" style="margin-top:10px">You were paid ${qor(pay.amount)} QOR</div>
        <div class="split"><div><span>Compensation from the operator's pool</span><b>${qor(payoutUqor())} QOR</b></div><div><span>Your deposit back</span><b>${qor(depositOf(c))} QOR</b></div><div><span>Total, one withdrawal</span><b>${qor(pay.amount)} QOR</b></div></div>
        <p class="muted tiny" style="margin-top:14px">Balance of your demo wallet now: <b id="bal">…</b></p><p class="muted tiny">This wallet is the claimant's own: in a real claim, the <a class="link" href="#/claims">claim page</a> shows its 24 recovery words and a <b>Send</b> button to move the payout to any other QoreChain wallet.</p></div>`,
      ev: `${evHead()}
        <div class="evs">
          ${evidence("Withdrawal", txHash(pay.tx), "MsgExecuteWithdrawal: recipient is your wallet, amount is the total.")}
          ${evidence("Payout batch", hash(String(pay.batch.index), BATCH_URL(pay.batch.index), "Batch"), `withdrawal #${esc(pay.index)}, matched to your claim by payout address.`)}
          ${evidence("Your wallet", hash(pay.recipient, ACCOUNT_URL(pay.recipient), "Balance"))}
        </div>`,
      after() {
        const set = (t: string) => document.getElementById("bal") && ($("#bal").textContent = t);
        balanceUqor(run.wallet!.address).then((b) => set(`${qor(b)} QOR`)).catch(() => set("unavailable"));
      },
    };
  if (pay) {
    const left = finalIn(pay.batch);
    const pct = Math.min(100, Math.max(0, 100 - (left / (data.rollup.challengeWindowSec ?? 3600)) * 100));
    return {
      main: `${head(4, "Claimant", "Payout in the challenge window", `${qor(pay.amount)} QOR is in batch #${pay.batch.index}. For one hour anyone can prove the batch wrong; then QoreChain releases the money.`)}
        <div class="stage-act wait-box">
          <div class="clock" id="clock">${left > 0 ? mins(left) : "0 s"}<small>left · ends ${esc(when(finalAt(pay.batch)))}</small></div>
          <div class="bar"><i id="barFill" style="width:${pct}%"></i></div>
          <p class="tiny muted">You can close this page. Your run is saved: come back after the window to see the withdrawal.</p>
        </div>`,
      ev: `${evHead()}
        <div class="evs">
          ${evidence("Payout batch", hash(String(pay.batch.index), BATCH_URL(pay.batch.index), "Batch"), `withdrawal #${esc(pay.index)}: ${qor(pay.amount)} QOR to ${esc(short(pay.recipient))} (your wallet).`)}
          ${evidence("Window ends", esc(when(finalAt(pay.batch))))}
        </div>${earlierOffer()}`,
      after() {
        earlierWire();
        every(1000, () => {
          const el = document.getElementById("clock");
          if (!el) return;
          const l = finalIn(pay.batch);
          el.firstChild!.textContent = l > 0 ? mins(l) : "0 s";
          const bar = document.getElementById("barFill");
          if (bar) bar.style.width = `${Math.min(100, 100 - (l / (data.rollup.challengeWindowSec ?? 3600)) * 100)}%`;
        });
      },
    };
  }
  return {
    main: `${head(4, "Claimant", "Payout signed, waiting for its batch", "The watchtower posts the payout; the next batch carries it.")}${result("wait", "Waiting for the next batch")}`,
    ev: `${evHead()}<p class="muted tiny" style="margin-top:8px">The payout batch appears here.</p>${earlierOffer()}`,
    after: earlierWire,
  };
}

/** While waiting: inspect an earlier, completed payout (clearly labelled). */
function earlierOffer() {
  const c = completedCase();
  if (!c) return "";
  return `<div style="margin-top:16px"><button class="btn" id="earlier">${showEarlier ? "Hide the completed payout" : "Inspect a completed payout"}</button>
    <p class="tiny muted" style="margin-top:6px">An earlier case that has already settled, so you can check the whole settlement now.</p>
    ${showEarlier ? `<div style="margin-top:12px">${caseCard(c)}</div>` : ""}</div>`;
}
function earlierWire() {
  const b = document.getElementById("earlier");
  if (b) b.onclick = () => {
    showEarlier = !showEarlier;
    paint(true);
  };
}

/* ---------- service status + polling ---------- */

async function status() {
  const el = document.getElementById("svc");
  if (!el) return;
  try {
    svcState = await svc<SvcStatus>("/status");
    const fresh = !!svcState.lastCycleAt && Date.now() - new Date(svcState.lastCycleAt).getTime() < 3 * (svcState.cycleMs || 60_000);
    const runs = svcState.faucet ? Math.floor(Number(svcState.faucet.balanceQor) / Number(svcState.faucet.perClaimQor)) : undefined;
    el.className = `svc ${fresh && svcState.ok ? "on" : "warn"}`;
    el.innerHTML = `<span class="dot"></span><span>Watchtower ${fresh ? "online" : "delayed"}${svcState.busy ? ` · now: ${esc(svcState.busy)}` : ""}${runs !== undefined ? ` · faucet: ${runs} run${runs === 1 ? "" : "s"} left` : ""}</span>`;
  } catch (e) {
    svcState = undefined;
    el.className = "svc warn";
    el.innerHTML = `<span class="dot"></span><span>The demo service isn't answering (${esc(errText(e))}). Settled cases still work.</span>`;
  }
}

export function ready() {
  showEarlier = false;
  painted = "";
  paint(true);
  $("#reset").onclick = () => {
    if (run.claimTx && !confirm("Start a new run? Your current run stays on chain, but this page will forget it.")) return;
    run = {};
    saveRun();
    view = 0;
    paint(true);
  };
  const tick = async () => {
    if (!document.getElementById("stage")) return;
    await status();
    await refreshData().catch(() => false);
    paint();
  };
  tick();
  every(15_000, tick);
}
