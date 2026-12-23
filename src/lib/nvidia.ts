import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ChatTurn } from './persona';
import type { ModelInfo } from '../types';
export const NVIDIA_RELAY = 'https://br-hidden-field-bg30mrzg-nvidia.compute.c-9.eu-central-1.aws.neon.tech/';
export const NVIDIA_DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
type Payload = { action: 'models' } | { action: 'chat'; model: string; messages: ChatTurn[]; temperature: number };
export function validNvidiaKey(key: string) { return /^nvapi-[A-Za-z0-9_-]{10,250}$/.test(key.trim()); }
async function request(key: string, payload: Payload, signal?: AbortSignal): Promise<unknown> {
  if (!validNvidiaKey(key)) throw new Error('Enter a valid NVIDIA API key (nvapi-…).');
  if (signal?.aborted) throw new Error('Request cancelled.');
  if (isTauri()) {
    const cancel = () => { void invoke('cancel_chat').catch(()=>{}); };
    signal?.addEventListener('abort',cancel,{once:true});
    try { return await invoke('nvidia_request',{apiKey:key.trim(),payload}); }
    finally { signal?.removeEventListener('abort',cancel); }
  }
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,260000);
  try {
    const res=await fetch(NVIDIA_RELAY,{method:'POST',headers:{Authorization:'Bearer '+key.trim(),'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal,credentials:'omit',redirect:'error',cache:'no-store'});
    const data=await res.json() as {error?:string};
    if(!res.ok) throw new Error(typeof data.error==='string'?data.error:'NVIDIA HTTP '+res.status);
    return data;
  } catch(e) {
    if(signal?.aborted)throw new Error('Request cancelled.');
    if(controller.signal.aborted)throw new Error('NVIDIA request timed out.');
    if(e instanceof TypeError)throw new Error('Cannot reach the HASSA Cloud relay. Check your connection.');
    throw e;
  } finally {clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
export async function listNvidiaModels(key: string, signal?: AbortSignal): Promise<ModelInfo[]> {
  const data=await request(key,{action:'models'},signal) as {data?:{id?:unknown}[]};
  if(!Array.isArray(data.data))throw new Error('Invalid NVIDIA model list.');
  const names=[...new Set(data.data.flatMap(m=>typeof m?.id==='string'?[m.id]:[]))].filter(id=>!/(embed|rerank|reward|guard|asr|tts|speech|parse|ocr)/i.test(id));
  return names.sort((a,b)=>a===NVIDIA_DEFAULT_MODEL?-1:b===NVIDIA_DEFAULT_MODEL?1:a.localeCompare(b)).map(name=>({name,size:0}));
}
export async function sendNvidiaChat(key:string,model:string,messages:ChatTurn[],temperature:number,signal?:AbortSignal):Promise<string> {
  if(!model.trim())throw new Error('Choose a NVIDIA model first.');
  const data=await request(key,{action:'chat',model,messages,temperature:Math.min(1,Math.max(0,temperature))},signal) as {choices?:{message?:{content?:unknown}}[]};
  const content=data.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim())throw new Error('NVIDIA returned no answer.');
  return content;
}
