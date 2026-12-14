import json,sys,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from tag_test import execute_tag_test,validate_tag_test,TagError,ContextOverflow,LlamaClient,PROFILES

def job(count=17,source='both'):
 return {'operation':'tag_test_v2','tags':[{'id':'T'+str(i),'label':'Shape '+str(i),'definition':'A blue geometric shape.','source':source} for i in range(count)],'image':'data:image/png;base64,c3ludGhldGlj','prompt':'A green square.'}
class Fake:
 context=4096
 def __init__(self,capacity=100):self.capacity=capacity;self.calls=[];self.measurements=[];self.fail=False
 def measure(self,chat,count,kind):self.measurements.append((kind,count));return count<=self.capacity,128+count*10
 def complete(self,chat):
  self.calls.append(chat)
  if self.fail:raise ContextOverflow()
  keys=chat['response_format']['json_schema']['schema']['required'];return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({key:'yes' for key in keys})}}]}
class TagTests(unittest.TestCase):
 def test_entire_vocabulary_in_one_pass_when_budget_fits(self):
  client=Fake();data=job(30,'visual');result=execute_tag_test(data,client)
  self.assertEqual(len(client.calls),1);self.assertEqual(result['metrics']['maxBatchTags'],30)
  self.assertEqual(result['metrics']['promptPasses'],0);self.assertEqual(result['decisions']['T29']['prompt'],'not_checked')
  self.assertNotIn('green square',json.dumps(client.calls[0]))
 def test_same_rules_adapt_to_different_model_budgets(self):
  for capacity,passes in [(4,10),(50,2)]:
   client=Fake(capacity);result=execute_tag_test(job(),client);self.assertEqual(len(client.calls),passes)
   self.assertEqual(len(result['decisions']),17)
 def test_visual_and_prompt_evidence_never_mix(self):
  client=Fake();execute_tag_test(job(),client)
  visual,text=client.calls;self.assertNotIn('savedPrompt',json.dumps(visual));self.assertNotIn('image_url',json.dumps(text))
  self.assertIn('savedPrompt',json.dumps(text))
 def test_source_filtering_and_missing_prompt_are_not_negative(self):
  data=job(3);data['tags'][0]['source']='prompt';data['tags'][1]['source']='visual';data.pop('prompt')
  result=execute_tag_test(data,Fake());self.assertEqual(result['decisions']['T0'],{'visual':'not_checked','prompt':'not_checked'})
  self.assertEqual(result['decisions']['T1']['visual'],'yes')
 def test_oversized_single_tag_fails_before_any_inference(self):
  client=Fake(0)
  with self.assertRaisesRegex(TagError,'INPUT_TOO_LARGE'):execute_tag_test(job(),client)
  self.assertEqual(client.calls,[])
 def test_invalid_second_pass_never_returns_partial_success(self):
  client=Fake();original=client.complete
  def complete(chat):
   result=original(chat)
   if len(client.calls)==2:result['choices'][0]['message']['content']='{"T0":"yes"}'
   return result
  client.complete=complete
  with self.assertRaisesRegex(TagError,'INVALID_OUTPUT'):execute_tag_test(job(),client)
 def test_context_rejection_splits_inside_same_executor(self):
  client=Fake();original=client.complete
  def complete(chat):
   if len(chat['response_format']['json_schema']['schema']['required'])>3:raise ContextOverflow()
   return original(chat)
  client.complete=complete;result=execute_tag_test(job(9,'visual'),client)
  self.assertEqual(len(result['decisions']),9);self.assertTrue(all(len(c['response_format']['json_schema']['schema']['required'])<=3 for c in client.calls))
 def test_single_tag_context_failure_is_explicit(self):
  client=Fake();client.fail=True
  with self.assertRaisesRegex(TagError,'INPUT_TOO_LARGE'):execute_tag_test(job(1),client)
 def test_truncated_duplicate_or_unknown_decisions_rejected(self):
  for content,reason in [('{"T0":"yes","T0":"no"}','stop'),('{"T0":"maybe"}','stop'),('{"T0":"yes"}','length')]:
   client=Fake();client.complete=lambda chat:{'choices':[{'finish_reason':reason,'message':{'content':content}}]}
   with self.assertRaisesRegex(TagError,'INVALID_OUTPUT'):execute_tag_test(job(1),client)
 def test_request_schema_and_plain_urls_rejected(self):
  for change in [{'image':'https://example.com/image.jpg'},{'prompt':'x'*8001},{'operation':'other'}]:
   data=job();data.update(change)
   with self.assertRaises(TagError):validate_tag_test(data,encrypted=False)
  data=job(101)
  with self.assertRaises(TagError):validate_tag_test(data,encrypted=False)
 def test_actual_model_template_tokenizer_and_context_profile_used(self):
  calls=[]
  def request(client,path,body=None):
   calls.append((path,body))
   if path.startswith('/props?'):return {'default_generation_settings':{'n_ctx':12000}}
   if path=='/apply-template':return {'prompt':'TEMPLATE '+json.dumps(body['messages'])}
   if path=='/tokenize':return {'tokens':list(range(len(body['content'])//4))}
   raise AssertionError(path)
  with patch.object(LlamaClient,'request',request):
   client=LlamaClient('qwen3-vl-32b-runpod','http://127.0.0.1:8080');self.assertEqual(client.context,12000)
   from tag_test import chat_for
   fits,output=client.measure(chat_for(job()['tags'],'visual',job()['image']),17,'visual');self.assertTrue(fits);self.assertGreaterEqual(output,128)
  self.assertTrue(any(path=='/apply-template' for path,_ in calls));self.assertEqual(sum(path=='/tokenize' for path,_ in calls),2)
  self.assertNotIn('base64',json.dumps(calls))
 def test_profiles_are_bounded_and_all_supported(self):
  self.assertEqual(set(PROFILES),{'qwen3-vl-8b-caption','qwen3-vl-32b-runpod'});self.assertEqual(PROFILES['qwen3-vl-32b-runpod']['context'],16384)
  self.assertTrue(all(p['image_reserve']+p['safety_reserve']<p['context'] for p in PROFILES.values()))
if __name__=='__main__':unittest.main()
