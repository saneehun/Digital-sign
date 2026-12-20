const { test, expect } = require('@playwright/test');

test.use({ browserName: 'chromium', viewport: { width: 390, height: 844 }, locale: 'hu-HU' });
test.beforeEach(async ({ page }) => {
  await page.goto('http://127.0.0.1:8000/index.html');
  await expect(page.locator('#language')).toHaveValue('hu');
});

async function addImages(page, count = 1) {
  const base64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 480; c.height = 640;
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 480, 640);
    x.fillStyle = '#222222'; x.fillRect(40, 50, 350, 8);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#files').setInputFiles(Array.from({ length: count }, (_, i) => ({
    name: 'synthetic-' + i + '.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64')
  })));
  await expect(page.locator('#forward')).toBeEnabled();
  await expect(page.locator('#thumbs button')).toHaveCount(count);
  await page.locator('#forward').click();
  await expect(page.locator('#doc')).toBeVisible();
}

test('DS-SMOKE-01 startup and empty document guards', async ({ page }) => {
  await expect(page.locator('#scanStep')).toBeVisible();
  await expect(page.locator('#forward')).toBeDisabled();
  await expect(page.locator('[data-step="1"]')).toBeDisabled();
  await expect(page.locator('[data-step="2"]')).toBeDisabled();
});

for (const [lang, heading] of [
  ['hu', 'Digitális aláíró'], ['en', 'Document signer'],
  ['de', 'Dokumentensignatur'], ['sl', 'Podpisovanje dokumentov']
]) {
  test('DS-SMOKE-LANG-' + lang + ' translation and persistence', async ({ page }) => {
    await page.locator('#language').selectOption('en');
    await page.locator('#language').selectOption(lang);
    await expect(page.locator('h1')).toContainText(heading);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.reload();
    await expect(page.locator('#language')).toHaveValue(lang);
    await expect(page.locator('h1')).toContainText(heading);
  });
}

test('DS-SMOKE-06 two image pages and navigation', async ({ page }) => {
  await addImages(page, 2);
  await expect(page.locator('#pages')).toHaveText('2 / 2');
  await page.locator('#prev').click();
  await expect(page.locator('#pages')).toHaveText('1 / 2');
  await page.locator('#next').click();
  await expect(page.locator('#pages')).toHaveText('2 / 2');
});

test('DS-SMOKE-07 draw, place, rotate, export and undo', async ({ page }) => {
  await addImages(page);
  await page.locator('#newSig').click();
  await expect(page.locator('#modal')).toBeVisible();
  const box = await page.locator('#sig').boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box.x + box.width * .2, box.y + box.height * .4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .6, { steps: 8 });
  await page.mouse.move(box.x + box.width * .8, box.y + box.height * .4, { steps: 8 });
  await page.mouse.up();
  await page.locator('#saveSig').click();
  await expect(page.locator('#modal')).not.toBeVisible();
  await page.locator('#doc').click();
  await expect(page.locator('#undo')).toBeEnabled();
  await page.locator('#angleRight').click();
  await expect(page.locator('#angleValue')).toHaveText('90°');
  await page.locator('#toSave').click();
  await page.locator('#export').click();
  await expect(page.locator('#savePDF')).toBeEnabled();
  const pdf = await page.locator('#out a').evaluate(async a => {
    const r = await fetch(a.href);
    const b = new Uint8Array(await r.arrayBuffer());
    return { header: String.fromCharCode(...b.slice(0, 5)), size: b.length, filename: a.download };
  });
  expect(pdf.header).toBe('%PDF-');
  expect(pdf.size).toBeGreaterThan(100);
  expect(pdf.filename).toMatch(/\.pdf$/i);
  await page.locator('[data-step="1"]').click();
  await page.locator('#undo').click();
  await expect(page.locator('#undo')).toBeDisabled();
});

async function preparePDF(page) {
  await addImages(page);
  await page.locator('#addCheck').click();
  await page.locator('#doc').click();
  await page.locator('#toSave').click();
  await page.locator('#export').click();
  await expect(page.locator('#savePDF')).toBeEnabled();
}

test('DS-IOS-01 supported file share receives prepared PDF', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'platform', { configurable: true, value: 'iPhone' });
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone test' });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: d => d.files?.[0]?.type === 'application/pdf' });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { window.sharedPDF = { name: d.files[0].name, size: d.files[0].size, type: d.files[0].type }; } });
  });
  await preparePDF(page);
  await page.locator('#savePDF').click();
  const result = await page.evaluate(() => window.sharedPDF);
  expect(result.type).toBe('application/pdf');
  expect(result.size).toBeGreaterThan(100);
  expect(result.name).toMatch(/\.pdf$/);
  await expect(page.locator('#pdfDownloadLink')).not.toHaveAttribute('target', '_blank');
});

test('DS-IOS-02 unsupported share falls back to download', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone test' });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
  });
  await preparePDF(page);
  const event = page.waitForEvent('download');
  await page.locator('#savePDF').click();
  const download = await event;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  await page.locator('#dataPDF').click();
  await expect(page.locator('#alternatePDFLink')).toHaveAttribute('href', /^data:application\/pdf;base64,/);
  await expect(page.locator('#alternatePDFLink')).not.toHaveAttribute('target', '_blank');
  await page.locator('#dataPDF').click();
  await expect(page.locator('#alternatePDFLink')).toHaveCount(1);
});

test('DS-IOS-03 cancelled share preserves downloadable PDF', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone test' });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('Cancelled', 'AbortError'); } });
  });
  await preparePDF(page);
  await page.locator('#savePDF').click();
  await expect(page.locator('#savePDF')).toBeEnabled();
  await expect(page.locator('#pdfDownloadLink')).toHaveAttribute('href', /^blob:/);
  await page.locator('#name').fill('new-name');
  await expect(page.locator('#savePDF')).toBeDisabled();
  await expect(page.locator('#pdfDownloadLink')).toHaveCount(0);
});

async function simulateAndroid(page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 15) Chrome Mobile' });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { window.androidShareCalled = true; } });
  });
}
test('DS-ANDROID-01 repeated direct downloads retain identical PDF bytes', async ({ page }) => {
  await simulateAndroid(page);
  await preparePDF(page);
  const bytes = await page.locator('#pdfDownloadLink').evaluate(async a => Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer())));
  for (let i = 0; i < 2; i++) {
    const event = page.waitForEvent('download');
    await page.locator('#savePDF').click();
    const d = await event;
    expect(d.suggestedFilename()).toMatch(/\.pdf$/);
    const stream = await d.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    expect(Buffer.concat(chunks).equals(Buffer.from(bytes))).toBe(true);
    await expect(page.locator('#savePDF')).toBeEnabled();
  }
  expect(await page.evaluate(() => window.androidShareCalled)).toBeUndefined();
  await expect(page.locator('#status')).toContainText('Letöltések');
});
test('DS-ANDROID-02 portable filename normalization', async ({ page }) => {
  await simulateAndroid(page);
  const cases = [['../Árvíz:teszt?.PDF.pdf','_Árvíz_teszt_.pdf'],['CON.pdf','_CON.pdf'],['...','Alairt_dokumentum.pdf'],['x'.repeat(100),'x'.repeat(60)+'.pdf']];
  for (const [input, expected] of cases) {
    expect(await page.evaluate(v => pdfFilename(v), input)).toBe(expected);
  }
  await preparePDF(page);
  await page.locator('#name').fill('Árvíz:teszt?.PDF.pdf');
  await expect(page.locator('#savePDF')).toBeDisabled();
  await page.locator('#export').click();
  await expect(page.locator('#pdfDownloadLink')).toHaveAttribute('download','Árvíz_teszt_.pdf');
});
test('DS-ANDROID-03 download error leaves manual link available', async ({ page }) => {
  await simulateAndroid(page);
  await preparePDF(page);
  await page.locator('#pdfDownloadLink').evaluate(a => { a.click = () => { throw new Error('simulated failure'); }; });
  await page.locator('#savePDF').click();
  await expect(page.locator('#status')).toContainText('nem indult el');
  await expect(page.locator('#pdfDownloadLink')).toHaveAttribute('href', /^blob:/);
  await expect(page.locator('#savePDF')).toBeEnabled();
});

test('DS-SHARE-01 unsupported file share retains download and shows guidance', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{throw Error('must not call')}});
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
  });
  await preparePDF(page);
  await expect(page.locator('#share')).toBeDisabled();
  await expect(page.locator('#shareHint')).toBeVisible();
  await expect(page.locator('#savePDF')).toBeEnabled();
  await expect(page.locator('#pdfDownloadLink')).toHaveAttribute('href',/^blob:/);
});
test('DS-SHARE-02 Android native share sends identical PDF bytes', async ({ page }) => {
  await simulateAndroid(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{
      window.sharedResult={title:d.title,name:d.files[0].name,type:d.files[0].type,bytes:Array.from(new Uint8Array(await d.files[0].arrayBuffer()))};
    }});
  });
  await preparePDF(page);
  const bytes=await page.locator('#pdfDownloadLink').evaluate(async a=>Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer())));
  await page.locator('#share').click();
  await expect(page.locator('#share')).toBeEnabled();
  const result=await page.evaluate(()=>window.sharedResult);
  expect(result.bytes).toEqual(bytes);
  expect(result.type).toBe('application/pdf');
  expect(result.title).toBe(result.name);
});
test('DS-SHARE-03 concurrent share blocked and cancellation recoverable', async ({ page }) => {
  await simulateAndroid(page);
  await page.evaluate(()=>{
    window.shareCalls=0;
    Object.defineProperty(navigator,'share',{configurable:true,value:()=>{window.shareCalls++;return new Promise((resolve,reject)=>{window.cancelShare=()=>reject(new DOMException('cancelled','AbortError'));});}});
  });
  await preparePDF(page);
  await page.locator('#share').click();
  await expect(page.locator('#share')).toBeDisabled();
  await page.evaluate(()=>{sharePreparedPDF();document.getElementById('savePDF').click();});
  expect(await page.evaluate(()=>window.shareCalls)).toBe(1);
  await page.evaluate(()=>window.cancelShare());
  await expect(page.locator('#share')).toBeEnabled();
  await expect(page.locator('#status')).toContainText('megszakadt');
  await expect(page.locator('#pdfDownloadLink')).toHaveAttribute('href',/^blob:/);
});
test('DS-SHARE-04 rejected native share retains PDF and allows retry', async ({ page }) => {
  await simulateAndroid(page);
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{throw new DOMException('blocked','NotAllowedError');}});
  });
  await preparePDF(page);
  await page.locator('#share').click();
  await expect(page.locator('#status')).toContainText('nem érhető el');
  await expect(page.locator('#share')).toBeEnabled();
  await expect(page.locator('#savePDF')).toBeEnabled();
  await page.locator('#name').fill('changed');
  await expect(page.locator('#share')).toBeDisabled();
  await expect(page.locator('#shareHint')).toBeHidden();
});

test('DS-LOCALPDF-01 local PDF modules and worker import and export', async ({page})=>{
  const external=[];
  page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith('http://127.0.0.1:8000/'))external.push(r.url());});
  const data=await page.evaluate(async()=>{
    const lib=await loadPdfLib(), doc=await lib.PDFDocument.create();
    doc.addPage([300,400]);return Array.from(await doc.save());
  });
  await page.locator('#pdfInput').setInputFiles({name:'local-test.pdf',mimeType:'application/pdf',buffer:Buffer.from(data)});
  await expect(page.locator('#forward')).toBeEnabled();
  await page.locator('#forward').click();
  await page.locator('#addCheck').click();
  await page.locator('#doc').click();
  await page.locator('#toSave').click();
  await page.locator('#export').click();
  await expect(page.locator('#savePDF')).toBeEnabled();
  const count=await page.locator('#pdfDownloadLink').evaluate(async a=>{
    const lib=await loadPdfLib();return (await lib.PDFDocument.load(await (await fetch(a.href)).arrayBuffer())).getPageCount();
  });
  expect(count).toBe(1);
  expect(external).toEqual([]);
});
test('DS-LOCALPDF-02 cached application imports and exports PDF offline',async({page,context})=>{
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  const data=await page.evaluate(async()=>{
    const lib=await loadPdfLib(), doc=await lib.PDFDocument.create();
    doc.addPage([300,400]);return Array.from(await doc.save());
  });
  await page.locator('#pdfInput').setInputFiles({name:'offline.pdf',mimeType:'application/pdf',buffer:Buffer.from(data)});
  await expect(page.locator('#forward')).toBeEnabled();
  await page.locator('#forward').click();
  await page.locator('#addCheck').click();
  await page.locator('#doc').click();
  await page.locator('#toSave').click();
  await page.locator('#export').click();
  await expect(page.locator('#savePDF')).toBeEnabled();
  await context.setOffline(false);
});

async function offlineReady(page){
 await expect(page.locator('#installState')).toHaveAttribute('data-offline','ready',{timeout:30000});
}
test('DS-OFFLINE-01 cache completeness and packaged SHA256 integrity',async({page})=>{
 await offlineReady(page);
 const result=await page.evaluate(async()=>{
  const c=await caches.open(('digitalis-alairo-scope:'+encodeURIComponent(new URL('./',location.href).pathname)+':v17-rc1'));
  const manifest=await (await c.match('./vendor-integrity.json')).json();
  const mismatches=[];
  for(const [path,hash] of Object.entries(manifest.sha256)){
   const r=await c.match('./'+path);
   if(!r){mismatches.push(path);continue;}
   const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
   if(actual!==hash)mismatches.push(path);
  }
  return {count:Object.keys(manifest.sha256).length,mismatches,packages:manifest.packages.map(p=>p.name+'@'+p.version)};
 });
 expect(result.count).toBeGreaterThan(3);
 expect(result.mismatches).toEqual([]);
 expect(result.packages).toEqual(['pdf-lib@1.17.1','pdfjs-dist@4.10.38']);
});
test('DS-OFFLINE-02 image import, edit, export and reconnect without caching documents',async({page,context})=>{
 await offlineReady(page);
 const keys=()=>page.evaluate(async()=>{const c=await caches.open(('digitalis-alairo-scope:'+encodeURIComponent(new URL('./',location.href).pathname)+':v17-rc1'));return (await c.keys()).map(r=>r.url).sort();});
 const before=await keys();
 await context.setOffline(true);
 await expect(page.locator('#offlineState')).toContainText('Nincs hálózati kapcsolat');
 await page.reload();
 await preparePDF(page);
 const event=page.waitForEvent('download');
 await page.locator('#savePDF').click();
 expect((await event).suggestedFilename()).toMatch(/\.pdf$/);
 expect(await keys()).toEqual(before);
 await context.setOffline(false);
 await expect(page.locator('#offlineState')).toContainText('Hálózati kapcsolat elérhető');
 await expect(page.locator('#savePDF')).toBeEnabled();
});
test('DS-OFFLINE-03 encrypted signature vault persists and unlocks offline',async({page,context})=>{
 await offlineReady(page);
 await context.setOffline(true);
 await addImages(page);
 await page.locator('#newSig').click();
 const b=await page.locator('#sig').boundingBox();
 await page.mouse.move(b.x+b.width*.2,b.y+b.height*.4);
 await page.mouse.down();
 await page.mouse.move(b.x+b.width*.7,b.y+b.height*.6,{steps:8});
 await page.mouse.up();
 await page.locator('#saveSig').click();
 await page.locator('#doc').click();
 await page.locator('details').filter({has:page.locator('#vaultOpen')}).locator('summary').click();
 await page.locator('#vaultOpen').click();
 await page.locator('#vaultPass').fill('Synthetic-pass-123');
 await page.locator('#vaultUnlock').click();
 await expect(page.locator('#vaultBody')).toBeVisible();
 await page.locator('#vaultName').fill('Synthetic offline profile');
 await page.locator('#vaultSaveSig').click();
 await expect(page.locator('#vaultList')).toContainText('Synthetic offline profile');
 const raw=await page.evaluate(()=>localStorage.getItem('digitalis-alairo-vault-v1'));
 expect(raw).not.toContain('Synthetic offline profile');
 expect(raw).not.toContain('Synthetic-pass-123');
 expect(JSON.parse(raw)).toHaveProperty('data');
 await page.reload();
 await addImages(page);
 await page.locator('details').filter({has:page.locator('#vaultOpen')}).locator('summary').click();
 await page.locator('#vaultOpen').click();
 await page.locator('#vaultPass').fill('Wrong-password-123');
 await page.locator('#vaultUnlock').click();
 await expect(page.locator('#vaultStatus')).toContainText('sikertelen');
 await expect(page.locator('#vaultBody')).toBeHidden();
 await page.locator('#vaultPass').fill('Synthetic-pass-123');
 await page.locator('#vaultUnlock').click();
 await expect(page.locator('#vaultList')).toContainText('Synthetic offline profile');
 await page.locator('#vaultList button').first().click();
 await page.locator('#doc').click();
 await expect(page.locator('#undo')).toBeEnabled();
});
test('DS-OFFLINE-04 incomplete cache is not reported ready',async({page})=>{
 await offlineReady(page);
 await page.evaluate(async()=>{const c=await caches.open(('digitalis-alairo-scope:'+encodeURIComponent(new URL('./',location.href).pathname)+':v17-rc1'));await c.delete('./vendor/pdf.worker.mjs');await checkOfflinePackage();});
 await expect(page.locator('#installState')).toHaveAttribute('data-offline','incomplete');
});

test('DS-UPDATE-01 offline update check preserves current document',async({page,context})=>{
 await offlineReady(page);
 await preparePDF(page);
 await context.setOffline(true);
 await page.locator('#checkUpdate').click();
 await expect(page.locator('#updateState')).toHaveAttribute('data-update','offline');
 await expect(page.locator('#savePDF')).toBeEnabled();
 await expect(page.locator('#pdfDownloadLink')).toHaveAttribute('href',/^blob:/);
});
test('DS-UPDATE-02 unchanged version check does not reload or clear data',async({page})=>{
 await offlineReady(page);
 await preparePDF(page);
 await page.evaluate(()=>{window.updateSentinel=123;});
 await page.locator('#checkUpdate').click();
 await expect(page.locator('#updateState')).toHaveAttribute('data-update','current');
 expect(await page.evaluate(()=>window.updateSentinel)).toBe(123);
 await expect(page.locator('#savePDF')).toBeEnabled();
});
test('DS-UPDATE-03 failed worker installation preserves active offline package',async({page,context})=>{
 const fs=require('node:fs'),path='dist/sw.js',original=fs.readFileSync(path,'utf8');
 await offlineReady(page);
 await preparePDF(page);
 try{
  fs.writeFileSync(path,original.replace("v17-rc1","v17-localpdf-broken").replace("fetch('./vendor-assets.json'","fetch('./missing-update-manifest.json'"));
  await page.locator('#checkUpdate').click();
  await expect(page.locator('#updateState')).toHaveAttribute('data-update','failed',{timeout:30000});
  await expect(page.locator('#savePDF')).toBeEnabled();
  await context.setOffline(true);
  await page.reload();
  await offlineReady(page);
 }finally{fs.writeFileSync(path,original);await context.setOffline(false);}
});
test('DS-UPDATE-04 real waiting worker preserves two open sessions until closed',async({page,context})=>{
 const fs=require('node:fs'),sp='dist/sw.js',hp='dist/index.html',original=fs.readFileSync(sp,'utf8'),originalHtml=fs.readFileSync(hp,'utf8');
 await offlineReady(page);
 await preparePDF(page);
 const second=await context.newPage();
 await second.goto('http://127.0.0.1:8000/index.html');
 await offlineReady(second);
 await addImages(second);
 await page.evaluate(()=>localStorage.setItem('ds-update-test','preserved'));
 try{
  fs.writeFileSync(hp,originalHtml.replaceAll('v17-rc1','v17-localpdf-next'));
  fs.writeFileSync(sp,original.replace('v17-rc1','v17-localpdf-next'));
  await page.locator('#checkUpdate').click();
  await expect(page.locator('#updateState')).toHaveAttribute('data-update','waiting',{timeout:30000});
  await expect(page.locator('#savePDF')).toBeEnabled();
  await expect(second.locator('#doc')).toBeVisible();
  expect(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(true);
  await page.close();
  expect(await second.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(true);
  await second.close();
  const next=await context.newPage();
  await next.goto('http://127.0.0.1:8000/index.html');
  await expect.poll(()=>next.evaluate(async()=>!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true);
  await next.reload();
  await offlineReady(next);
  expect(await next.evaluate(()=>localStorage.getItem('ds-update-test'))).toBe('preserved');
  const keys=await next.evaluate(()=>caches.keys());
  expect(keys.some(k=>k.endsWith(':v17-localpdf-next'))).toBe(true);
  expect(keys.some(k=>k.endsWith(':v17-rc1'))).toBe(false);
  await context.setOffline(true);
  await next.reload();
  await offlineReady(next);
 }finally{fs.writeFileSync(sp,original);fs.writeFileSync(hp,originalHtml);await context.setOffline(false);}
});

test('DS-RELEASE-01 release version and offline package agree',async({page})=>{
 await offlineReady(page);
 await expect(page).toHaveTitle(/V1\.7 RC1/);
 await expect(page.locator('h1')).toContainText('V1.7 RC1');
 expect(await page.evaluate(async()=> (await caches.keys()).some(k=>k.endsWith(':v17-rc1')))).toBe(true);
});
test('DS-RELEASE-02 authenticated vault rejects modified ciphertext',async({page})=>{
 const result=await page.evaluate(async()=>{
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const key=await deriveVault('Synthetic-regression-pass',salt);
  const items=[{name:'synthetic',kind:'Aláírás',png:'test'}];
  const a=JSON.parse(await sealVault(key,salt,items)),b=JSON.parse(await sealVault(key,salt,items));
  const bytes=un64(a.data);bytes[0]^=1;a.data=b64(bytes);
  let rejected=false;try{await openVault(key,a);}catch{rejected=true;}
  return {rejected,distinct:a.iv!==b.iv,roundtrip:JSON.stringify(await openVault(key,b))===JSON.stringify(items)};
 });
 expect(result).toEqual({rejected:true,distinct:true,roundtrip:true});
});
test('DS-RELEASE-03 oversized PDF rejected without replacing existing image document',async({page})=>{
 await addImages(page);
 const before=await page.locator('#pages').textContent();
 await page.locator('[data-step="0"]').click();
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#pdfInput').setInputFiles({name:'oversized.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(31*1024*1024)});
 await expect(page.locator('#status')).toContainText('Legfeljebb 30 MB-os PDF');
 await expect(page.locator('#thumbs button')).toHaveCount(1);
 await page.locator('#forward').click();
 await expect(page.locator('#pages')).toHaveText(before);
});
