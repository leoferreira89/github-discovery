import * as THREE from 'three';
import { BEAM_GLSL, BEAM_UNIFORMS } from '../map/beam-mist';
import { softLayer } from '../soft-layer';

/**
 * The guards' flashlights (2026-12-18). A man standing in the dark has his on: held in the left hand, which on a Tommy
 * gun is the hand on the barrel's grip, so the light rides under the barrel. What he sees by it is in perception.ts
 * (`torchReach`); this is only the look: a soft beam, a lit lens, and two real spot lights shared out to the torches
 * nearest the camera (more would cost every lit material in the scene).
 */
export const TORCH = {
  /** Length of the drawn beam (m); a little past what he sees by it. */
  beam: 7,
  /** The beam's radius at its far end (m). */
  spread: 1.5,
  /** How far it points down (radians). */
  tilt: 0.12,
  /** Real lights shared out to the nearest torches. */
  lights: 2,
} as const;

interface Holder {
  readonly position: THREE.Vector3;
  readonly facing: number;
  readonly model: { readonly root: THREE.Object3D };
}

interface Lamp {
  readonly beam: THREE.Mesh;
  readonly lens: THREE.Mesh;
  hand: THREE.Object3D | null | undefined;
}

// Mist through it and a soft landing on the ground under him (spec 0056 A2): his lens (in his hand) is about 1.05 m over his feet.
const BeamShader = {
  uniforms: { reach: { value: TORCH.beam as number }, opacity: { value: 0.08 } },
  vertexShader: /* glsl */ `
    varying vec3 vPos;
    varying vec3 vNormalView;
    varying vec3 vViewPos;
    varying vec3 vBeamWorld;
    varying float vFloor;
    void main() {
      vPos = position;
      vBeamWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vFloor = modelMatrix[3].y - 1.05;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vViewPos = mv.xyz;
      vNormalView = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float reach;
    uniform float opacity;
    varying vec3 vPos;
    varying vec3 vNormalView;
    varying vec3 vViewPos;
    varying vec3 vBeamWorld;
    varying float vFloor;
    ${BEAM_GLSL}
    void main() {
      float t = clamp(-vPos.z / reach, 0.0, 1.0);
      // Brightest near the lens, gone at the far end; soft at its silhouette.
      float along = pow(1.0 - t, 1.6) * smoothstep(0.0, 0.06, t);
      float face = pow(abs(dot(normalize(vNormalView), normalize(-vViewPos))), 1.4);
      // Gone as the camera comes into it (a wall of glare otherwise).
      float near = smoothstep(0.6, 3.0, length(vViewPos));
      float mist = beamMistAt(vBeamWorld * 1.6) * beamLand(vBeamWorld.y, vFloor, 0.7) * softFade(-vViewPos.z, 0.5);
      gl_FragColor = vec4(vec3(1.0, 0.88, 0.66) * opacity * along * face * near * mist, 1.0);
    }
  `,
};

export class GuardTorches {
  private readonly beamGeo: THREE.ConeGeometry;
  private readonly lensGeo: THREE.SphereGeometry;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly lensMat: THREE.MeshBasicMaterial;
  private readonly lamps = new Map<Holder, Lamp>();
  private readonly spots: THREE.SpotLight[] = [];
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {
    // Apex at the lens, opening down -Z (a guard's forward once turned to his facing).
    this.beamGeo = new THREE.ConeGeometry(TORCH.spread, TORCH.beam, 18, 1, true);
    this.beamGeo.translate(0, -TORCH.beam / 2, 0);
    this.beamGeo.rotateX(Math.PI / 2);
    this.lensGeo = new THREE.SphereGeometry(0.035, 8, 6);
    this.beamMat = new THREE.ShaderMaterial({
      ...BeamShader,
      uniforms: { ...THREE.UniformsUtils.clone(BeamShader.uniforms), ...BEAM_UNIFORMS },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.lensMat = new THREE.MeshBasicMaterial({ color: 0xfff0d0 });
    // Made once and never hidden (a change in the scene's light count would recompile every lit material): idle at 0.
    for (let i = 0; i < TORCH.lights; i++) {
      const s = new THREE.SpotLight(0xffdcae, 0, 9, 0.42, 0.65, 1.4);
      s.castShadow = false;
      scene.add(s, s.target);
      this.spots.push(s);
    }
  }

  /** Each frame: `lit` are the men with their torch on. */
  update(lit: readonly Holder[], camera: THREE.Vector3): void {
    for (const [h, lamp] of this.lamps) {
      if (lit.includes(h)) continue;
      lamp.beam.visible = false;
      lamp.lens.visible = false;
    }
    for (const h of lit) {
      const lamp = this.lampFor(h);
      lamp.beam.visible = true;
      lamp.lens.visible = true;
      if (lamp.hand === undefined) lamp.hand = findHand(h.model.root);
      const p = this.tmp;
      if (lamp.hand) lamp.hand.getWorldPosition(p);
      else p.set(h.position.x, h.position.y + 1.25, h.position.z);
      // A hand's swing would throw the beam about: it points where he faces, from just in front of the hand.
      const fx = -Math.sin(h.facing);
      const fz = -Math.cos(h.facing);
      p.x += fx * 0.12;
      p.z += fz * 0.12;
      lamp.lens.position.copy(p);
      lamp.beam.position.copy(p);
      lamp.beam.rotation.set(-TORCH.tilt, h.facing, 0, 'YXZ');
    }
    // The real lights go to the torches nearest the camera.
    const near = [...lit].sort((a, b) => a.position.distanceToSquared(camera) - b.position.distanceToSquared(camera));
    this.spots.forEach((s, i) => {
      const h = near[i];
      if (!h) {
        s.intensity = 0;
        return;
      }
      const lens = this.lamps.get(h)!.lens.position;
      s.position.copy(lens);
      const down = Math.sin(TORCH.tilt);
      s.target.position.set(lens.x - Math.sin(h.facing) * 4, lens.y - down * 4, lens.z - Math.cos(h.facing) * 4);
      s.target.updateMatrixWorld();
      s.intensity = 5;
    });
  }

  /** A man gone (removed from the street): his torch goes too. */
  forget(h: Holder): void {
    const lamp = this.lamps.get(h);
    if (!lamp) return;
    softLayer.remove(lamp.beam);
    this.scene.remove(lamp.lens);
    this.lamps.delete(h);
  }

  dispose(): void {
    for (const h of [...this.lamps.keys()]) this.forget(h);
    for (const s of this.spots) this.scene.remove(s, s.target);
    this.beamGeo.dispose();
    this.lensGeo.dispose();
    this.beamMat.dispose();
    this.lensMat.dispose();
  }

  private lampFor(h: Holder): Lamp {
    let lamp = this.lamps.get(h);
    if (!lamp) {
      const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
      beam.renderOrder = 2;
      const lens = new THREE.Mesh(this.lensGeo, this.lensMat);
      softLayer.add(beam); // drawn after the scene: it fades into the wall it meets
      this.scene.add(lens);
      lamp = { beam, lens, hand: undefined };
      this.lamps.set(h, lamp);
    }
    return lamp;
  }
}

/** The left hand's bone (Mixamo: mixamorigLeftHand once the loader has cleaned the name), or null on a hand-made rig. */
function findHand(root: THREE.Object3D): THREE.Object3D | null {
  let hand: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!hand && o instanceof THREE.Bone && /lefthand$/i.test(o.name)) hand = o;
  });
  return hand;
}
