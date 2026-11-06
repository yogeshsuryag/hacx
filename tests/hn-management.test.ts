import assert from "node:assert/strict";
import { test } from "node:test";
import { managementState, updateOwnItem } from "../lib/hn-management.ts";
import type { Item } from "../lib/hn.ts";

function server() {
  const state = { item: { id:12, type:"comment", by:"alice", time:100, text:"before", parent:1 } as Item,
    text:"before", posts:0, reads:0, apply:true, expire:false, permitted:true, lostResponse:false };
  const form = () => `<form method=post action=xedit><input type=hidden name=id value=12><input type=hidden name=hmac value=current-token><textarea name=text>${state.text}</textarea></form>`;
  const deps = {
    item: async () => { state.reads++; return state.item; },
    page: async (url: string, body?: URLSearchParams) => {
      const path = new URL(url,"https://news.ycombinator.com").pathname;
      if (body) {
        state.posts++;
        assert.equal(body.get("hmac"), "current-token");
        if (state.apply) {
          if (path === "/xedit") { state.text=body.get("text")!; state.item={...state.item,text:state.text}; }
          else state.item={...state.item,deleted:true};
        }
        if (state.lostResponse) throw new Error("Connection lost after sending");
        return new Response(null,{status:302,headers:{location:"/item?id=12"}});
      }
      if (state.expire) return new Response("<form>login</form>");
      const logged = '<a href="logout?">logout</a>';
      if (path === "/edit") return new Response(logged+form());
      if (path === "/delete-confirm") return new Response(logged+'<form method=post action=xdelete><input type=hidden name=id value=12><input type=hidden name=hmac value=current-token><input type=submit value=Yes></form>');
      return new Response(logged+(state.permitted?'<a href="edit?id=12">edit</a><a href="delete-confirm?id=12">delete</a>':""));
    },
  };
  return {state,deps};
}
const edit = {action:"edit" as const,fields:{text:"after"},original:{text:"before"}};

test("author management exposes only current HN permissions and raw original text",async()=>{
  const {state,deps}=server();
  const result=await managementState("alice",12,true,deps);
  assert.deepEqual(result,{canEdit:true,canDelete:true,editable:{text:"before"}});
  assert.equal(JSON.stringify(result).includes("current-token"),false);
  state.permitted=false;
  assert.deepEqual(await managementState("alice",12,false,deps),{canEdit:false,canDelete:false,editable:undefined});
});

test("ownership, permission, expiry and confirmation failures never send a mutation",async()=>{
  for(const failure of ["owner","permission","expiry","cancel"]){
    const {state,deps}=server();
    if(failure==="owner")state.item.by="bob";
    if(failure==="permission")state.permitted=false;
    if(failure==="expiry")state.expire=true;
    await assert.rejects(updateOwnItem("alice",12,failure==="cancel"?{action:"delete",confirmed:false}:edit,deps));
    assert.equal(state.posts,0);
    if(failure==="cancel")assert.equal(state.reads,0);
  }
});

test("an edit uses freshly fetched tokens, verifies the editor and updates exactly once",async()=>{
  const {state,deps}=server();
  const result=await updateOwnItem("alice",12,edit,deps);
  assert.equal(state.posts,1);assert.equal(result.text,"after");
  const repeated=await updateOwnItem("alice",12,edit,deps);
  assert.equal(repeated.text,"after");assert.equal(state.posts,1,"An already-applied edit is confirmed without reposting");
});

test("concurrent edits retain the draft rather than overwriting another device",async()=>{
  const {state,deps}=server();state.text="changed elsewhere";
  await assert.rejects(updateOwnItem("alice",12,edit,deps),/changed elsewhere/);
  assert.equal(state.posts,0);
});

test("ambiguous or unchanged mutations are not retried or reported successful",async()=>{
  for(const failure of ["unchanged","lost"]){
    const {state,deps}=server();state.apply=failure!=="unchanged";state.lostResponse=failure==="lost";
    await assert.rejects(updateOwnItem("alice",12,edit,deps),/not confirmed/);
    assert.equal(state.posts,1);
  }
});

test("deletion requires the upstream deleted state and returns a content-free tombstone",async()=>{
  const {state,deps}=server();
  const result=await updateOwnItem("alice",12,{action:"delete",confirmed:true},deps);
  assert.equal(state.posts,1);assert.equal(result.deleted,true);
  assert.equal(result.text,undefined);assert.equal(result.by,undefined);
  const unchanged=server();unchanged.state.apply=false;
  await assert.rejects(updateOwnItem("alice",12,{action:"delete",confirmed:true},unchanged.deps),/not confirmed/);
});

test("malformed edit fields cannot alter tokens, introduce external URLs, or silently delete comments",async()=>{
  const {state,deps}=server();
  for(const fields of [{text:""},{text:"after",hmac:"forged"},{url:"javascript:alert(1)"}])
    await assert.rejects(updateOwnItem("alice",12,{...edit,fields},deps));
  assert.equal(state.posts,0);
});


test("HN permissions, rather than the public dead marker, govern author editing",async()=>{
  const {state,deps}=server();state.item.dead=true;
  assert.equal((await managementState("alice",12,false,deps)).canEdit,true);
  assert.equal((await updateOwnItem("alice",12,edit,deps)).text,"after");
});
