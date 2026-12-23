import { createHash } from 'node:crypto';

const BASE = 'https://integrate.api.nvidia.com/v1';
const attempts = new Map();
let active = 0;
const allowedOrigin = origin => {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return (u.protocol === 'https:' && ['figma.site','figma.com','figmausercontent.com'].some(d=>u.hostname===d||u.hostname.endsWith('.'+d))) ||
      (u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname));
  } catch { return false; }
};
export function createHandler(upstream = fetch) {
  return async function handler(request) {
    const origin = request.headers.get('origin');
    const headers = {'Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'};
    if (origin && allowedOrigin(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (obj,status=200,extra={})=>Response.json(obj,{status,headers:{...headers,...extra}});
    if (!allowedOrigin(origin)) return reply({error:'Origin not allowed'},403);
    if (new URL(request.url).pathname !== '/') return reply({error:'Not found'},404);
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
    if (request.method==='GET') return reply({service:'HASSA NVIDIA relay',status:'ok'});
    if (request.method!=='POST') return reply({error:'Method not allowed'},405);
    const auth=request.headers.get('authorization')||'';
    if (!/^Bearer nvapi-[A-Za-z0-9_-]{10,250}$/.test(auth)) return reply({error:'NVIDIA API key required'},401);
    const now=Date.now(), hash=createHash('sha256').update(auth).digest('hex');
    for (const [k,v] of attempts) if (now-v.start>60000) attempts.delete(k);
    const quota=attempts.get(hash)||{start:now,count:0};
    if (quota.count>=12 || active>=4 || attempts.size>=1000&&!attempts.has(hash)) return reply({error:'Too many requests; retry shortly'},429,{'Retry-After':'60'});
    quota.count++; attempts.set(hash,quota);
    let input;
    try {
      if (Number(request.headers.get('content-length')||0)>262144) return reply({error:'Request too large'},413);
      const reader=request.body?.getReader(); if(!reader)return reply({error:'Missing body'},400);
      const decoder=new TextDecoder(); let raw='', bytes=0;
      while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>262144){await reader.cancel();return reply({error:'Request too large'},413);}raw+=decoder.decode(value,{stream:true});}
      raw+=decoder.decode(); input=JSON.parse(raw);
    } catch {return reply({error:'Invalid JSON'},400);}
    let path, options;
    if (input?.action==='models') {path='/models';options={method:'GET'};}
    else if(input?.action==='chat'){
      const {model,messages,temperature}=input;
      if(typeof model!=='string'||! /^[a-zA-Z0-9._/-]{1,160}$/.test(model)||!Array.isArray(messages)||messages.length<1||messages.length>200||messages.some(m=>!m||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>80000))return reply({error:'Invalid chat request'},400);
      path='/chat/completions';options={method:'POST',body:JSON.stringify({model,messages:messages.map(({role,content})=>({role,content})),temperature:Math.max(0,Math.min(1,typeof temperature==='number'?temperature:0.7)),max_tokens:4096,stream:false})};
    } else return reply({error:'Invalid action'},400);
    if (active>=4) return reply({error:'Too many requests; retry shortly'},429,{'Retry-After':'10'});
    active++;
    try {
      const res=await upstream(BASE+path,{...options,headers:{Authorization:auth,'Content-Type':'application/json','Accept':'application/json'},redirect:'error',signal:AbortSignal.timeout(240000)});
      if(!res.ok) return reply({error:res.status===401||res.status===403?'NVIDIA rejected this API key or model access':res.status===429?'NVIDIA rate limit reached':'NVIDIA request failed (HTTP '+res.status+')'},res.status);
      const data=await res.json();
      if(input.action==='models') return reply({data:Array.isArray(data.data)?data.data.filter(m=>typeof m.id==='string').map(m=>({id:m.id})):[]});
      const content=data?.choices?.[0]?.message?.content;
      if(typeof content!=='string'||!content.trim())return reply({error:'NVIDIA returned no answer'},502);
      return reply({choices:[{message:{content}}]});
    } catch { return reply({error:'NVIDIA is unreachable or the request timed out'},502); }
    finally {active--;}
  };
}
export default {fetch:createHandler()};
