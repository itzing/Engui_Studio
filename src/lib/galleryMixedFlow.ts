import type { GalleryFlowOrientation } from '@/lib/galleryVideoCarousel';

export type GalleryMixedFlowOptions = {
  orderMode: 'order' | 'random';
  portraitCycles: number;
  landscapeCycles: number;
};

export type GalleryMixedFlowSlot<T> = { entry: T; slotIndex: number; serial: number };
export type GalleryMixedFlowCell<T> = {
  orientation: GalleryFlowOrientation | null;
  activations: number;
  nextSlot: number;
  ticksUntilNext: number;
  slots: GalleryMixedFlowSlot<T>[];
};
export type GalleryMixedFlowState<T> = {
  cells: GalleryMixedFlowCell<T>[];
  pools: Record<GalleryFlowOrientation, T[]>;
  cursors: Record<GalleryFlowOrientation, number>;
  serial: number;
};

function shuffle<T>(items: T[], random: () => number) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function createGalleryMixedFlow<T extends { id: string }>(
  entries: T[],
  orientationOf: (entry: T) => GalleryFlowOrientation | null,
  options: GalleryMixedFlowOptions,
  random: () => number = Math.random,
): GalleryMixedFlowState<T> {
  const pools: Record<GalleryFlowOrientation, T[]> = { portrait: [], landscape: [] };
  const seen = new Set<string>();
  entries.forEach((entry) => {
    const orientation = orientationOf(entry);
    if (!orientation || seen.has(entry.id)) return;
    seen.add(entry.id);
    pools[orientation].push(entry);
  });
  if (options.orderMode === 'random') {
    pools.portrait = shuffle(pools.portrait, random);
    pools.landscape = shuffle(pools.landscape, random);
  }
  return advanceGalleryMixedFlow({
    cells: Array.from({ length: 4 }, () => ({ orientation: null, activations: 0, nextSlot: 0, ticksUntilNext: 0, slots: [] })),
    pools,
    cursors: { portrait: 0, landscape: 0 },
    serial: 0,
  }, options, random, 0);
}

/** Delay in base Next slot intervals until the next cell needs a change. */
export function getGalleryMixedFlowDelayTicks<T>(state: GalleryMixedFlowState<T>) {
  const delays = state.cells.filter((cell) => cell.orientation !== null).map((cell) => cell.ticksUntilNext);
  return delays.length ? Math.max(1, Math.min(...delays)) : 1;
}

/** Advance only due cells. A landscape/group hold is four base intervals. */
export function advanceGalleryMixedFlow<T extends { id: string }>(
  previous: GalleryMixedFlowState<T>,
  options: GalleryMixedFlowOptions,
  random: () => number = Math.random,
  elapsedTicks: number = getGalleryMixedFlowDelayTicks(previous),
): GalleryMixedFlowState<T> {
  const state: GalleryMixedFlowState<T> = {
    ...previous,
    cells: previous.cells.map((cell) => ({ ...cell, slots: [...cell.slots] })),
    pools: { ...previous.pools },
    cursors: { ...previous.cursors },
  };
  const available = (['portrait', 'landscape'] as const).filter((orientation) => state.pools[orientation].length > 0);
  if (!available.length) return state;

  state.cells.forEach((cell) => {
    if (cell.orientation) {
      cell.ticksUntilNext = Math.max(0, cell.ticksUntilNext - elapsedTicks);
      if (cell.ticksUntilNext > 0) return;
    }
    const count = cell.orientation === 'portrait' ? 3 : 1;
    const cycles = cell.orientation === 'portrait' ? options.portraitCycles : options.landscapeCycles;
    const startsBlock = !cell.orientation || cell.activations >= count * cycles;
    if (startsBlock) {
      cell.orientation = available.length === 1 ? available[0] : available[Math.floor(random() * available.length)];
      cell.slots = [];
      cell.nextSlot = 0;
      cell.activations = 0;
    }
    const orientation = cell.orientation!;
    const fillsPortraitGroup = startsBlock && orientation === 'portrait';
    const replacements = fillsPortraitGroup ? 3 : 1;
    for (let replacement = 0; replacement < replacements; replacement += 1) {
      const slotIndex = cell.nextSlot;
      // Release only the target slot before reserving an item across all four cells.
      const retained = cell.slots.filter((slot) => slot.slotIndex !== slotIndex);
      cell.slots = retained;
      const visibleIds = new Set(state.cells.flatMap((candidate) => candidate.slots.map((slot) => slot.entry.id)));
      let pool = state.pools[orientation];
      if (state.cursors[orientation] >= pool.length) {
        if (options.orderMode === 'random') {
          pool = shuffle(pool, random);
          state.pools[orientation] = pool;
        }
        state.cursors[orientation] = 0;
      }
      const start = state.cursors[orientation];
      let selected = start;
      for (let offset = 0; offset < pool.length; offset += 1) {
        const index = (start + offset) % pool.length;
        if (!visibleIds.has(pool[index].id)) {
          selected = index;
          break;
        }
      }
      // When fewer unique items exist than visible slots, reuse instead of leaving empty cells.
      state.cursors[orientation] = selected + 1;
      cell.slots.push({ entry: pool[selected], slotIndex, serial: ++state.serial });
      cell.slots.sort((a, b) => a.slotIndex - b.slotIndex);
      cell.nextSlot = (slotIndex + 1) % (orientation === 'portrait' ? 3 : 1);
    }
    // The initial trio is a preview, not the configured left-to-right rotation cycle.
    if (!fillsPortraitGroup) cell.activations += 1;
    cell.ticksUntilNext = orientation === 'landscape' || fillsPortraitGroup ? 4 : 1;
  });
  return state;
}

export function getGalleryMixedFlowSlotLayout(
  stage: { width: number; height: number },
  cellIndex: number,
  orientation: GalleryFlowOrientation,
  slotIndex: number,
) {
  const cellWidth = stage.width / 2;
  const cellHeight = stage.height / 2;
  // Match Classic landscape cell order: top-left, bottom-right, top-right, bottom-left.
  const positions = [[0, 0], [1, 1], [1, 0], [0, 1]];
  const [column, row] = positions[cellIndex];
  const width = orientation === 'portrait' ? cellWidth / 3 : cellWidth;
  return {
    x: column * cellWidth + slotIndex * width,
    y: row * cellHeight,
    width,
    height: cellHeight,
    zIndex: 1,
  };
}
