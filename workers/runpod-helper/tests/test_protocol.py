import base64,json,os,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from secure import encrypt,decrypt,MODEL,InvalidRequest,storage_key
from handler import handle,validate_chat

class Protocol(unittest.TestCase):
 def setUp(self):
  self.key=bytes(range(32));os.environ['FIELD_ENC_KEY_B64']=base64.b64encode(self.key).decode()
  self.binding={'job_id':'synthetic-job','attempt_id':'synthetic-attempt','model_id':MODEL,'direction':'engui_to_endpoint'}
  self.chat={'messages':[{'role':'user','content':'Return a short neutral answer.'}],'max_tokens':100,'temperature':0}
 def envelope(self,chat=None):return encrypt(self.key,self.binding,json.dumps(chat or self.chat).encode(),structured=True)[0]
 def unwrap(self,result):return json.loads(decrypt(self.key,result['transport_result_secure'],{**self.binding,'direction':'endpoint_to_engui'}))
 def test_ciphertext_roundtrip(self):
  out=handle({'input':{'prompt_secure':self.envelope()}},completion=lambda c:{'choices':[{'finish_reason':'stop','message':{'content':'synthetic'}}]})
  self.assertNotIn('synthetic',out['transport_result_secure']['ciphertext'])
  self.assertEqual(self.unwrap(out)['status'],'completed')
 def test_plaintext_rejected(self):
  self.assertEqual(handle({'input':self.chat}),{'error_code':'INVALID_SECURE_REQUEST'})
 def test_tamper_fails_closed(self):
  e=self.envelope();e['ciphertext']=base64.b64encode(b'0'*50).decode()
  self.assertEqual(self.unwrap(handle({'input':{'prompt_secure':e}}))['status'],'failed')
 def test_wrong_model_rejected(self):
  e=self.envelope();e['binding']['model_id']='other'
  self.assertEqual(handle({'input':{'prompt_secure':e}}),{'error_code':'INVALID_SECURE_REQUEST'})
 def test_cross_attempt_media_rejected(self):
  with self.assertRaises(InvalidRequest):storage_key('/runpod-volume/secure-jobs/other__attempt__input__x',self.binding,'input')
 def test_arbitrary_url_forbidden(self):
  self.chat['messages'][0]['content']=[{'type':'image_url','image_url':{'url':'https://example.com/image.jpg'}}]
  with self.assertRaises(InvalidRequest):validate_chat(self.chat)
 def test_plaintext_exception_not_exposed(self):
  def broken(c):raise ValueError('PRIVATE_PAYLOAD_SENTINEL')
  out=handle({'input':{'prompt_secure':self.envelope()}},completion=broken)
  self.assertNotIn('PRIVATE_PAYLOAD_SENTINEL',json.dumps(out))
  self.assertEqual(self.unwrap(out),{'status':'failed','error_code':'HELPER_FAILED'})
 def test_bound_media(self):
  self.chat['messages'][0]['content']=[{'type':'text','text':'Neutral fixture'},{'type':'image_url','image_url':{'url':'engui://source_image'}}]
  env,cipher=encrypt(self.key,{**self.binding,'role':'source_image','kind':'image'},b'neutral fixture image bytes')
  class Store:
   def read(self,key):return cipher
  def completion(chat):
   assert chat['messages'][0]['content'][1]['image_url']['url'].startswith('data:image/png;base64,')
   return {'choices':[{'finish_reason':'stop','message':{'content':'synthetic'}}]}
  out=handle({'input':{'prompt_secure':self.envelope(self.chat),'media_inputs':[{'role':'source_image','kind':'image','mime':'image/png','storage_path':'/runpod-volume/secure-jobs/synthetic-job__synthetic-attempt__input__source_image.bin','envelope':env}]}},Store,completion)
  self.assertEqual(self.unwrap(out)['status'],'completed')

 def test_one_encrypted_job_executes_all_tag_passes_and_returns_one_result(self):
  from test_tag_test import Fake,job
  data=job(17,'prompt');data.pop('image');client=Fake(6)
  out=handle({'input':{'prompt_secure':self.envelope(data)}},tag_client_factory=lambda:client)
  decoded=self.unwrap(out);self.assertEqual(decoded['status'],'completed')
  result=json.loads(decoded['completion']['choices'][0]['message']['content'])
  self.assertEqual(result['metrics']['promptPasses'],3);self.assertEqual(len(result['decisions']),17)
  self.assertEqual(set(out),{'transport_result_secure'});self.assertNotIn('Shape',json.dumps(out))
 def test_adaptive_tag_failure_is_encrypted_and_not_a_partial_result(self):
  from test_tag_test import Fake,job
  data=job(2,'prompt');data.pop('image');client=Fake(0)
  decoded=self.unwrap(handle({'input':{'prompt_secure':self.envelope(data)}},tag_client_factory=lambda:client))
  self.assertEqual(decoded,{'status':'failed','error_code':'INPUT_TOO_LARGE'})

if __name__=='__main__':unittest.main()
