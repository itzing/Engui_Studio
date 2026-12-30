import unittest
from types import SimpleNamespace
from pathlib import Path
from loras import selections_from, pipeline_for_request
from secure import InvalidRequest
from bake_loras import validate_pairs, scaled_up

class LoRAContract(unittest.TestCase):
 def test_valid_selection_and_bounds(self):
  self.assertEqual(selections_from([]),[])
  for weight in [-10,0,1,10]:
   self.assertEqual(selections_from([{'id':'synthp','weight':weight}])[0]['weight'],weight)
 def test_rejects_bad_ids_duplicates_extra_keys_and_weights(self):
  for value in [None,{},[{'id':'https://example.invalid/x','weight':1}],[{'id':'../x','weight':1}],[{'id':'synthp','weight':True}],[{'id':'synthp','weight':float('nan')}],[{'id':'synthp','weight':11}],[{'id':'synthp','weight':'1'}],[{'id':'synthp','weight':1,'path':'x'}],[{'id':'synthp','weight':1}]*2]:
   with self.subTest(value=value),self.assertRaises(InvalidRequest):selections_from(value)
 def test_request_switches_never_modify_baseline_or_accumulate(self):
  class Stage:
   def __init__(self,loras=()):self.loras=loras
   def with_loras(self,loras):return Stage(loras)
  base=SimpleNamespace(stage=Stage(),encoder=object())
  cases=[[{'id':'dr34ml4y-lt3x-v3','weight':1}],[],[{'id':'synthp','weight':0.5}],[{'id':'synthp','weight':0.5},{'id':'dr34ml4y-lt3x-v3','weight':1}],[]]
  for case in cases:
   request=pipeline_for_request(base,case,Path('/fake'))
   self.assertIsNot(request,base);self.assertIs(request.encoder,base.encoder)
   self.assertEqual(base.stage.loras,());self.assertEqual(len(request.stage.loras),len(case))
  self.assertEqual(pipeline_for_request(base,[{'id':'synthp','weight':0}]).stage.loras,())
 def test_alpha_conversion_preserves_delta_with_nonunit_scale(self):
  import torch
  a=torch.tensor([[1.,2.,3.],[4.,5.,6.]])
  b=torch.tensor([[2.,4.],[1.,3.]])
  torch.testing.assert_close(scaled_up(b,4,2)@a,2*(b@a))
 def test_structural_validation_rejects_silent_partial_loads(self):
  stem='diffusion_model.transformer_blocks.0.attn1.to_q'
  h={stem+'.lora_down.weight':{'shape':[2,4]},stem+'.lora_up.weight':{'shape':[3,2]},stem+'.alpha':{'shape':[]}}
  base={'model.'+stem+'.weight':{'shape':[3,4]}}
  self.assertEqual(len(validate_pairs(h,base)),1)
  for changed in [{**h,'unknown':{'shape':[1]}},{**h,stem+'.lora_up.weight':{'shape':[4,2]}}]:
   with self.assertRaises(ValueError):validate_pairs(changed,base)
  with self.assertRaises(ValueError):validate_pairs(h,{})
