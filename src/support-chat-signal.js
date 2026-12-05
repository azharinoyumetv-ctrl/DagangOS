// Forward only bounded anonymous intent metadata; never transmit chat text.
const intent=/\b(?:demo|demonstration|demonstrasi|schedule\s+(?:a\s+)?demo|jadwalkan\s+demo|ingin\s+(?:membeli|berlangganan|daftar)|mau\s+(?:beli|berlangganan|daftar)|hubungi\s+saya|contact\s+me|talk\s+to\s+(?:sales|a\s+person))\b/i;
export function queueLocalSalesSignal(scope,message,env,context){
 const key=env?.DAGANGOS_WORKER_SIGNAL_KEY;
 if(!['dagangos','geraina','dapuros'].includes(scope)||typeof message!=='string'||!intent.test(message)||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key)||typeof context?.waitUntil!=='function')return false;
 const work=fetch('https://wmp.dagangos.com/api/support-chat/signal',{
  method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify({scope,kind:'sales'}),signal:AbortSignal.timeout(2500),redirect:'manual',
 }).catch(()=>{});
 context.waitUntil(work);return true;
}

// Authenticated no-write probe for the Worker-to-relay connection.
export async function probeWorkerRelay(request,env,fetcher=fetch){
 const expected=env?.DAGANGOS_WORKER_SIGNAL_KEY||'',auth=request.headers.get('Authorization')||'',candidate=auth.startsWith('Bearer ')?auth.slice(7):'';
 if(!/^[a-f0-9]{64}$/.test(expected)||!/^[a-f0-9]{64}$/.test(candidate))return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}});
 let diff=0;for(let i=0;i<64;i++)diff|=expected.charCodeAt(i)^candidate.charCodeAt(i);
 if(diff!==0)return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}});
 try{
  const response=await fetcher('https://wmp.dagangos.com/api/support-chat/signal',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${expected}`},body:JSON.stringify({scope:'geraina',kind:'invalid'}),signal:AbortSignal.timeout(5000),redirect:'manual'});
  return Response.json({ok:response.status===400},{status:response.status===400?200:503,headers:{'Cache-Control':'no-store','X-DagangOS-Chat-Revision':'signal-v2'}});
 }catch{return Response.json({ok:false},{status:503,headers:{'Cache-Control':'no-store','X-DagangOS-Chat-Revision':'signal-v2'}})}
}
