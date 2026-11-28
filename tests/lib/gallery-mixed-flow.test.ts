import { describe, expect, it, vi } from 'vitest';
import { advanceGalleryMixedFlow, createGalleryMixedFlow, getGalleryMixedFlowDelayTicks, getGalleryMixedFlowSlotLayout } from '@/lib/galleryMixedFlow';
import type { GalleryFlowOrientation } from '@/lib/galleryVideoCarousel';

const options = { orderMode: 'order' as const, portraitCycles: 1, landscapeCycles: 1 };
const items = (portrait: number, landscape: number) => [
  ...Array.from({ length: portrait }, (_, i) => ({ id: `p${i}`, orientation: 'portrait' as const })),
  ...Array.from({ length: landscape }, (_, i) => ({ id: `l${i}`, orientation: 'landscape' as const })),
];
const orientationOf = (item: { orientation: GalleryFlowOrientation }) => item.orientation;

describe('mixed gallery Flow', () => {
  it('fills whole portrait groups immediately and switches only due cells independently', () => {
    const random = vi.fn().mockReturnValue(0).mockReturnValueOnce(0).mockReturnValueOnce(0.9).mockReturnValueOnce(0).mockReturnValueOnce(0.9);
    const initial = createGalleryMixedFlow(items(30, 8), orientationOf, options, random);
    expect(initial.cells.map((cell) => cell.orientation)).toEqual(['portrait', 'landscape', 'portrait', 'landscape']);
    expect(initial.cells.map((cell) => cell.slots.length)).toEqual([3, 1, 3, 1]);
    expect(initial.cells[0].slots.map((slot) => slot.entry.id)).toEqual(['p0', 'p1', 'p2']);
    expect(getGalleryMixedFlowDelayTicks(initial)).toBe(4);
    const waiting = advanceGalleryMixedFlow(initial, options, random, 3);
    expect(waiting.serial).toBe(initial.serial);
    expect(getGalleryMixedFlowDelayTicks(waiting)).toBe(1);
    const next = advanceGalleryMixedFlow(waiting, options, random);
    expect(next.cells.map((cell) => cell.orientation)).toEqual(['portrait', 'portrait', 'portrait', 'portrait']);
    expect(next.cells[0].slots[1]).toBe(initial.cells[0].slots[1]);
    expect(next.cells[0].slots[2]).toBe(initial.cells[0].slots[2]);
    expect(next.cells[0].slots[0]).not.toBe(initial.cells[0].slots[0]);
    expect(next.cells[1].slots).toHaveLength(3);
    expect(next.cells[1].ticksUntilNext).toBe(4);
    const later = advanceGalleryMixedFlow(next, options, random);
    expect(later.cells[1].slots).toEqual(next.cells[1].slots);
    expect(later.cells[1].ticksUntilNext).toBe(3);
    expect(initial.cells[0].activations).toBe(0); // History remains immutable.
  });

  it('does not consume the portrait rotation budget with the initial fill', () => {
    const random = vi.fn(() => 0);
    let state = createGalleryMixedFlow(items(30, 8), orientationOf, { ...options, portraitCycles: 2 }, random);
    expect(random).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 6; i += 1) state = advanceGalleryMixedFlow(state, { ...options, portraitCycles: 2 }, random);
    expect(random).toHaveBeenCalledTimes(4);
    expect(state.cells.every((cell) => cell.activations === 6 && cell.slots.length === 3)).toBe(true);
    random.mockReturnValue(0.9);
    state = advanceGalleryMixedFlow(state, { ...options, portraitCycles: 2 }, random);
    expect(random).toHaveBeenCalledTimes(8);
    expect(state.cells.every((cell) => cell.orientation === 'landscape' && cell.slots.length === 1)).toBe(true);
    expect(getGalleryMixedFlowDelayTicks(state)).toBe(4);
    advanceGalleryMixedFlow(state, options, random);
    expect(random).toHaveBeenCalledTimes(12);
  });

  it('holds every landscape item for four intervals throughout a multi-cycle block', () => {
    const settings = { ...options, landscapeCycles: 3 };
    const random = vi.fn(() => 0.9);
    let state = createGalleryMixedFlow(items(30, 12), orientationOf, settings, random);
    expect(state.cells[0].activations).toBe(1);
    for (let cycle = 2; cycle <= 3; cycle += 1) {
      const old = state;
      state = advanceGalleryMixedFlow(state, settings, random, 3);
      expect(state.serial).toBe(old.serial);
      state = advanceGalleryMixedFlow(state, settings, random, 1);
      expect(state.cells[0].activations).toBe(cycle);
      expect(getGalleryMixedFlowDelayTicks(state)).toBe(4);
    }
    expect(random).toHaveBeenCalledTimes(4);
    advanceGalleryMixedFlow(state, settings, random);
    expect(random).toHaveBeenCalledTimes(8);
  });

  it('rotates left-center-right after the initial hold and starts the next portrait block with a fresh trio', () => {
    let state = createGalleryMixedFlow(items(30, 0), orientationOf, options);
    for (let index = 0; index < 3; index += 1) {
      const previous = state;
      state = advanceGalleryMixedFlow(state, options);
      for (let slot = 0; slot < 3; slot += 1) {
        if (slot === index) expect(state.cells[0].slots[slot].serial).not.toBe(previous.cells[0].slots[slot].serial);
        else expect(state.cells[0].slots[slot]).toBe(previous.cells[0].slots[slot]);
      }
      expect(getGalleryMixedFlowDelayTicks(state)).toBe(1);
    }
    state = advanceGalleryMixedFlow(state, options);
    expect(state.cells[0].activations).toBe(0);
    expect(state.cells[0].nextSlot).toBe(0);
    expect(state.cells[0].slots).toHaveLength(3);
    expect(getGalleryMixedFlowDelayTicks(state)).toBe(4);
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
