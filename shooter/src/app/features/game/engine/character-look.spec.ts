import * as THREE from 'three';
import { dressCharacter, forgetWet, roofOver, setCharacterDetail, updateWetness, wetAt } from './character-look';

/** A skinned figure with a gun in his hand (a plain mesh on a bone). */
function figure(): { root: THREE.Group; body: THREE.MeshStandardMaterial; gun: THREE.MeshStandardMaterial } {
  const body = new THREE.MeshStandardMaterial();
  const gun = new THREE.MeshStandardMaterial();
  const geo = new THREE.BoxGeometry(0.5, 1.8, 0.3);
  const n = geo.getAttribute('position').count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  const mesh = new THREE.SkinnedMesh(geo, body);
  const hips = new THREE.Bone();
  mesh.add(hips);
  mesh.bind(new THREE.Skeleton([hips]));
  hips.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.3), gun));
  const root = new THREE.Group();
  root.add(mesh);
  return { root, body, gun };
}

/** What three would compile for a material: its chunks as onBeforeCompile leaves them. */
function compiled(m: THREE.Material): { fragmentShader: string; uniforms: Record<string, THREE.IUniform>; defines: Record<string, unknown> } {
  const shader = { fragmentShader: THREE.ShaderLib.physical.fragmentShader, vertexShader: THREE.ShaderLib.physical.vertexShader, uniforms: {}, defines: {} };
  m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

describe('the people\u2019s shading (spec 0056 C1\u2013C4)', () => {
  afterEach(() => setCharacterDetail(true));

  it('patches the body\u2019s shader only, not what he holds, and not his rig', () => {
    const { root, body, gun } = figure();
    const bones = (root.children[0] as THREE.SkinnedMesh).skeleton.bones.length;
    dressCharacter(root);
    const s = compiled(body);
    expect(s.fragmentShader).toContain('charSkinOf');
    expect(s.fragmentShader).toContain('charSheenG');
    expect(s.uniforms['charWet']).toBeDefined();
    expect(compiled(gun).fragmentShader).not.toContain('charSkinOf');
    expect((root.children[0] as THREE.SkinnedMesh).skeleton.bones.length).toBe(bones);
  });

  it('finds three\u2019s light loop to patch (a three upgrade that moves it would silently drop the skin and sheen)', () => {
    const { root, body } = figure();
    dressCharacter(root);
    const s = compiled(body);
    expect(s.fragmentShader).toContain('charIrr');
    expect(s.fragmentShader).not.toContain('#include <lights_physical_pars_fragment>');
  });

  it('shares one program across everyone, a second on Low (pores and glints off)', () => {
    const a = figure();
    const b = figure();
    dressCharacter(a.root);
    dressCharacter(b.root);
    expect(a.body.customProgramCacheKey()).toBe(b.body.customProgramCacheKey());
    expect(Object.keys(compiled(a.body).defines)).toContain('CHAR_DETAIL');
    setCharacterDetail(false);
    expect(Object.keys(compiled(a.body).defines)).not.toContain('CHAR_DETAIL');
  });

  it('soaks a man out in the rain, slowly, and dries him slowly under a roof', () => {
    const man = new THREE.Object3D();
    const wet = wetAt(man);
    let roof = false;
    for (let i = 0; i < 60 * 10; i++) updateWetness(1 / 60, 1, false, () => roof);
    expect(wet.value).toBeGreaterThan(0.3);
    expect(wet.value).toBeLessThan(0.5);
    const soaked = wet.value;
    roof = true;
    for (let i = 0; i < 60 * 10; i++) updateWetness(1 / 60, 1, false, () => roof);
    expect(wet.value).toBeLessThan(soaked);
    expect(wet.value).toBeGreaterThan(soaked - 0.15);
    forgetWet(wet);
  });

  it('knows a roof over his head from the boxes', () => {
    const roof = { minX: 0, maxX: 10, minZ: 0, maxZ: 10, minY: 3, maxY: 3.3 };
    expect(roofOver([roof], 5, 0, 5)).toBe(true);
    expect(roofOver([roof], 5, 3.3, 5)).toBe(false); // on the roof
    expect(roofOver([roof], 12, 0, 5)).toBe(false);
    expect(roofOver([{ ...roof, unseen: true }], 5, 0, 5)).toBe(false);
  });
});
