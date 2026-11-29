/**
 * Q-Day Lab: two hands-on exercises, all in the browser.
 *  1. Sign the same message with ML-DSA-87 and with ECDSA (secp256k1), edit it, watch both fail.
 *  2. Seal a sample flight record with ML-KEM-1024, try a wrong key, open it with the investigator key.
 */
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2";
import { kemKeypairFromSeed, openEnvelope, sealEnvelope } from "@qorechain/rdk";
import { $, busy, data, esc, fail, how, pageHead, result } from "../core";
import { loadDemoKey } from "../cases";
import { hex } from "../verify";

const enc = new TextEncoder();
const dec = new TextDecoder();
const SAMPLE = "Drone SKY-001 · DROP approved by the safety check · 14:02:07 · parcel 2.1 kg";
const RECORD = JSON.stringify({ seq: 47, t: 1795889871532, k: "SAMPLE", lat: 19.06612, lon: 72.86321, alt: 58, wind: 4.2 }, null, 1);
const clip = (h: string, n = 96) => (h.length > n ? `${h.slice(0, n)}… (${h.length / 2} bytes)` : h);

export function render() {
  return `
  <section class="wrap page">
    ${pageHead("Q-Day Lab", "Two hands-on exercises with the cryptography SkyProof runs on. Everything happens in your browser; nothing is sent anywhere.")}

    <section class="card" id="ex1">
      <span class="ex-n">EXERCISE 1</span>
      <h2 style="font-size:24px;margin:6px 0 6px">Sign and tamper</h2>
      <p class="muted">Sign the same message with ML-DSA-87 (what every SkyProof drone uses) and with ECDSA (what most blockchains use today). Then edit the message.</p>
      <label style="margin-top:16px;display:block"><span>Message</span><textarea id="msg" rows="2">${esc(SAMPLE)}</textarea></label>
      <div class="btn-row" style="margin-top:12px"><button class="btn primary" id="sign">Sign with both</button><button class="btn" id="undo" disabled>Restore the signed message</button></div>
      <div class="lab-grid" style="margin-top:16px">
        <div class="card scheme" id="s1"><h3>ML-DSA-87 <span class="badge live">post-quantum</span></h3><p class="muted tiny">Not signed yet.</p></div>
        <div class="card scheme" id="s2"><h3>ECDSA secp256k1 <span class="badge warn">classical</span></h3><p class="muted tiny">Not signed yet.</p></div>
      </div>
      ${how(`<p><b>Today both catch an edit:</b> a signature covers the exact bytes, so changing one character breaks it.</p>
        <p><b>After Q-Day they differ.</b> ECDSA's security rests on the discrete-logarithm problem. A large quantum computer running Shor's algorithm solves it, recovers the private key from the public key, and can then sign an edited record that verifies. ML-DSA-87 (NIST FIPS 204) is built on module lattices; no known quantum algorithm breaks it.</p>
        <p><b>Why it matters here:</b> flight records back insurance payouts and disputes for years. A record signed with ECDSA today could be re-signed by whoever holds a quantum computer later. SkyProof signs every log part, every batch anchor and every claim with ML-DSA-87.</p>`, "Why does the difference matter?")}
    </section>

    <section class="card sec" id="ex2">
      <span class="ex-n">EXERCISE 2</span>
      <h2 style="font-size:24px;margin:6px 0 6px">Seal and open</h2>
      <p class="muted">Flight records are public on chain but sealed with ML-KEM-1024, so nobody sees where people live. Seal a sample record to the demo investigator, try another key, then open it with the right one.</p>
      <label style="margin-top:16px;display:block"><span>Sample flight record</span><pre class="bytes" id="plain">${esc(RECORD)}</pre></label>
      <div class="btn-row" style="margin-top:12px"><button class="btn primary" id="seal">1. Seal it</button><button class="btn" id="wrong" disabled>2. Try a different key</button><button class="btn" id="right" disabled>3. Open with the investigator key</button></div>
      <div id="sealOut" style="margin-top:14px"></div>
      <div id="openOut" style="margin-top:10px"></div>
      ${how(`<ol><li>Sealing uses the QoreChain RDK's <code>sealEnvelope</code>, the same call the drones use: a fresh ML-KEM-1024 encapsulation to each member's public key, then the record encrypted with the shared secret, bound to chain <code>${esc(data.chainId)}</code> and rollup <code>${esc(data.rollup.rollupId)}</code>.</li><li>“A different key” is a freshly generated ML-KEM-1024 key. Decapsulation gives a different secret, so the content key fails its commitment check.</li><li>The investigator key is the published demo key (testnet only). Real flights are sealed to the watchtower, insurer and investigator; the Flights page opens them the same way.</li></ol>`)}
    </section>
  </section>`;
}

export function ready() {
  /* ---------- exercise 1 ---------- */
  let signed: { msg: string; pq: { pk: Uint8Array; sig: Uint8Array }; ec: { pk: Uint8Array; sig: Uint8Array } } | undefined;
  const msg = $<HTMLTextAreaElement>("#msg");
  const show = () => {
    if (!signed) return;
    const m = enc.encode(msg.value);
    const okPq = ml_dsa87.verify(signed.pq.sig, m, signed.pq.pk);
    const okEc = secp256k1.verify(signed.ec.sig, sha256(m), signed.ec.pk, { prehash: false });
    const edited = msg.value !== signed.msg;
    $<HTMLButtonElement>("#undo").disabled = !edited;
    const card = (name: string, tag: string, ok: boolean, k: { pk: Uint8Array; sig: Uint8Array }, quantum: string) => `
      <h3>${name} ${tag}</h3>
      <div class="verdict-big ${ok ? "ok" : "bad"}">${ok ? "✓ Valid" : "✕ Invalid"}<div><span>${ok ? "The signature matches this exact message." : "The message changed after signing. The signature no longer matches."}</span></div></div>
      <div class="meter"><span>Public key</span><b>${k.pk.length.toLocaleString()} bytes</b></div>
      <div class="meter"><span>Signature</span><b>${k.sig.length.toLocaleString()} bytes</b></div>
      <pre class="bytes" style="max-height:90px">${esc(clip(hex(k.sig)))}</pre>
      <p class="tiny" style="color:${quantum.startsWith("Safe") ? "var(--ok)" : "var(--warn)"}">${quantum}</p>`;
    $("#s1").innerHTML = card("ML-DSA-87", '<span class="badge live">post-quantum</span>', okPq, signed.pq, "Safe after Q-Day: no known quantum attack recovers the key.");
    $("#s2").innerHTML = card("ECDSA secp256k1", '<span class="badge warn">classical</span>', okEc, signed.ec, "At risk after Q-Day: Shor's algorithm recovers the private key from the public key, so forged edits would verify.");
  };
  $("#sign").onclick = () => {
    const m = enc.encode(msg.value);
    const kp = ml_dsa87.keygen();
    const sk = secp256k1.utils.randomSecretKey();
    signed = {
      msg: msg.value,
      pq: { pk: kp.publicKey, sig: ml_dsa87.sign(m, kp.secretKey) },
      ec: { pk: secp256k1.getPublicKey(sk), sig: secp256k1.sign(sha256(m), sk, { prehash: false }) },
    };
    $("#sign").textContent = "Sign again (new keys)";
    show();
    const tip = document.getElementById("tip");
    if (!tip) $("#ex1 .lab-grid").insertAdjacentHTML("beforebegin", `<p class="tiny" id="tip" style="margin-top:12px;color:var(--lime)">Now change one character in the message above.</p>`);
  };
  msg.addEventListener("input", show);
  $("#undo").onclick = () => {
    if (!signed) return;
    msg.value = signed.msg;
    show();
  };

  /* ---------- exercise 2 ---------- */
  let envelope: Uint8Array | undefined;
  let member = "";
  $("#seal").onclick = async () => {
    const out = $("#sealOut");
    busy(out, "Sealing…");
    try {
      const k = await loadDemoKey();
      member = k.address;
      const { publicKey } = kemKeypairFromSeed(k.seed);
      envelope = sealEnvelope({ chainId: data.chainId, rollupId: data.rollup.rollupId, epoch: 0, recipients: [{ member, encapsulationKey: publicKey }], plaintext: enc.encode(RECORD) });
      out.innerHTML = `${result("ok", `Sealed to the demo investigator: ${envelope.length.toLocaleString()} bytes of ciphertext`, `This is what anyone reading the chain sees. The record (${RECORD.length} bytes) is not readable in it.`)}<pre class="bytes">${esc(clip(hex(envelope), 900))}</pre>`;
      $("#openOut").innerHTML = "";
      ($("#wrong") as HTMLButtonElement).disabled = false;
      ($("#right") as HTMLButtonElement).disabled = false;
    } catch (e) {
      fail(out, e);
    }
  };
  $("#wrong").onclick = () => {
    if (!envelope) return;
    const seed = crypto.getRandomValues(new Uint8Array(64));
    try {
      const p = openEnvelope({ envelope, chainId: data.chainId, rollupId: data.rollup.rollupId, member, decapsulationKey: seed });
      $("#openOut").innerHTML = result("bad", "Opened with a wrong key (this should never happen)", esc(dec.decode(p)));
    } catch (e) {
      $("#openOut").innerHTML = result("bad", "A different key can't open it", `Fresh ML-KEM-1024 key <code>${esc(hex(seed).slice(0, 16))}…</code> · the library refused: ${esc(e instanceof Error ? e.message : String(e))}`);
    }
  };
  $("#right").onclick = async () => {
    if (!envelope) return;
    try {
      const k = await loadDemoKey();
      const p = openEnvelope({ envelope, chainId: data.chainId, rollupId: data.rollup.rollupId, member, decapsulationKey: k.seed });
      const same = dec.decode(p) === RECORD;
      $("#openOut").innerHTML = `${result(same ? "ok" : "bad", same ? "Opened with the investigator key: the original record" : "Opened, but the text differs")}<pre class="bytes">${esc(dec.decode(p))}</pre><p class="tiny muted" style="margin-top:8px">Open a real sealed flight the same way: <a class="link" href="#/flights">Flights</a> → Replay → Real record.</p>`;
    } catch (e) {
      fail($("#openOut"), e);
    }
  };
}
