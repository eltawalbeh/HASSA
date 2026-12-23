import { afterEach, describe, expect, it, vi } from 'vitest';
import { listNvidiaModels, sendNvidiaChat, NVIDIA_DEFAULT_MODEL, NVIDIA_RELAY } from '../lib/nvidia';
import { buildChatMessages } from '../lib/persona';
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>false,invoke:vi.fn()}));
const key='nvapi-test_fake_key_1234';
afterEach(()=>vi.unstubAllGlobals());
describe('NVIDIA cloud provider',()=>{
 it('lists actual provider model IDs, prioritizes Nemotron, filters non-chat names',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({data:[{id:'a/model'},{id:NVIDIA_DEFAULT_MODEL},{id:'nvidia/embed-model'}]})));
  vi.stubGlobal('fetch',fetcher);
  expect((await listNvidiaModels(key)).map(m=>m.name)).toEqual([NVIDIA_DEFAULT_MODEL,'a/model']);
  expect(fetcher.mock.calls[0][0]).toBe(NVIDIA_RELAY);
  expect(fetcher.mock.calls[0][1].headers.Authorization).toBe('Bearer '+key);
 });
 it('sends cloud persona and returns only assistant content',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:'أهلين'}}]})));
  vi.stubGlobal('fetch',fetcher);
  const messages=buildChatMessages([{role:'user',content:'مرحبا'}],'ar',undefined,'nvidia');
  expect(messages[0].content).toContain('served by NVIDIA');
  expect(messages[0].content).not.toContain('served by Ollama');
  expect(await sendNvidiaChat(key,'nvidia/test',messages,1.2)).toBe('أهلين');
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({action:'chat',temperature:1,messages});
 });
 it('does not call network for invalid key',async()=>{
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  await expect(listNvidiaModels('bad')).rejects.toThrow('valid NVIDIA');
  expect(fetcher).not.toHaveBeenCalled();
 });
 it('surfaces unauthorized keys without exposing them',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({error:'NVIDIA rejected this API key'}),{status:401})));
  await expect(listNvidiaModels(key)).rejects.toThrow('NVIDIA rejected');
 });
 it('pre-cancelled requests do not reach network',async()=>{
  const ctrl=new AbortController();ctrl.abort();const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  await expect(listNvidiaModels(key,ctrl.signal)).rejects.toThrow('cancelled');expect(fetcher).not.toHaveBeenCalled();
 });
});
