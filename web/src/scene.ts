/** The 3D arena instances on the current page, disposed when the page changes. */
import { mountArena, type ArenaHandle, type Rec } from "./arena";
import { simulate, SIM_SCENARIOS, type SimScenario } from "../../rollup/src/sim/sim";
import { DEMO_PERMIT } from "../../rollup/src/flight/scenarios";
import { judge, type Permit, type Verdict } from "../../rollup/src/rules";

let arenas: ArenaHandle[] = [];
export const disposeArenas = () => {
  arenas.forEach((a) => a.dispose());
  arenas = [];
};

export function show(root: HTMLElement, recs: Rec[], permit: Permit, verdict: Verdict, opts: Parameters<typeof mountArena>[4] = {}) {
  const a = mountArena(root, recs, permit, verdict, { dusk: false, ...opts });
  arenas.push(a);
  return a;
}

/** A simulated replay of a scenario (labelled "Simulated flight" wherever it is shown). */
export function simulated(root: HTMLElement, scenario: string, opts: Parameters<typeof mountArena>[4] = {}) {
  const sc = ((SIM_SCENARIOS as readonly string[]).includes(scenario) ? scenario : "normal") as SimScenario;
  const recs = simulate({ scenario: sc, flight: `sim-${sc}`, drone: "SKY-001", permit: DEMO_PERMIT, permitHash: "demo", seed: 7 + SIM_SCENARIOS.indexOf(sc) });
  const verdict = judge(recs, DEMO_PERMIT);
  return { arena: show(root, recs as Rec[], DEMO_PERMIT, verdict, opts), verdict };
}
