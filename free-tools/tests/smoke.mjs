import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import assert from 'node:assert/strict';
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage({acceptDownloads:true});
  const leaks=[];
  page.on('request', req => { if (req.method() !== 'GET' || !new URL(req.url()).origin.startsWith('http://127.0.0.1:')) leaks.push(req.url()); });
  await page.goto('http://127.0.0.1:4173/alat-gratis/', {waitUntil:'networkidle'});
  await page.locator('#mat').fill('600000'); await page.locator('#units').fill('100');
  await page.locator('#business-calc').click();
  await page.locator('#business-result').getByText(/6\.000/).first().waitFor();
  await page.locator('#salePrice').fill('100000'); await page.locator('#productCost').fill('50000');
  await page.locator('#commissionRate').fill('10'); await page.locator('#affiliateRate').fill('0'); await page.locator('#serviceRate').fill('0'); await page.locator('#other').fill('5000');
  await page.locator('#market-calc').click(); await page.locator('#market-result').getByText(/35\.000/).first().waitFor();
  const doc=await PDFDocument.create();doc.addPage();const bytes=Buffer.from(await doc.save());
  await page.locator('#pdf-files').setInputFiles([{name:'a.pdf',mimeType:'application/pdf',buffer:bytes},{name:'b.pdf',mimeType:'application/pdf',buffer:bytes}]);
  const downloadPromise=page.waitForEvent('download');await page.locator('#pdf-run').click();const download=await downloadPromise;
  const output=await PDFDocument.load(await (await import('node:fs/promises')).readFile(await download.path()));assert.equal(output.getPageCount(),2);
  assert.deepEqual(leaks,[]);await page.setViewportSize({width:360,height:780});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  console.log('Calculators, local PDF merge, network isolation, and mobile width passed.');
} finally { await browser.close(); }
