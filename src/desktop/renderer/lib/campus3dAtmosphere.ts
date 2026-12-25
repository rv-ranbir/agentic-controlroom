import * as THREE from "three";

/** Shared clock for materials that move on their own. */
export interface Pulse { time: { value: number }; busy: { value: number } }

/** Machine lights flicker while somebody is working and stay steady otherwise. */
export function blinking(material: THREE.MeshStandardMaterial, pulse: Pulse): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = pulse.time; shader.uniforms.uBusy = pulse.busy;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;\nuniform float uTime;\nuniform float uBusy;").replace("#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      vec2 cell = floor(vec2(vAt.x * 1.05, vAt.y * 4.1));
      float beat = fract(sin(dot(cell + floor(uTime * 5.0), vec2(12.9898, 78.233))) * 43758.5453);
      totalEmissiveRadiance *= mix(1.0, 0.25 + 1.5 * step(0.45, beat), uBusy);`);
  };
}

function softDot(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Small moving things: coffee steam, and confetti when an agent really finishes. */
export function createAtmosphere(scene: THREE.Scene) {
  const root = new THREE.Group(); scene.add(root);
  const dot = softDot();

  const at = new THREE.Matrix4();
  const steam = Array.from({ length: 5 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, depthWrite: false, color: "#ffffff" })); root.add(s); return s; });

  const PIECES = 70, confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.055), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), PIECES * 3);
  confetti.frustumCulled = false; confetti.count = 0; root.add(confetti);
  const party = ["#ff8f5a", "#58c4b4", "#f0bd4e", "#7a6bb0", "#e06a8a", "#78c98d"].map((c) => new THREE.Color(c));
  let bursts: { x: number; z: number; t: number }[] = [];
  const euler = new THREE.Euler(), turn = new THREE.Quaternion(), where = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  return {
    root,
    celebrate(x: number, z: number): void { bursts = [...bursts.slice(-2), { x, z, t: 0 }]; },
    get celebrating() { return bursts.length > 0; },
    setDetail(full: boolean): void { for (const o of steam) o.layers.set(full ? 0 : 31); },
    step(t: number, dt: number): void {
      steam.forEach((s, i) => { const k = (t * 0.28 + i / steam.length) % 1; s.position.set(3.8 + Math.sin(k * 5 + i) * 0.09, 1.7 + k * 0.95, 7.3); s.scale.setScalar(0.16 + k * 0.4); s.material.opacity = Math.sin(k * Math.PI) * 0.3; });
      bursts = bursts.filter((b) => (b.t += dt) < 2.6);
      confetti.count = bursts.length * PIECES;
      bursts.forEach((b, n) => {
        for (let i = 0; i < PIECES; i++) {
          const a = i * 2.4, out = 0.5 + ((i * 37) % 50) / 40, up = 3.1 + ((i * 53) % 40) / 26;
          where.set(b.x + Math.cos(a) * out * Math.min(b.t, 1.4), Math.max(0.05, 1.9 + up * b.t - 2.6 * b.t * b.t), b.z + Math.sin(a) * out * Math.min(b.t, 1.4));
          turn.setFromEuler(euler.set(b.t * 6 + i, b.t * 4 + i * 2, i));
          confetti.setMatrixAt(n * PIECES + i, at.compose(where, turn, one.setScalar(b.t > 2.1 ? Math.max(0.01, (2.6 - b.t) * 2) : 1)));
          confetti.setColorAt(n * PIECES + i, party[i % party.length]);
        }
      });
      if (bursts.length) { confetti.instanceMatrix.needsUpdate = true; confetti.instanceColor!.needsUpdate = true; }
    },
  };
}
