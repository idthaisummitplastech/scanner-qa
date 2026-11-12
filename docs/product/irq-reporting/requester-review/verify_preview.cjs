/* Run using the existing bundled Playwright; no package installation needed. */
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const os = require('node:os');
const runtime = process.env.CODEX_PRIMARY_RUNTIME || path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies');
const bundledRequire = createRequire(path.join(runtime,'node/package.json'));
const { chromium } = bundledRequire('playwright');
const root = path.resolve(__dirname,'../mockups');
const scratch = path.resolve(__dirname,'../../../../tmp/irq-requester-review');
const assets = path.join(__dirname,'pdf/assets');
fs.mkdirSync(assets,{recursive:true});
fs.mkdirSync(scratch,{recursive:true});
const pages=['index.html','dashboard-irq.html','form-inspeksi.html','riwayat-inspeksi.html','manajemen-role.html','manajemen-user.html'];
const names=['guide','dashboard','form','riwayat','role','accounts'];
const assert = (condition,message) => {if(!condition) throw Error(message);};
async function run(){
 const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const results={date:'2026-11-09',pages:[],errors:[],externalRequests:[]};
 const context=await browser.newContext({viewport:{width:1440,height:1050}});
 const page=await context.newPage();
 page.on('pageerror',e=>results.errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))results.externalRequests.push(r.url())});
 for(const [index,file] of pages.entries()){
  const url=pathToFileURL(path.join(root,file)).href;
  await page.goto(url+'?lang=en');
  await page.waitForFunction(()=>window.IRQ_PREVIEW_LOCALES && document.documentElement.lang==='en');
  const keys=await page.evaluate(()=>Array.from(document.querySelectorAll('[data-i18n], [data-i18n-aria]')).map(e=>e.dataset.i18n||e.dataset.i18nAria));
  const en=JSON.parse(fs.readFileSync(path.join(root,'locales/en.json'),'utf8'));
  const id=JSON.parse(fs.readFileSync(path.join(root,'locales/id.json'),'utf8'));
  assert(JSON.stringify(Object.keys(en).sort())===JSON.stringify(Object.keys(id).sort()),'Locale key parity');
  assert(keys.every(k=>typeof en[k]==='string'&&typeof id[k]==='string'),file+' missing translations');
  for(const width of [1440,768,390]){
   await page.setViewportSize({width,height:1050});
   for(const locale of ['en','id']){
    await page.locator('#language').selectOption(locale);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    assert(!overflow,`${file} ${width} ${locale}: document overflow`);
    const controls=await page.locator('button').evaluateAll(nodes=>nodes.every(e=>e.type==='button'&&e.disabled));
    assert(controls,file+' live business control found');
    await page.screenshot({path:path.join(scratch,`${names[index]}-${width}-${locale}.png`),fullPage:true});
   }
  }
  await page.setViewportSize({width:1440,height:1050});
  await page.locator('#language').selectOption('en');
  await page.screenshot({path:path.join(assets,`mockup-${names[index]}.en.png`)});
  await page.locator('#language').selectOption('id');
  await page.screenshot({path:path.join(assets,`mockup-${names[index]}.png`)});
  results.pages.push({file,locales:['en','id'],widths:[1440,768,390],overflow:false,missingKeys:0});
 }
 await page.goto(pathToFileURL(path.join(root,'form-inspeksi.html')).href+'?lang=en');
 const firstNumber=page.locator('input[type=number]').first();
 await firstNumber.fill('17');
 const originalHandle=await firstNumber.elementHandle();
 const count=await page.locator('input').count();
 for(let i=0;i<10;i++) await page.locator('#language').selectOption(i%2?'en':'id');
 assert(await firstNumber.inputValue()==='17','Locale switch lost form value');
 assert(await page.locator('input').count()===count,'Locale switch duplicated controls');
 assert(await originalHandle.evaluate(el=>el===document.querySelector('input[type=number]')),'Control identity changed');
 await page.locator('#language').selectOption('id');
 await page.reload();
 // Explicit query wins on this test URL; check saved preference on a clean URL instead.
 await page.goto(pathToFileURL(path.join(root,'form-inspeksi.html')).href);
 assert(await page.locator('html').getAttribute('lang')==='id','Saved locale not restored');
 await page.locator('nav a[href*="riwayat"]').click();
 assert(await page.locator('html').getAttribute('lang')==='id','Navigation lost locale');
 const fresh=await browser.newContext();
 const clean=await fresh.newPage();
 await clean.goto(pathToFileURL(path.join(root,'index.html')).href);
 assert(await clean.locator('html').getAttribute('lang')==='en','First use must be English');
 await fresh.close();
 const blocked=await browser.newContext();
 await blocked.addInitScript(()=>{Storage.prototype.getItem=function(){throw new Error('blocked')};Storage.prototype.setItem=function(){throw new Error('blocked')}});
 const fallback=await blocked.newPage();
 const blockedErrors=[];fallback.on('pageerror',e=>blockedErrors.push(e.message));
 await fallback.goto(pathToFileURL(path.join(root,'form-inspeksi.html')).href);
 await fallback.locator('#language').selectOption('id');
 assert(await fallback.locator('html').getAttribute('lang')==='id'&&blockedErrors.length===0,'Unavailable storage failed');
 await blocked.close();
 // Keyboard reaches the visible language selector and skip link.
 await page.goto(pathToFileURL(path.join(root,'index.html')).href+'?lang=en');
 await page.keyboard.press('Tab');
 assert(await page.locator('.skip-link').evaluate(e=>e===document.activeElement),'Keyboard skip link');
 assert(results.errors.length===0,'Browser errors: '+results.errors.join(','));
 assert(results.externalRequests.length===0,'Unexpected external request');
 results.localeChecks={keyParity:true,defaultEnglish:true,tenSwitchesPreserveValues:true,stableControlIdentity:true,noDuplicateControls:true,reloadPersistence:true,navigationPersistence:true,storageFailureHandled:true,keyboardSkipLink:true};
 fs.writeFileSync(path.join(__dirname,'preview-verification.json'),JSON.stringify(results,null,2)+'\n');
 await browser.close();
 console.log(JSON.stringify(results));
}
run().catch(error=>{console.error(error);process.exitCode=1});
