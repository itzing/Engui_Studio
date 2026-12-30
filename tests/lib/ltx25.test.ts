import { it, expect } from 'vitest';
import { ltx25GenerationSettings } from '@/lib/models/ltx25Loras';
import { ltx25ValidationError } from '@/lib/models/ltx25';
import { getModelsByType, getModelById } from '@/lib/models/modelConfig';
it('registers independent optional-image model with valid defaults', () => {
 const m=getModelById('ltx25')!;
 expect(getModelsByType('video')).toContain(m);expect(getModelById('ltx2')).toBeTruthy();
 expect(m.optionalInputs).toContain('image');
 const s=ltx25GenerationSettings(Object.fromEntries(m.parameters.map(p=>[p.name,p.default])));
 expect(ltx25ValidationError('A cube moves',s)).toBeNull();
 expect(ltx25ValidationError('A cube moves',{...s,length:128})).toBeTruthy();
 expect(ltx25ValidationError('',s)).toBeTruthy();
});
