import test from "node:test";
import assert from "node:assert/strict";
import { restorePublicationAttempt, hasPublicationAttempt, publicationDraft } from "../lib/publication-client.ts";
const key="a1111111-1111-4111-8111-111111111111";
test("pending drafts restore only their original publication target and canonical payload",()=>{
  const reply={attempt:{key,input:{action:"reply",id:42,text:" original "}}};
  assert.deepEqual(restorePublicationAttempt(reply,42),{key,input:{action:"reply",id:42,text:"original"}});
  assert.equal(restorePublicationAttempt(reply,43),null);
  assert.equal(restorePublicationAttempt(reply),null);
  assert.equal(restorePublicationAttempt({attempt:{key:"invalid",input:reply.attempt.input}},42),null);
  assert.equal(restorePublicationAttempt({attempt:{key,input:{action:"reply",id:42,text:""}}},42),null);
  assert.ok(restorePublicationAttempt({attempt:{key,input:{action:"submit",title:"A title",url:"https://example.com",text:""}}}));
});


test("autosave retains unreadable attempt markers until an explicit new-attempt choice",()=>{
  const fields={title:"Draft",url:"",text:"Preserve me",mode:"text"};
  for(const marker of [{key:"broken",input:{}},false,0,""]){
    const previous={...fields,attempt:marker};
    assert.equal(hasPublicationAttempt(previous),true);
    assert.equal(restorePublicationAttempt(previous),null);
    const reopened=JSON.parse(JSON.stringify(publicationDraft(fields,null,previous,true)));
    assert.equal(hasPublicationAttempt(reopened),true);
    assert.deepEqual(reopened.attempt,marker);
    assert.equal(hasPublicationAttempt(publicationDraft(fields,null,previous,false)),false);
  }
  assert.equal(hasPublicationAttempt({attempt:null}),false);
});
