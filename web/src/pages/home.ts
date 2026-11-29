import { $, confirmedPayouts, data, esc, flights, qor } from "../core";
import { simulated } from "../scene";

export function render() {
  const paid = confirmedPayouts().reduce((s, p) => s + p.amount, 0n);
  const totals: [string, string, string, string][] = [
    [String(flights.length), "Flights logged", "Every signed flight on chain", "#/flights"],
    [String(data.batches.length), "Batches anchored", "Each one a QoreChain transaction", "#/verify/batches"],
    [`${qor(paid)} QOR`, "Paid out to victims", `${confirmedPayouts().length} confirmed withdrawals`, "#/verify/payouts"],
    [String(data.fraud?.length ?? 0), "Fraud proofs", "False batches caught and slashed", "#/verify/fraud"],
  ];
  return `
  <section class="hero">
    <div class="hero-stage" id="heroStage"></div>
    <div class="hero-shade"></div>
    <div class="wrap" style="width:100%">
      <div class="hero-in">
        <span class="eyebrow">Live on QoreChain testnet · post-quantum</span>
        <h1>Every drone flight,<br /><em>on the record.</em></h1>
        <p class="sub">Drones sign every move with ML-DSA-87. If one breaks a safety rule and hurts someone, the victim files a claim and is paid automatically. No court case.</p>
        <div class="btn-row">
          <a class="btn primary lg" href="#/demo">Try the live demo</a>
          <a class="btn lg" href="#/verify">Verify on chain</a>
        </div>
        <p class="hero-note">No wallet needed. Every step of the demo is a real testnet transaction.</p>
      </div>
    </div>
    <span class="hero-badge">Simulated flight · operator ignores a “No”</span>
  </section>

  <section class="wrap sec">
    <div class="totals">
      ${totals.map(([v, k, s, href]) => `<a class="card total" href="${href}"><b>${esc(v)}</b><span>${esc(k)}</span><em>${esc(s)} →</em></a>`).join("")}
    </div>
  </section>

  <section class="wrap sec">
    <div class="sec-h"><h2>How it works</h2><p>Three steps, all on QoreChain.</p></div>
    <div class="steps3">
      <div class="card step3"><span class="n">01 · FLY</span><h3>Every move is signed</h3><p>The drone asks a safety check before take-off, drop and landing, signs each part of its log with ML-DSA-87 and seals the details with ML-KEM-1024.</p></div>
      <div class="card step3"><span class="n">02 · JUDGE</span><h3>Six rules, no opinions</h3><p>When a victim files a claim, the watchtower checks the signed record against six safety rules. No rule broken? An insurer reviews it.</p></div>
      <div class="card step3"><span class="n">03 · SETTLE</span><h3>Paid from the bond</h3><p>The payout goes into a rollup batch. After a one-hour challenge window QoreChain releases it to the victim's wallet.</p></div>
    </div>
  </section>

  <section class="wrap sec">
    <div class="sec-h"><h2>Who uses it</h2></div>
    <div class="grid-3">
      <a class="card who-card" href="#/operator"><span class="ic">🛸</span><h3>Operator</h3><p>Proves every flight was safe, with a record nobody can edit.</p><span class="more">Operator desk →</span></a>
      <a class="card who-card" href="#/claims"><span class="ic">🙋</span><h3>Claimant</h3><p>Files a claim and is paid when a rule was broken. Deposit back with the payout.</p><span class="more">File or track a claim →</span></a>
      <a class="card who-card" href="#/insurer"><span class="ic">🛡️</span><h3>Reviewer</h3><p>The insurer decides claims the rules can't. The investigator opens sealed records.</p><span class="more">Reviewer desks →</span></a>
    </div>
  </section>

  <section class="wrap sec">
    <div class="card hot" style="display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap">
      <div><span class="eyebrow">For judges</span><h2 style="font-size:24px;margin-top:8px">Validate SkyProof in five minutes</h2><p class="muted" style="margin-top:6px">Six checks, each one action with its expected result.</p></div>
      <a class="btn primary" href="#/judges">Open the checklist</a>
    </div>
  </section>`;
}

export function ready() {
  const stage = $("#heroStage");
  requestAnimationFrame(() => simulated(stage, "cheating", { autoplay: true, compact: true, fill: true, loop: true, seed: 3 }));
}
