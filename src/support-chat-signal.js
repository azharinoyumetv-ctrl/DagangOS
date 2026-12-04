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
