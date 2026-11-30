/** Judges: validate in five minutes, then the repository, evidence and FAQ. */
import { $$, completedCase, confirmedPayouts, data, esc, flights, pageHead, ROLLUP_URL } from "../core";

const REPO = "https://github.com/ponram06/skyproof-qorex";
/** Set once the pitch video is uploaded. */
const VIDEO_URL = "https://youtu.be/litrk0W_Dxc";
const TICKS = "skyproof.judgeTicks.v1";
const ticks = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(TICKS) ?? "[]");
  } catch {
    return [];
  }
};

function items() {
  const breachFlight = flights.find((f) => f.claims.some((c) => c.verdict?.breach)) ?? flights[0];
  const batch = confirmedPayouts().slice(-1)[0]?.batch ?? data.batches[data.batches.length - 1];
  const paidCase = completedCase("breach");
  const insurerCase = completedCase("insurer");
  const fraud = data.fraud?.[0];
  const out: [string, string, string, string, string][] = [];
  if (breachFlight) out.push(["edit", "Change one byte of a signed flight record", "The check goes Valid → Invalid. Reset brings back Valid.", `#/flights/${encodeURIComponent(breachFlight.id)}/part/0`, "Open the record"]);
  if (batch) out.push(["batch", `Verify batch #${batch.index}`, "Settlement receipt valid, and the withdrawals root recomputed in your browser equals the chain's.", `#/verify/${batch.index}`, "Verify it"]);
  if (paidCase) out.push(["paid", "Follow a claim to its payout", `Rule broken → payout batch → withdrawal confirmed on QoreChain for 6 QOR (5 + 1 deposit back).`, `#/claims/${encodeURIComponent(paidCase.flight)}/${encodeURIComponent(paidCase.victim)}`, "Open the timeline"]);
  if (insurerCase?.decision) out.push(["insurer", "See a claim the rules couldn't settle", "No rule broken → a signed insurer decision with its reason → paid.", `#/claims/${encodeURIComponent(insurerCase.flight)}/${encodeURIComponent(insurerCase.victim)}`, "Open the timeline"]);
  out.push(["lab", "Seal and open a record with ML-KEM-1024", "A different key is refused; the investigator key opens the original record.", "#/lab", "Open the lab"]);
  if (fraud) out.push(["fraud", "Check the fraud proof", `QoreChain upheld a fraud proof against batch #${fraud.batch} and slashed the cheater's bond.`, `#/verify/${fraud.tx}`, "Verify it"]);
  return out;
}

export function render() {
  const done = ticks();
  const its = items();
  return `
  <section class="wrap page">
    ${pageHead("For judges", "Validate SkyProof in about five minutes. Each check is one action with the result you should see. Then play every role yourself in the live demo.")}
    <ol class="checklist">
      ${its.map(([id, t, exp, href, cta], i) => `<li class="card ${done.includes(id) ? "ticked" : ""}" data-id="${id}"><button class="cn" data-tick="${id}" title="Mark as checked" style="border:0;cursor:pointer">${done.includes(id) ? "✓" : i + 1}</button><div><b>${esc(t)}</b><div class="exp">${esc(exp)}</div></div><a class="btn sm" href="${href}">${esc(cta)} →</a></li>`).join("")}
    </ol>
    <div class="card hot sec" style="display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap">
      <div><h2 style="font-size:22px">Then do it yourself, live</h2><p class="muted" style="margin-top:6px">Fly, claim, judge and get paid on QoreChain testnet. No wallet needed. During the one-hour wait, inspect a settled payout.</p></div>
      <a class="btn primary" href="#/demo">Open the live demo</a>
    </div>

    <section class="sec">
      <div class="sec-h"><h2>Source and evidence</h2></div>
      <div class="links-grid">
        <a class="card" href="${REPO}" target="_blank" rel="noopener"><b>Repository ↗</b><span>Rollup, watchtower, rules, website. MIT.</span></a>
        <a class="card" href="${REPO}/blob/main/docs/EVIDENCE.md" target="_blank" rel="noopener"><b>Evidence ↗</b><span>Every testnet transaction, with what it proves.</span></a>
        ${VIDEO_URL ? `<a class="card" href="${VIDEO_URL}" target="_blank" rel="noopener"><b>Pitch video ↗</b><span>Three minutes: the problem, the build, the live demo.</span></a>` : ""}
        <a class="card" href="${REPO}/blob/main/docs/THREAT_MODEL.md" target="_blank" rel="noopener"><b>Threat model ↗</b><span>What each role and the demo service can and cannot do.</span></a>
        <a class="card" href="${REPO}/blob/main/docs/DESIGN.md" target="_blank" rel="noopener"><b>Design ↗</b><span>Records, sealing, rules and settlement.</span></a>
        <a class="card" href="${esc(ROLLUP_URL())}" target="_blank" rel="noopener"><b>Rollup on chain ↗</b><span><code>${esc(data.rollup.rollupId)}</code> · ${esc(data.rollup.executionVm)} · ${esc(data.rollup.settlementMode)}</span></a>
      </div>
    </section>

    <section class="sec">
      <div class="sec-h"><h2>Questions</h2></div>
      <div class="card faq">
        <details><summary>What is real and what is simulated?</summary><p>Every transaction, batch, claim, decision and payout is real, on QoreChain testnet (<code>${esc(data.chainId)}</code>). The 3D replays labelled “Simulated flight” are animations of the scenario. “Real record” on the Flights page replays what the drone actually logged, opened from its sealed parts.</p></details>
        <details><summary>Why does a payout take an hour?</summary><p>SkyProof is an optimistic rollup. Every batch has a ${(data.rollup.challengeWindowSec ?? 3600) / 60}-minute challenge window in which anyone can prove it wrong. Only after that does QoreChain release a withdrawal. The fraud proof on the Verify page shows the window doing its job.</p></details>
        <details><summary>Who decides a claim?</summary><p>If the drone's signed record breaks one of the six rules, the watchtower pays automatically. If no rule was broken, or the operator published no record in time, the insurer decides with a signed post. A rejected claim keeps its deposit in the pool.</p></details>
        <details><summary>What does the demo service hold?</summary><p>It runs the operator, watchtower and faucet for the demo, and signs insurer decisions only for claims filed from wallets the demo faucet funded. Real claims need the real insurer key. The threat model lists what its API can and cannot do.</p></details>
        <details><summary>Where is the post-quantum cryptography?</summary><p>ML-DSA-87 signs every flight log part, every batch anchor, every claim and decision. ML-KEM-1024 seals every flight record. The Q-Day Lab lets you try both.</p></details>
        <details><summary>How is a payout matched to a claim?</summary><p>A batch's withdrawals carry only recipient and amount. The site matches a payout to a claim by payout address, in order, and says so wherever it does. Each demo run uses a fresh wallet, so its match is exact.</p></details>
      </div>
    </section>
  </section>`;
}

export function ready() {
  $$<HTMLButtonElement>("[data-tick]").forEach((b) => (b.onclick = () => {
    const id = b.dataset.tick!;
    const t = ticks();
    const next = t.includes(id) ? t.filter((x) => x !== id) : [...t, id];
    try {
      localStorage.setItem(TICKS, JSON.stringify(next));
    } catch {
      /* a convenience */
    }
    const li = b.closest("li")!;
    li.classList.toggle("ticked", next.includes(id));
    b.textContent = next.includes(id) ? "✓" : String([...li.parentElement!.children].indexOf(li) + 1);
  }));
}
