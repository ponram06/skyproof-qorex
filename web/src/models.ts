/**
 * 3D models for the arena (all CC0, by Quaternius): two cars, an animated
 * person and two trees. Loaded once, after the scene is already on screen;
 * until then the arena shows its simple built-in shapes.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface Models {
  cars: THREE.Object3D[];
  man: { scene: THREE.Object3D; clips: THREE.AnimationClip[] };
  trees: THREE.Object3D[];
}

let loading: Promise<Models> | undefined;

/** Scale `o` so its largest horizontal side (or its height) is `size`, standing on y = 0, centred. */
function normalise(o: THREE.Object3D, size: number, by: "length" | "height") {
  const box = new THREE.Box3().setFromObject(o);
  const s = box.getSize(new THREE.Vector3());
  const k = size / (by === "height" ? s.y : Math.max(s.x, s.z));
  const wrap = new THREE.Group();
  o.scale.multiplyScalar(k);
  const b2 = new THREE.Box3().setFromObject(o);
  const c = b2.getCenter(new THREE.Vector3());
  o.position.sub(new THREE.Vector3(c.x, b2.min.y, c.z));
  wrap.add(o);
  wrap.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true;
  });
  return wrap;
}

export function loadModels(base = "/models/"): Promise<Models> {
  loading ??= (async () => {
    const L = new GLTFLoader();
    const get = (n: string) => L.loadAsync(`${base}${n}.glb`);
    const [c1, c2, man, t1, t2] = await Promise.all(["car1", "car2", "man", "tree1", "tree2"].map(get));
    return {
      cars: [c1, c2].map((g) => normalise(g.scene, 5.4, "length")),
      man: { scene: normalise(man.scene, 3.6, "height"), clips: man.animations },
      trees: [t1, t2].map((g) => normalise(g.scene, 8, "height")),
    };
  })();
  return loading;
}

/** A car model in `color` (the body paint), lengthwise along +x. */
export function carModel(m: Models, i: number, color?: number) {
  const o = m.cars[i % m.cars.length].clone(true);
  // the models face along z: turn them to the arena's x
  o.rotation.y = Math.PI / 2;
  if (color !== undefined)
    o.traverse((x) => {
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((mt) => {
        const n = (mt as THREE.MeshStandardMaterial).name;
        if (!/blue|lightblue/i.test(n)) return mt;
        const c = (mt as THREE.MeshStandardMaterial).clone();
        c.color.setHex(color);
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
    });
  const g = new THREE.Group();
  g.add(o);
  return g;
}

/** An animated person: play("Walk" | "Idle" | "Death"). */
export function personModel(m: Models) {
  const o = cloneSkinned(m.man.scene);
  const mixer = new THREE.AnimationMixer(o);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const c of m.man.clips) actions.set(c.name.split("_").pop()!, mixer.clipAction(c));
  let current: THREE.AnimationAction | undefined;
  const play = (name: "Walk" | "Idle" | "Death" | "Standing") => {
    const a = actions.get(name);
    if (!a || a === current) return;
    if (name === "Death") {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    a.reset().fadeIn(0.25).play();
    current?.fadeOut(0.25);
    current = a;
  };
  return { object: o, mixer, play };
}
