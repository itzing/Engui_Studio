import { expect,it } from 'vitest';
import { comparisonRows } from '@/lib/taggers/compare';
import type { ModelRun } from '@/lib/taggers/types';
it('distinguishes no-vocabulary, low score, disagreement and missing results',()=>{
 const model=(modelKey:'swinv2'|'eva02',scores:{tag:string;score:number}[]):ModelRun=>({modelKey,status:'completed',result:{scores,device:'cuda',inferenceMs:1,modelRevision:'synthetic'},errorCode:null,durationMs:1});
 const rows=comparisonRows([model('swinv2',[{tag:'shared',score:0.9},{tag:'unique',score:0.8},{tag:'low',score:0}]),model('eva02',[{tag:'shared',score:0.5},{tag:'low',score:0}])],{swinv2:0.4,eva02:0.5296});
 expect(rows.find(r=>r.tag==='shared')?.disagreement).toBe(true);
 expect(rows.find(r=>r.tag==='unique')?.disagreement).toBe(false);
 expect(rows.find(r=>r.tag==='unique')?.values.eva02).toBeUndefined();
 expect(rows.find(r=>r.tag==='low')?.values.eva02?.score).toBe(0);
});
