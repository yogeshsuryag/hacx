import test from "node:test";
import assert from "node:assert/strict";
import { resolveKey, isTypingTarget, hasShortcutModifier } from "../lib/shortcuts.ts";
test("g sequences resolve and expire",()=>{assert.deepEqual(resolveKey("h","g",100,1000),{action:"home",pending:null,expiresAt:0});assert.equal(resolveKey("x","g",100,1000).action,null);assert.equal(resolveKey("h","g",1100,1000).action,"h");});
test("typing and modifier guards",()=>{assert.equal(isTypingTarget(null),false);assert.equal(isTypingTarget({} as EventTarget),false);assert.equal(hasShortcutModifier({ctrlKey:false,metaKey:false,altKey:false}),false);assert.equal(hasShortcutModifier({ctrlKey:true,metaKey:false,altKey:false}),true);});
