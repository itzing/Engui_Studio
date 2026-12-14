import { expect,it } from 'vitest';
import { comparisonRows } from '@/lib/taggers/compare';
import type { ModelRun } from '@/lib/taggers/types';
it('preserves zero scores and uses an inclusive EVA02 cutoff',()=>{
 const model:ModelRun={modelKey:'eva02',status:'completed',result:{scores:[{tag:'low',score:0},{tag:'boundary',score:0.5296},{tag:'high',score:0.9}],device:'cuda',inferenceMs:1,modelRevision:'synthetic'},errorCode:null,durationMs:1};
 const rows=comparisonRows([model],{eva02:0.5296});
 expect(rows.map(r=>r.tag)).toEqual(['high','boundary','low']);expect(rows[1].matched).toBe(true);expect(rows[2].values.eva02?.score).toBe(0);expect(rows.every(r=>!r.disagreement)).toBe(true);
});
