import * as THREE from 'three';
import { InteractHighlight, type Highlightable, tagInteractable, tagWhilePrompted } from './interact-highlight';

describe('InteractHighlight (spec 0034 §3)', () => {
  const setup = (id: string) => {
    const scene = new THREE.Scene();
    const shared = new THREE.MeshStandardMaterial({ color: 0x3a3632 });
    const prop = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), shared);
    prop.position.set(0, 0.8, 0);
    const other = new THREE.Mesh(prop.geometry, shared);
    scene.add(prop, other);
    tagInteractable(id, prop);
    let prompt: string | null = 'THE BINOCULARS';
    const item: Highlightable = { id, x: 0, z: 0, radius: 1, prompt: () => prompt };
    const hl = new InteractHighlight(scene);
    return { scene, shared, prop, other, item, hl, setPrompt: (p: string | null) => (prompt = p) };
  };

  it('pulses within 4 m, holds inside the radius, and is off far away or once used', () => {
    const { item, hl, setPrompt } = setup('hlTest1');
    hl.update(0.3, [item], { x: 2.5, z: 0 });
    const pulse = hl.rimOf(item);
    expect(pulse, 'pulsing between 0.08 and 0.22').toBeGreaterThanOrEqual(0.08);
    expect(pulse).toBeLessThanOrEqual(0.22);
    expect(hl.focused).toBe(true);
    hl.update(0.1, [item], { x: 0.5, z: 0 });
    expect(hl.rimOf(item), 'held inside the radius').toBeCloseTo(0.35);
    hl.update(0.1, [item], { x: 6, z: 0 });
    expect(hl.rimOf(item), 'off outside 4 m').toBe(0);
    expect(hl.focused).toBe(false);
    setPrompt(null);
    hl.update(0.1, [item], { x: 0.5, z: 0 });
    expect(hl.rimOf(item), 'off once used').toBe(0);
    hl.dispose();
  });

  it("rims a clone of the prop's material, not the shared one", () => {
    const { prop, other, shared, item, hl } = setup('hlTest2');
    hl.update(0.1, [item], { x: 1.5, z: 0 });
    expect(prop.material).not.toBe(shared);
    expect(other.material, 'an untagged mesh on the same material is left alone').toBe(shared);
    expect((prop.material as THREE.Material).customProgramCacheKey()).toBe('interact-rim');
    hl.dispose();
  });

  it('shows a prop tagged while-prompted only while there is a prompt', () => {
    const scene = new THREE.Scene();
    const slip = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshStandardMaterial());
    scene.add(slip);
    tagWhilePrompted('hlTest3', slip);
    expect(slip.visible).toBe(false);
    let dropped = false;
    const item: Highlightable = { id: 'hlTest3', x: 50, z: 0, radius: 1.4, prompt: () => (dropped ? 'A SLIP OF PAPER' : null) };
    const hl = new InteractHighlight(scene);
    hl.update(0.1, [item], { x: 0, z: 0 });
    expect(slip.visible).toBe(false);
    dropped = true;
    hl.update(0.1, [item], { x: 0, z: 0 });
    expect(slip.visible, 'shown from afar once dropped').toBe(true);
    hl.dispose();
  });
});
