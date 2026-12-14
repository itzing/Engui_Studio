import { rows } from './db';
import { canonicalTag, parseTagFilter } from './filter';
import { searchSpec } from './search';

export type TagSuggestion = { name: string; category: string };

/** Indexed semi-join: a label must occur on at least one currently matching asset. */
export async function suggestTags(params: URLSearchParams): Promise<TagSuggestion[]> {
  const prefix = canonicalTag(params.get('suggest') || '').slice(0, 100);
  if (!prefix) return [];
  const spec = await searchSpec(params);
  if (!spec.generationId) return [];
  const filter = parseTagFilter(spec.query);
  const used = [...new Set([...filter.all, ...filter.any, ...filter.none])];
  // SQLite CROSS JOIN keeps the indexed tag lookup first; otherwise a sparse
  // prefix can trigger a full workspace asset scan for every dictionary term.
  return rows<TagSuggestion>(`
    SELECT v.name,v.category FROM visual_tag_terms v
    WHERE v.normalized>=? AND v.normalized<?
      ${used.length ? 'AND v.normalized NOT IN (' + used.map(() => '?').join(',') + ')' : ''}
      AND EXISTS (
        SELECT 1 FROM visual_asset_tags t
        CROSS JOIN gallery_assets a ON a.id=t.assetId AND a.workspaceId=t.workspaceId
        CROSS JOIN visual_tag_items i ON i.assetId=t.assetId AND i.generationId=t.generationId
          AND i.workspaceId=t.workspaceId AND i.status='completed'
        WHERE t.workspaceId=? AND t.generationId=? AND t.tagId=v.id AND ${spec.where}
      )
    ORDER BY v.normalized LIMIT 20
  `, prefix, prefix + '\uffff', ...used, spec.workspaceId, spec.generationId, ...spec.args);
}
