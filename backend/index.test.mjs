import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from './index.mjs';
const origin='https://hassa.figma.site', key='nvapi-test_backend_key_123';
const req=(payload,auth=true)=>new Request('https://relay.example/',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(payload)});
test('CORS preflight allows Figma site and authorization',async()=>{
 const response=await createHandler()(new Request('https://relay.example/',{method:'OPTIONS',headers:{Origin:origin}}));
 assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);
});
test('unknown origins and missing credentials are refused',async()=>{
 const handler=createHandler(()=>{throw Error('unexpected upstream call')});
 assert.equal((await handler(new Request('https://relay.example/',{headers:{Origin:'https://evil.example'}}))).status,403);
 assert.equal((await handler(req({action:'models'},false))).status,401);
});
test('model listing forwards request only to NVIDIA',async()=>{
 const handler=createHandler(async(url,options)=>{assert.equal(url,'https://integrate.api.nvidia.com/v1/models');assert.equal(options.headers.Authorization,'Bearer '+key);return Response.json({data:[{id:'nvidia/test',secret:'not returned'}]})});
 const response=await handler(req({action:'models'}));assert.deepEqual(await response.json(),{data:[{id:'nvidia/test'}]});
});
test('chat is bounded and returns only content',async()=>{
 const handler=createHandler(async(url,options)=>{assert.equal(url,'https://integrate.api.nvidia.com/v1/chat/completions');const b=JSON.parse(options.body);assert.equal(b.stream,false);assert.equal(b.max_tokens,4096);return Response.json({choices:[{message:{content:'مرحبا',reasoning_content:'private'}}]})});
 const response=await handler(req({action:'chat',model:'nvidia/test',messages:[{role:'user',content:'Hi'}]}));assert.deepEqual(await response.json(),{choices:[{message:{content:'مرحبا'}}]});
});
test('invalid actions cannot become an arbitrary proxy',async()=>{
 const handler=createHandler(()=>{throw Error('unexpected upstream call')});
 assert.equal((await handler(req({action:'https://example.com/secret'}))).status,400);
});
