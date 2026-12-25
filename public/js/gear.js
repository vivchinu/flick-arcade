// Loads the sword, gun and plane models and turns each one to a common pose:
//   swords: blade along +Y, hand at the origin, 1.5 long
//   guns:   barrel along -Z, hand at the origin
//   planes: nose along +Z, 9 wide
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { pickGear } from './gear-list.js';

export const BLADE = 1.5;

// Measured in each model's own units. `still` parts are held level: their
// animation would swing the whole plane off the line the player is flying.
const FIT = {
  starter: { turn: -Math.PI / 2, scale: 0.105, hand: [1.15, 0.75, 0], muzzle: [0, 0.092, -0.31], shot: 0.32 },
  water: { turn: Math.PI, scale: 0.034, hand: [0, -1.9, -2.6], muzzle: [0, 0.103, -0.27] },
  ww1: { turn: 0, scale: 6.6, hand: [0, 0.22, 0], still: ['polySurface172'] },
  cupido: { turn: Math.PI, scale: 2.62, hand: [-0.06, 0.77, 0], still: ['polySurface206'] },
  rustborn: { turn: 0, scale: 61, hand: [0, 0, -0.004], still: ['StaticPlaneParts', 'RustbornPlane'] },
};

const loader = new GLTFLoader();
const cache = new Map();
let reflections = null;

// Metal looks black with nothing to reflect. Only the models get this: set on a
// whole scene it would wash out the painted halls and landscape.
export function studio(renderer) {
  const maker = new THREE.PMREMGenerator(renderer);
  reflections = maker.fromScene(new RoomEnvironment()).texture;
  maker.dispose();
}

export function load(game, id) {
  const file = game === 'blade' ? `sword-${id}` : id;
  if (!cache.has(file)) {
    const promise = loader.loadAsync(`models/${file}.glb`).then((gltf) => {
      gltf.scene.traverse((o) => {
        o.userData.shared = true; // outlives any one game
        if (!o.isMesh) return;
        o.castShadow = true;
        o.material.envMap = reflections;
        o.material.envMapIntensity = 0.8;
      });
      return gltf;
    });
    promise.catch(() => cache.delete(file)); // so a later try can succeed
    cache.set(file, promise);
  }
  return cache.get(file);
}

export async function make(game, id) {
  const item = pickGear(game, id);
  const gltf = await load(game, item.id);
  const model = gltf.scene.clone(true);
  const pivot = new THREE.Group();
  const root = new THREE.Group();
  const fit = FIT[item.id];
  if (game === 'blade') {
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const hand = box.min.y + size.y * 0.1;
    model.position.sub(new THREE.Vector3(mid.x, hand, mid.z));
    pivot.scale.setScalar(BLADE / (box.max.y - hand));
    pivot.rotation.y = Math.PI / 2; // flat of the blade matches the phone's screen
  } else {
    model.position.sub(new THREE.Vector3(...fit.hand));
    pivot.scale.setScalar(fit.scale);
    pivot.rotation.y = fit.turn;
  }
  pivot.add(model);
  root.add(pivot);

  let mixer = null, action = null;
  if (gltf.animations.length) {
    const clip = gltf.animations[0].clone();
    const still = fit.still ?? [];
    for (const name of still) model.getObjectByName(name)?.quaternion.identity();
    clip.tracks = clip.tracks.filter((t) => !still.includes(t.name.split('.')[0]));
    mixer = new THREE.AnimationMixer(model);
    action = mixer.clipAction(clip);
    if (fit.shot) {
      action.setLoop(THREE.LoopOnce);
      action.timeScale = clip.duration / fit.shot;
    } else {
      action.play();
    }
  }
  return {
    ...item,
    root,
    muzzle: new THREE.Vector3(...(fit?.muzzle ?? [0, 0, 0])),
    update: (dt) => mixer?.update(dt),
    fire: () => action?.reset().play(),
  };
}
