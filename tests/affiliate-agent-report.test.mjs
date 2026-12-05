import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAffiliateReport } from '../scripts/affiliate-agent-report.mjs';

test('agent reader follows pages using only the protected report and never follows redirects', async () => {
  const requests=[];
  const fetchImpl=async (url,options)=>{
    requests.push({url:new URL(url),options});
    const page=Number(url.searchParams.get('page'));
    return Response.json({pagination:{page,page_size:25,total:26},exceptions_pagination:{page,page_size:50,has_more_cases:page<3,has_more_payouts:false},cases:[],payouts:[],affiliates:[{id:`fixture-${page}`}]});
  };
  const result=await readAffiliateReport({clientId:'fixture-id',clientSecret:'fixture-secret',product:'geraina',period:'30',fetchImpl});
  assert.equal(result.pages.length,3);
  for(const [index,request] of requests.entries()) {
    assert.equal(request.url.origin,'https://dagangos.com');
    assert.equal(request.url.pathname,'/api/affiliate/agent/report');
    assert.equal(request.url.searchParams.get('page'),String(index+1));
    assert.equal(request.url.searchParams.get('exceptions_page'),String(index+1));
    assert.equal(request.url.searchParams.get('product'),'geraina');
    assert.equal(request.options.redirect,'manual');
    assert.equal(request.options.headers['CF-Access-Client-Secret'],'fixture-secret');
    assert.doesNotMatch(request.url.toString(),/fixture-secret|fixture-id/);
  }
});

test('agent reader refuses missing pagination and changing totals',async()=>{
  const page=async url=>{const n=Number(url.searchParams.get('page'));return Response.json({pagination:{page:n,page_size:25,total:n===1?26:27},exceptions_pagination:{page:n,page_size:50,has_more_cases:false,has_more_payouts:false},affiliates:[],cases:[],payouts:[]})};
  await assert.rejects(readAffiliateReport({clientId:'x',clientSecret:'y',fetchImpl:page}),/changed during pagination/);
  await assert.rejects(readAffiliateReport({clientId:'x',clientSecret:'y',fetchImpl:async()=>Response.json({pagination:{page:1,page_size:25,total:0},affiliates:[]})}),/Invalid exception pagination/);
});

test('agent reader fails closed on missing credentials, invalid filters and bad responses', async () => {
  const fetchImpl=async()=>{throw new Error('fixture-secret must not be surfaced');};
  await assert.rejects(readAffiliateReport({clientId:'',clientSecret:'x',fetchImpl}),/credentials are not configured/);
  await assert.rejects(readAffiliateReport({clientId:'x',clientSecret:'y',product:'other',fetchImpl}),/Invalid product/);
  await assert.rejects(readAffiliateReport({clientId:'x',clientSecret:'y',fetchImpl}),error=>error.message==='Affiliate report request failed');
  await assert.rejects(readAffiliateReport({clientId:'x',clientSecret:'y',fetchImpl:async()=>new Response(null,{status:302})}),/HTTP 302/);
  await assert.rejects(readAffiliateReport({clientId:'x',clientSecret:'y',fetchImpl:async()=>Response.json({pagination:{page:2,page_size:25,total:1},affiliates:[]})}),/Invalid affiliate report pagination/);
});
