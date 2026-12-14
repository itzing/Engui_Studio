import type { ModelRun, TaggerKey, TaggerScore } from './types';
export type ComparisonRow = { tag: string; matched: boolean; disagreement: boolean; values: Partial<Record<TaggerKey, TaggerScore & { matched: boolean }>> };
export function comparisonRows(models: ModelRun[], thresholds: Record<TaggerKey, number>): ComparisonRow[] {
  const rows = new Map<string, ComparisonRow>();
  for (const model of models) for (const item of model.result?.scores || []) {
    const row = rows.get(item.tag) || { tag: item.tag, matched: false, disagreement: false, values: {} };
    row.values[model.modelKey] = { ...item, matched: item.score >= thresholds[model.modelKey] };
    rows.set(item.tag, row);
  }
  for (const row of rows.values()) {
    const values = Object.values(row.values);
    row.matched = values.some(item => item.matched);
    row.disagreement = values.length > 1 && row.matched && values.some(item => !item.matched);
  }
  return [...rows.values()].sort((a,b) => Number(b.matched) - Number(a.matched)
    || Math.max(...Object.values(b.values).map(value => value.score)) - Math.max(...Object.values(a.values).map(value => value.score))
    || a.tag.localeCompare(b.tag));
}
