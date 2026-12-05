import { pathToFileURL } from 'node:url';

const endpoint='https://dagangos.com/api/affiliate/agent/report';

// The caller must protect stdout: it contains private business information.
// Credentials are supplied by the local secret store, never in URLs or logs.
export async function readAffiliateReport({clientId,clientSecret,product='',period='',fetchImpl=fetch}) {
  if(!clientId || !clientSecret) throw new Error('Affiliate agent credentials are not configured');
  if(product && !['geraina','dapuros'].includes(product)) throw new Error('Invalid product filter');
  if(period && !['30','90','365'].includes(period)) throw new Error('Invalid period filter');
  const pages=[];
  for(let page=1;page<=1000;page++) {
    const url=new URL(endpoint);
    url.searchParams.set('page',String(page));
    url.searchParams.set('exceptions_page',String(page));
    if(product) url.searchParams.set('product',product);
    if(period) url.searchParams.set('period',period);
    let response;
    try {
      response=await fetchImpl(url,{headers:{'CF-Access-Client-Id':clientId,'CF-Access-Client-Secret':clientSecret,Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(15000)});
    } catch { throw new Error('Affiliate report request failed'); }
    if(!response.ok) throw new Error(`Affiliate report unavailable (HTTP ${response.status})`);
    let report;
    try { report=await response.json(); } catch { throw new Error('Invalid affiliate report response'); }
    if(!report || !Array.isArray(report.affiliates) || !report.pagination || report.pagination.page!==page || report.pagination.page_size!==25 || !Number.isSafeInteger(report.pagination.total) || report.pagination.total<0) throw new Error('Invalid affiliate report pagination');
    const ep=report.exceptions_pagination;
    if(!ep || ep.page!==page || ep.page_size!==50 || typeof ep.has_more_cases!=='boolean' || typeof ep.has_more_payouts!=='boolean' || !Array.isArray(report.cases) || report.cases.length>50 || !Array.isArray(report.payouts) || report.payouts.length>50) throw new Error('Invalid exception pagination');
    if(page>1 && report.pagination.total!==pages[0].pagination.total) throw new Error('Affiliate report changed during pagination');
    pages.push(report);
    if(page*report.pagination.page_size>=report.pagination.total && !ep.has_more_cases && !ep.has_more_payouts) return {pages,warning:'Pages are separate live snapshots and may change during collection.'};
  }
  throw new Error('Affiliate report exceeds the safe page limit');
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const result=await readAffiliateReport({clientId:process.env.CF_ACCESS_CLIENT_ID,clientSecret:process.env.CF_ACCESS_CLIENT_SECRET,product:process.env.AFFILIATE_REPORT_PRODUCT||'',period:process.env.AFFILIATE_REPORT_PERIOD||''});
    process.stdout.write(JSON.stringify(result)+'\n');
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode=1;
  }
}
