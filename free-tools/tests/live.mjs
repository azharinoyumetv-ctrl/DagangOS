import {chromium, firefox, webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const name=process.env.BROWSER||'chromium', browser=await ({chromium,firefox,webkit})[name].launch({headless:true});
const context=await browser.newContext({acceptDownloads:true});
const failures=[]; let passes=0;const base='https://dagangos.com/alat-gratis';
const doc=await PDFDocument.create();doc.addPage([300,400]);doc.addPage([500,600]);doc.addPage([700,800]);const pdf=Buffer.from(await doc.save());
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXv8AAAAASUVORK5CYII=','base64');
const pdfFile={name:'synthetic-marker.pdf',mimeType:'application/pdf',buffer:pdf}, imageFile={name:'synthetic-marker.png',mimeType:'image/png',buffer:png};
async function test(title,fn){const page=await context.newPage();page.setDefaultTimeout(8000);let leaks=[];page.on('request',req=>{if(req.method()!=='GET'||req.url().includes('synthetic-marker'))leaks.push(`${req.method()} ${req.url()}`)});try{await page.goto(base,{waitUntil:'networkidle'});await fn(page);assert.deepEqual(leaks,[]);console.log('PASS '+title);passes++;}catch(e){console.log('FAIL '+title+' '+String(e.message).slice(0,500));failures.push(title);}finally{await page.close();}}
async function fill(page,values){for(const [id,v] of Object.entries(values))await page.locator('#'+id).fill(String(v));}
async function business(page,mode,values,expected){await page.locator('#business-mode').selectOption(mode);await fill(page,values);await page.locator('#business-calc').click();assert.match(await page.locator('#business-result').innerText(),expected);}
await test('HPP',p=>business(p,'hpp',{mat:600000,units:100},/6\.000/));
await test('Food cost and units',async p=>{await p.locator('#business-mode').selectOption('food');let r=p.locator('.ingredient-entry');let inputs=r.locator('input');await inputs.nth(1).fill('100000');await inputs.nth(2).fill('1000');await inputs.nth(3).fill('250');await p.locator('#portions').fill('5');await p.locator('#business-calc').click();assert.match(await p.locator('#business-result').innerText(),/5\.000/);});
await test('Menu price',p=>business(p,'menu',{portionCost:6000,foodTarget:30},/20\.000/));
await test('Markup',p=>business(p,'selling',{unitCost:10000,target:25},/12\.500/));
await test('Target margin',async p=>{await p.locator('#business-mode').selectOption('selling');await fill(p,{unitCost:12000,target:25});await p.locator('#priceMethod').selectOption('margin');await p.locator('#business-calc').click();assert.match(await p.locator('#business-result').innerText(),/16\.000/);});
await test('Profit margin negative',p=>business(p,'margin',{revenue:10000,cogs:12000},/2\.000/));
await test('Break even',p=>business(p,'breakeven',{fixedCost:1000000,unitPrice:20000,variableCost:12000},/125/));
await test('Zero units validation',p=>business(p,'hpp',{mat:10000,units:0},/lebih dari nol/i));
await test('Food cost incompatible units',async p=>{await p.locator('#business-mode').selectOption('food');let r=p.locator('.ingredient-entry');let inputs=r.locator('input');await inputs.nth(1).fill('1000');await inputs.nth(2).fill('100');await inputs.nth(3).fill('50');await r.locator('select').nth(1).selectOption('ml');await p.locator('#portions').fill('1');await p.locator('#business-calc').click();assert.match(await p.locator('#business-result').innerText(),/tidak sejenis/);});
await test('Marketplace fee estimate',async p=>{await fill(p,{salePrice:100000,productCost:50000,commissionRate:10,affiliateRate:0,serviceRate:0,other:5000});await p.locator('#market-calc').click();assert.match(await p.locator('#market-result').innerText(),/35\.000/);});
await test('Marketplace missing fees',async p=>{await fill(p,{salePrice:100000,productCost:50000});await p.locator('#market-calc').click();assert.match(await p.locator('#market-result').innerText(),/Masukkan setiap fee/);});
await test('Marketplace discount validation',async p=>{await fill(p,{salePrice:100000,productCost:50000,commissionRate:10,affiliateRate:0,serviceRate:0,discount:100001});await p.locator('#market-calc').click();assert.match(await p.locator('#market-result').innerText(),/Diskon penjual tidak boleh/);});
async function selectPdf(p,mode,files=[pdfFile]){await p.locator('#pdf-mode').selectOption(mode);await p.locator('#pdf-files').setInputFiles(files);}
async function output(p){const pending=p.waitForEvent('download',{timeout:12000});await p.locator('#pdf-run').click();let d;try{d=await pending;}catch(e){throw new Error('Download failed; message: '+await p.locator('#pdf-message').innerText());}return readFile(await d.path());}
await test('PDF merge',async p=>{await selectPdf(p,'merge',[pdfFile,pdfFile]);let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),6);});
await test('PDF split',async p=>{await selectPdf(p,'split');await p.locator('#pageRange').fill('2-3');let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),2);assert.equal(d.getPage(0).getWidth(),500);});
await test('PDF reorder',async p=>{await selectPdf(p,'reorder');await p.locator('#pageOrder').fill('3,1,2');let d=await PDFDocument.load(await output(p));assert.deepEqual(d.getPages().map(x=>x.getWidth()),[700,300,500]);});
await test('PDF rotate',async p=>{await selectPdf(p,'rotate');await p.locator('#rotatePages').fill('2');let d=await PDFDocument.load(await output(p));assert.deepEqual(d.getPages().map(x=>x.getRotation().angle),[0,90,0]);});
await test('PDF visual signature',async p=>{await selectPdf(p,'sign');await p.locator('#signature-text').fill('Sample Signature');let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),3);assert.ok(d.getPage(0).node.Contents());});
await test('PDF watermark',async p=>{await selectPdf(p,'watermark');await p.locator('#watermarkText').fill('SAMPLE');let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),3);assert.ok(d.getPage(1).node.Contents());});
await test('PDF compress consent',async p=>{await selectPdf(p,'compress');await p.locator('#pdf-run').click();await p.locator('#pdf-message .error-text').waitFor();assert.match(await p.locator('#pdf-message').innerText(),/Persetujuan raster/);});
await test('PDF compress output',async p=>{await selectPdf(p,'compress');await p.locator('#lossyConsent').check();let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),3);});
await test('PDF to PNG',async p=>{await selectPdf(p,'pdf-image');let b=await output(p);assert.equal(b.subarray(1,4).toString(),'PNG');});
await test('PNG to PDF',async p=>{await selectPdf(p,'image-pdf',[imageFile]);let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),1);});
await test('Invalid PDF rejected',async p=>{await selectPdf(p,'rotate',[{name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('invalid')}]);await p.locator('#pdf-run').click();await p.locator('#pdf-message .error-text').waitFor();assert.match(await p.locator('#pdf-message').innerText(),/header PDF/);});
await test('Invalid page range rejected',async p=>{await selectPdf(p,'split');await p.locator('#pageRange').fill('99');await p.locator('#pdf-run').click();await p.locator('#pdf-message .error-text').waitFor();assert.match(await p.locator('#pdf-message').innerText(),/tidak valid/);});
await test('Mobile layout',async p=>{await p.setViewportSize({width:360,height:780});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);});
await test('Scan controls and no permission',async p=>{await p.locator('#pdf-mode').selectOption('scan');assert.equal(await p.locator('#camera-start').isVisible(),true);assert.equal(await p.locator('#camera-capture').isDisabled(),true);await p.locator('#pdf-run').click();await p.locator('#pdf-message .error-text').waitFor();assert.match(await p.locator('#pdf-message').innerText(),/Ambil halaman dengan kamera atau pilih gambar/);await p.locator('#pdf-mode').selectOption('merge');assert.equal(await p.locator('#camera-start').isVisible(),false);});
await test('Scan imported image to PDF',async p=>{await selectPdf(p,'scan',[imageFile]);let d=await PDFDocument.load(await output(p));assert.equal(d.getPageCount(),1);});
console.log(JSON.stringify({browser:name,passes,failures}));await browser.close();if(failures.length)process.exitCode=1;
