import { prisma } from '@/lib/prisma';
export const rows = <T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]> => prisma.$queryRawUnsafe(sql, ...args) as Promise<T[]>;
export const exec = (sql: string, ...args: unknown[]) => prisma.$executeRawUnsafe(sql, ...args);
export const REVISION = 'b25b82a03f7282e41aa2f257a52c7583b710bd1c';
export const DEFAULT_THRESHOLD = 0.5296;
export type Settings = { workspaceId: string; activeId: string | null; buildingId: string | null; previousId: string | null; enabled: boolean | number; revision: number };
export async function settings(workspaceId: string) { return (await rows<Settings>('SELECT * FROM visual_tag_settings WHERE workspaceId=?', workspaceId))[0] || null; }
