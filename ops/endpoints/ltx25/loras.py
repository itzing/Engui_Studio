"""Allowlisted, request-scoped baked LTX adapters. No remote paths or downloads."""
import json
import math
from copy import copy
from pathlib import Path
from secure import require

CATALOG = {
    "dr34ml4y-lt3x-v3": "DR34ML4Y_LT3X_V3.safetensors",
    "synthp": "SynthP.native.safetensors",
}
ROOT = Path('/opt/models/ltx25-loras')


def selections_from(value):
    require(isinstance(value, list) and len(value) <= 2, 'At most two LTX LoRAs are supported')
    result = []
    seen = set()
    for item in value:
        require(isinstance(item, dict) and set(item) == {'id', 'weight'}, 'Invalid LTX LoRA selection')
        ident, weight = item['id'], item['weight']
        require(isinstance(ident, str) and ident in CATALOG and ident not in seen, 'Unknown or duplicate LTX LoRA')
        require(type(weight) in (float, int) and math.isfinite(weight) and -10 <= weight <= 10, 'LoRA weight must be a finite number from -10 to 10')
        seen.add(ident)
        result.append({'id': ident, 'weight': weight})
    return result


def verify_baked(root=ROOT):
    manifest = json.loads((root / 'manifest.json').read_text())
    require(set(manifest) == set(CATALOG), 'Invalid baked LoRA manifest')
    for ident, filename in CATALOG.items():
        record = manifest[ident]
        require(record['file'] == filename and (root / filename).stat().st_size == record['size'], 'Baked LoRA missing or size mismatch')


def pipeline_for_request(base, selections, root=ROOT):
    from ltx_core.loader.lora_request import LoraPathStrengthAndSDOps
    from ltx_core.loader.sd_ops import LTXV_LORA_COMFY_RENAMING_MAP
    checked = selections_from(selections)
    requests = tuple(LoraPathStrengthAndSDOps(str(root / CATALOG[item['id']]), float(item['weight']), LTXV_LORA_COMFY_RENAMING_MAP)
                     for item in checked if item['weight'] != 0)
    # Copy only the pipeline wrapper; do not clone models or modify the baseline.
    # One shared stage is consumed by BOTH distilled sampling stages.
    pipeline = copy(base)
    pipeline.stage = base.stage.with_loras(requests)
    return pipeline
