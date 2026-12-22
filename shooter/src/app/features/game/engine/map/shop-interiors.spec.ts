import * as THREE from 'three';
import { ResourceBag } from './kit';
import { BUILDINGS } from './layout';
import { OFFICE_ORIGIN } from './office';
import { ROOM_DOORS } from './rooms';
import { BAR_ORIGIN } from './rooms/bar';
import { GUNSMITH_ORIGIN } from './rooms/gunsmith';
import { HOTEL_ORIGIN } from './rooms/hotel';
import { applyShopInteriors, FACE_FRAMES, paneAt, RELIEF, SHOP_ATLAS_H, SHOP_ATLAS_W, SHOP_FACES, SHOP_GUTTER, SHOP_PANES, SHOP_ROOMS, SHOP_VIEWS, ShopFace, shopTiles, shopUniforms } from './shop-interiors';

const ORIGINS = { gunsmith: GUNSMITH_ORIGIN, office: OFFICE_ORIGIN, bar: BAR_ORIGIN, hotel: HOTEL_ORIGIN };

const roomOf = (id: string) => SHOP_ROOMS.find((r) => r.id === id)!;

/** The ground-floor window quads of the storefront models (public/models/*.glb), model x and y: x0, x1, y0, y1. */
const QUADS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  gunsmith: [[-0.48, 0.48, 1.22, 2.3], [-5.18, -1.2, 0.86, 2.56], [1.2, 5.18, 0.86, 2.56]],
  pierce_hart: [[-6.1, -2, 0.9, 3.4], [2, 6.1, 0.9, 3.4], [-0.91, -0.19, 1.05, 2.45], [0.19, 0.91, 1.05, 2.45]],
  lastcall: [[-8.7, -4.3, 0.85, 2.75], [4.3, 8.7, 0.85, 2.75], [-0.2, 0.2, 1.5, 1.9]],
  hotel: [[-10.1, -6.4, 0.7, 3.9], [-5.6, -2.7, 0.7, 3.9], [2.7, 5.6, 0.7, 3.9], [6.4, 10.1, 0.7, 3.9], [-1.81, -1.09, 0.65, 2.6], [1.09, 1.81, 0.65, 2.6], [-0.9, 0.9, 0.12, 2.5]],
};

describe('the shops seen through their windows', () => {
  it('has a view for every shop he can walk into off the street', () => {
    expect(new Set(SHOP_VIEWS.map((v) => v.room))).toEqual(new Set(['gunsmith', 'office', 'bar', 'hotel']));
    for (const eye of SHOP_VIEWS) {
      const v = { ...roomOf(eye.room), room: eye.room, eye: eye.eye };
      // The street wall is where he comes in: just inside it, looking in.
      const door = ROOM_DOORS[v.room].arrive;
      const o = ORIGINS[v.room];
      expect(door.z - (o.z - v.d / 2)).toBeGreaterThan(0);
      expect(door.z - (o.z - v.d / 2)).toBeLessThan(1.5);
      expect(Math.abs(v.eye[0])).toBeLessThan(v.w / 2 + 2); // about as far along as its front goes
      expect(v.eye[2]).toBeLessThan(-RELIEF.near); // on the pavement, and nothing nearer than the relief can say
    }
  });

  it('finds every pane it names in the model, once, and looks only inside the room', () => {
    for (const [model, panes] of Object.entries(SHOP_PANES)) {
      expect(BUILDINGS.some((b) => b.model === model)).toBe(true);
      expect(QUADS[model].length, model).toBe(panes.length);
      for (const [x0, x1, y0, y1] of QUADS[model]) {
        const p = paneAt(model, (x0 + x1) / 2, (y0 + y1) / 2);
        expect(p, `${model} ${x0}`).not.toBeNull();
        const v = roomOf(p!.room);
        expect(p!.shift - x1, `${model} ${p!.at}`).toBeGreaterThanOrEqual(-v.w / 2);
        expect(p!.shift - x0, `${model} ${p!.at}`).toBeLessThanOrEqual(v.w / 2);
        expect(y1).toBeLessThan(v.h);
      }
    }
    expect(paneAt('gunsmith', -3.19, 6)).toBeNull(); // the flats upstairs keep their curtains
    expect(paneAt('tailor', 0, 1.5)).toBeNull();
  });

  it('puts the room behind a door where its own door is', () => {
    for (const [model, panes] of Object.entries(SHOP_PANES)) {
      const door = panes.find((p) => p.at === 0) ?? panes.find((p) => Math.abs(p.at) < 1)!;
      expect(Math.abs(ROOM_DOORS[door.room].arrive.x - ORIGINS[door.room].x - door.shift), model).toBeLessThan(0.1);
    }
  });

  it('lays every picture in the atlas apart from the others', () => {
    const { tiles, height } = shopTiles();
    expect(height).toBeLessThanOrEqual(SHOP_ATLAS_H);
    const g = SHOP_GUTTER;
    for (const [i, a] of tiles.entries()) {
      expect(a.x - g).toBeGreaterThanOrEqual(0);
      expect(a.x + a.w + g).toBeLessThanOrEqual(SHOP_ATLAS_W);
      for (const b of tiles.slice(i + 1)) {
        const apart = a.x + a.w + g <= b.x - g || b.x + b.w + g <= a.x - g || a.y + a.h + g <= b.y - g || b.y + b.h + g <= a.y - g;
        expect(apart, `${a.of} ${a.face} / ${b.of} ${b.face}`).toBe(true);
      }
    }
  });

  it('reads each picture the way its camera drew it (nothing mirrored)', () => {
    const u = shopUniforms();
    for (const [i] of SHOP_ROOMS.entries())
      for (const [face, f] of Object.entries(FACE_FRAMES)) {
        // The camera's right; the shader runs u with the room's own axis (z on the side walls, x elsewhere).
        const right = new THREE.Vector3(...f.look).cross(new THREE.Vector3(...f.up));
        const along = face === 'west' || face === 'east' ? right.z : right.x;
        const r = u.rects[i * SHOP_FACES.length + SHOP_FACES.indexOf(face as ShopFace)];
        expect(Math.sign(r.z - r.x), face).toBe(Math.sign(along));
        expect(r.w).toBeGreaterThan(r.y);
      }
  });

  it('keeps the eyes of a room together, for the shader to pick the nearest', () => {
    const { views } = shopUniforms();
    SHOP_ROOMS.forEach((room, i) => {
      const own = SHOP_VIEWS.slice(views[i].x, views[i].y);
      expect(own.length).toBeGreaterThan(1);
      expect(own.every((v) => v.room === room.id)).toBe(true);
      expect(own.length).toBe(SHOP_VIEWS.filter((v) => v.room === room.id).length);
    });
  });

  it('leaves the photos in place without the atlas', () => {
    const root = new THREE.Group();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.7), new THREE.MeshBasicMaterial());
    m.position.set(-3.19, 1.7, 0);
    m.userData['interior'] = 1;
    root.add(m);
    expect(applyShopInteriors('gunsmith', root, new ResourceBag())).toBe(0);
    expect(m.parent).toBe(root);
  });
});
