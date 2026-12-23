import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { publish } from "../lib/hn-publication.ts";
import type { Item } from "../lib/hn.ts";
import type { PublicationDependencies, PublicationInput, PublicationReceipt } from "../lib/publication-types.ts";

const key="a1111111-1111-4111-8111-111111111111";
const reply: PublicationInput={action:"reply",id:1,text:"A reply"};
function fixture() {
  const receipts=new Map<string,PublicationReceipt>();
  const items=new Map<number,Item>([[10,{id:10,type:"comment",parent:1,by:"alice",time:900,text:"Earlier reply"}]]);
  const state={posts:0,apply:true,lost:false,form:true,wrongParent:false,destination:"/item?id=1",raw:"A reply",formatted:false,other:false};
  const deps:PublicationDependencies={
    now:()=>1_000_000,
    fingerprint:async value=>createHash("sha256").update(value).digest("hex"),
    store:{
      claim:async receipt=>{const old=receipts.get(receipt.key);if(old)return{created:false,receipt:{...old}};receipts.set(receipt.key,{...receipt});return{created:true,receipt:{...receipt}};},
      update:async(id,owner,patch)=>{const old=receipts.get(id)!;if(old.username===owner&&!["confirmed","existing","not_sent"].includes(old.status))receipts.set(id,{...old,...patch});},
    },
    submitted:async()=>[...items.values()].filter(item=>item.by==="alice").map(item=>item.id),
    candidates:async()=>[...items.keys()],
    item:async id=>items.get(id)||null,
    page:async(url,body)=>{
      if(body){
        state.posts++;
        if(state.apply){const comment=body.has("parent");items.set(11,{id:11,type:comment?"comment":"story",by:state.other?"bob":"alice",time:1000,parent:comment?Number(body.get("parent")):undefined,title:body.get("title")||undefined,url:body.get("url")||undefined,text:state.formatted?"A <i>marked</i> reply":body.get("text")||undefined});}
        if(state.lost)throw new Error("Lost response after sending");
        return new Response(null,{status:302,headers:{location:state.destination}});
      }
      if(url.startsWith("/edit"))return new Response(`<a href="logout?">logout</a><form action=xedit method=post><input type=hidden name=id value=11><input type=hidden name=hmac value=token><textarea name=text>${state.raw}</textarea></form>`);
      if(!state.form)return new Response("<form>login</form>");
      return new Response(`<a href="logout?">logout</a><form action="${url==="/submit"?"r":"comment"}" method=post><input type=hidden name=fnid value=nonce>${url==="/submit"?"":`<input type=hidden name=parent value=${state.wrongParent?2:1}>`}<input type=hidden name=hmac value=token><textarea name=text></textarea></form>`);
    },
  };
  return {state,deps,receipts,items};
}

test("a reply is confirmed from its new owned record, not the parent redirect",async()=>{
  const {state,deps}=fixture();
  const result=await publish("alice",key,reply,false,deps);
  assert.equal(result.status,"confirmed");assert.match(result.location!,/id=11$/);assert.equal(state.posts,1);
  assert.equal((await publish("alice",key,reply,false,deps)).status,"confirmed");
  assert.equal(state.posts,1);
});

test("a lost response can be reconciled without sending again",async()=>{
  const {state,deps}=fixture();state.lost=true;
  assert.equal((await publish("alice",key,reply,false,deps)).status,"confirmed");
  assert.equal(state.posts,1);
  const unknown=fixture();unknown.state.lost=true;unknown.state.apply=false;
  assert.equal((await publish("alice",key,reply,false,unknown.deps)).status,"pending");
  unknown.items.set(11,{id:11,type:"comment",parent:1,by:"alice",time:1000,text:"A reply"});
  assert.equal((await publish("alice",key,reply,true,unknown.deps)).status,"confirmed");
  assert.equal(unknown.state.posts,1);
});

test("simultaneous requests claim one mutation; a missing status check fences a late sender",async()=>{
  const {state,deps}=fixture();
  await Promise.all([publish("alice",key,reply,false,deps),publish("alice",key,reply,false,deps)]);
  assert.equal(state.posts,1);
  const later=fixture();
  assert.equal((await publish("alice",key,reply,true,later.deps)).status,"not_sent");
  assert.equal((await publish("alice",key,reply,false,later.deps)).status,"not_sent");
  assert.equal(later.state.posts,0);
});

test("failed preflight never sends, and reused IDs cannot change owner or content",async()=>{
  for(const mode of ["login","parent"]){
    const {state,deps}=fixture();state.form=mode!=="login";state.wrongParent=mode==="parent";
    assert.equal((await publish("alice",key,reply,false,deps)).status,"not_sent");assert.equal(state.posts,0);
  }
  const {state,deps}=fixture();await publish("alice",key,reply,false,deps);
  await assert.rejects(publish("bob",key,reply,false,deps),/another account/);
  await assert.rejects(publish("alice",key,{...reply,text:"different"},false,deps),/different content/);
  assert.equal(state.posts,1);
});

test("an arbitrary redirect, old item, or another author cannot prove a new reply",async()=>{
  for(const mode of ["external","old","other"]){
    const {state,deps}=fixture();state.apply=mode==="other";state.other=mode==="other";
    state.destination=mode==="external"?"https://evil.example/item?id=11":"/item?id=10";
    assert.equal((await publish("alice",key,reply,false,deps)).status,"pending");assert.equal(state.posts,1);
  }
});

test("formatted replies confirm against the authenticated original edit form",async()=>{
  const {state,deps}=fixture();state.formatted=true;state.raw="A *marked* reply";
  assert.equal((await publish("alice",key,{...reply,text:state.raw},false,deps)).status,"confirmed");
});

test("redirects to a matching existing article are distinguished from new submissions",async()=>{
  const {state,deps,items}=fixture();state.apply=false;state.destination="/item?id=5";
  items.set(5,{id:5,type:"story",by:"someone_else",time:800,title:"Earlier title",url:"https://example.com/article"});
  const result=await publish("alice",key,{action:"submit",title:"My title",url:"https://example.com/article",text:""},false,deps);
  assert.equal(result.status,"existing");assert.match(result.location!,/id=5$/);assert.equal(state.posts,1);
});


test("new submissions require their owned record with the expected title and source",async()=>{
  const {state,deps}=fixture();state.destination="/newest";
  const input:PublicationInput={action:"submit",title:"New article",url:"https://example.com/new",text:""};
  const result=await publish("alice",key,input,false,deps);
  assert.equal(result.status,"confirmed");assert.match(result.location!,/id=11$/);assert.equal(state.posts,1);
});


test("a confirmed attempt reports later moderation without resending it",async()=>{
  const {state,deps,items}=fixture();await publish("alice",key,reply,false,deps);
  items.set(11,{id:11,type:"comment",time:1000,deleted:true});
  const result=await publish("alice",key,reply,true,deps);
  assert.equal(result.status,"confirmed");assert.equal(result.deleted,true);assert.equal(state.posts,1);
});

test("rejected HN HTTP 200 form responses report not_sent with HN reason instead of locking pending",async()=>{
  const {deps}=fixture();
  const basePage=deps.page;
  deps.page=async(url,body)=>{
    if(body) return new Response('<a href="logout?">logout</a><form action="r">Sorry, you&#x27;re submitting too fast. Try again.</form>',{status:200});
    return basePage(url,body);
  };
  const result=await publish("alice",key,{action:"submit",title:"Rate limited post",url:"",text:"Body text"},false,deps);
  assert.equal(result.status,"not_sent");
  assert.match(result.error||"",/submitting too fast/i);
});

test("confirmDelays retries async HN indexing after a 302 newest redirect",async()=>{
  const {state,deps,items}=fixture();
  state.destination="/newest";
  state.apply=false;
  let calls=0;
  deps.submitted=async()=>{
    calls++;
    if(calls>=3){
      items.set(12,{id:12,type:"story",by:"alice",time:1000,title:"Delayed post",text:"Body text"});
      return [10,12];
    }
    return [10];
  };
  const result=await publish("alice",key,{action:"submit",title:"Delayed post",url:"",text:"Body text"},false,{...deps,confirmDelays:[5,5]});
  assert.equal(result.status,"confirmed");
  assert.match(result.location!,/id=12$/);
  assert.equal(state.posts,1);
});
