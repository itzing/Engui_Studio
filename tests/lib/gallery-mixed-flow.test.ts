import { describe, expect, it, vi } from 'vitest';
import { advanceGalleryMixedFlow, createGalleryMixedFlow, getGalleryMixedFlowSlotLayout } from '@/lib/galleryMixedFlow';
import type { GalleryFlowOrientation } from '@/lib/galleryVideoCarousel';

const options = { orderMode: 'order' as const, portraitCycles: 1, landscapeCycles: 1 };
const items = (portrait: number, landscape: number) => [
  ...Array.from({ length: portrait }, (_, i) => ({ id: `p${i}`, orientation: 'portrait' as const })),
  ...Array.from({ length: landscape }, (_, i) => ({ id: `l${i}`, orientation: 'landscape' as const })),
];
const orientationOf = (item: { orientation: GalleryFlowOrientation }) => item.orientation;

describe('mixed gallery Flow', () => {
  it('randomizes formats independently of asset ordering and retains other cells when one switches', () => {
    const random = vi.fn().mockReturnValue(0).mockReturnValueOnce(0).mockReturnValueOnce(0.9).mockReturnValueOnce(0).mockReturnValueOnce(0.9);
    const initial = createGalleryMixedFlow(items(20, 8), orientationOf, options, random);
    expect(initial.cells.map((cell) => cell.orientation)).toEqual(['portrait', 'landscape', 'portrait', 'landscape']);
    expect(initial.cells.map((cell) => cell.slots[0].entry.id)).toEqual(['p0', 'l0', 'p1', 'l1']);
    const next = advanceGalleryMixedFlow(initial, options, random);
    expect(next.cells.map((cell) => cell.orientation)).toEqual(['portrait', 'portrait', 'portrait', 'portrait']);
    expect(next.cells[0].slots[0]).toBe(initial.cells[0].slots[0]);
    expect(next.cells[2].slots[0]).toBe(initial.cells[2].slots[0]);
    expect(next.cells[0].slots).toHaveLength(2);
    expect(next.cells[1].slots).toHaveLength(1);
    expect(initial.cells[0].slots).toHaveLength(1); // History remains immutable.
  });

  it('uses three portrait activations per cycle, but only one landscape activation', () => {
    const random = vi.fn(() => 0);
    let state = createGalleryMixedFlow(items(24, 8), orientationOf, { ...options, portraitCycles: 2 }, random);
    expect(random).toHaveBeenCalledTimes(4);
    for (let i = 1; i < 6; i += 1) state = advanceGalleryMixedFlow(state, { ...options, portraitCycles: 2 }, random);
    expect(random).toHaveBeenCalledTimes(4);
    expect(state.cells.every((cell) => cell.activations === 6 && cell.slots.length === 3)).toBe(true);
    random.mockReturnValue(0.9);
    state = advanceGalleryMixedFlow(state, { ...options, portraitCycles: 2 }, random);
    expect(random).toHaveBeenCalledTimes(8);
    expect(state.cells.every((cell) => cell.orientation === 'landscape' && cell.slots.length === 1)).toBe(true);
    advanceGalleryMixedFlow(state, options, random);
    expect(random).toHaveBeenCalledTimes(12);
  });

  it('keeps full portrait cells and rotates one slot when the same format is chosen again', () => {
    let state = createGalleryMixedFlow(items(30, 0), orientationOf, options);
    state = advanceGalleryMixedFlow(advanceGalleryMixedFlow(state, options), options);
    const next = advanceGalleryMixedFlow(state, options);
    expect(next.cells[0].slots[0].entry).not.toEqual(state.cells[0].slots[0].entry);
    expect(next.cells[0].slots[1]).toBe(state.cells[0].slots[1]);
    expect(next.cells[0].slots[2]).toBe(state.cells[0].slots[2]);
  });

  it.each(['order', 'random'] as const)('avoids visible duplicates across repeated %s wraps when enough items exist', (orderMode) => {
    const settings = { ...options, orderMode };
    let state = createGalleryMixedFlow(items(15, 0), orientationOf, settings, () => 0.37);
    for (let i = 0; i < 40; i += 1) {
      state = advanceGalleryMixedFlow(state, settings, () => 0.37);
      const ids = state.cells.flatMap((cell) => cell.slots.map((slot) => slot.entry.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('handles empty feeds, excluded orientations, duplicates in source and short pools', () => {
    expect(createGalleryMixedFlow([], () => null, options).cells.every((cell) => cell.slots.length === 0)).toBe(true);
    let state = createGalleryMixedFlow([...items(1, 0), ...items(1, 0)], orientationOf, options);
    state = advanceGalleryMixedFlow(advanceGalleryMixedFlow(state, options), options);
    expect(state.pools.portrait).toHaveLength(1);
    expect(state.cells.every((cell) => cell.orientation === 'portrait' && cell.slots.length === 3)).toBe(true);
  });

  it('tiles landscape cells and portrait subslots inside their cell at any stage size', () => {
    for (const stage of [{ width: 1280, height: 720 }, { width: 1919, height: 1079 }]) {
      for (let cell = 0; cell < 4; cell += 1) {
        const outer = getGalleryMixedFlowSlotLayout(stage, cell, 'landscape', 0);
        expect(outer.width).toBe(stage.width / 2);
        expect(outer.height).toBe(stage.height / 2);
        for (let slot = 0; slot < 3; slot += 1) {
          const inner = getGalleryMixedFlowSlotLayout(stage, cell, 'portrait', slot);
          expect(inner.x).toBeCloseTo(outer.x + outer.width / 3 * slot);
          expect(inner.y).toBe(outer.y);
          expect(inner.width).toBe(outer.width / 3);
          expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 0.001);
        }
      }
    }
  });
});
