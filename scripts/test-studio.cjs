// From the project root: source scripts/env.sh && node scripts/test-studio.cjs
// Needs Playwright and its Chromium, or point HEADLESS_SHELL to a local shell.
'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cp=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const runtime=path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node');
const {chromium}=require(require.resolve('playwright',{paths:[__dirname,runtime]}));
const work=path.resolve('.work');
const artifact=name=>path.join(work,'studio-qa-'+name);
const fixture=path.join(work,'studio-response.txt');

function headlessShell(){
 if(process.env.HEADLESS_SHELL)return process.env.HEADLESS_SHELL;
 const cache=path.join(os.homedir(),'Library/Caches/ms-playwright');
 if(process.platform==='darwin'&&fs.existsSync(cache)){
  const cpu=process.arch==='arm64'?'arm64':'x64';
  return fs.readdirSync(cache).sort().reverse().filter(n=>/^chromium_headless_shell-\d+$/.test(n))
   .map(n=>path.join(cache,n,'chrome-headless-shell-mac-'+cpu,'chrome-headless-shell')).find(p=>fs.existsSync(p));
 }
}

// Compare rendering in the real display canvas, not just editor contents.
function changedFrame(last){
 const error=document.querySelector('#skMessage.skError');
 if(error)throw Error(error.textContent);
 const canvas=document.querySelector('canvas');
 if(!canvas||canvas.hidden)return false;
 const sample=document.createElement('canvas');
 sample.width=60;sample.height=34;
 const ctx=sample.getContext('2d');
 ctx.drawImage(canvas,0,0,60,34);
 const pixels=ctx.getImageData(0,0,60,34).data;
 let lit=false,hash=0;
 for(let i=0;i<pixels.length;i++){
  if(i%4!==3&&pixels[i])lit=true;
  hash=(Math.imul(hash,31)+pixels[i])|0;
 }
 return lit&&hash!==last?hash:false;
}
async function frame(page,last=null){
 return (await page.waitForFunction(changedFrame,last)).jsonValue();
}
async function verifyRecording(context,file){
 const player=await context.newPage();
 await player.setContent('<input type="file"><video muted playsinline></video>');
 await player.locator('input').setInputFiles(file);
 const metadata=await player.evaluate(async()=>{
  const v=document.querySelector('video');
  v.src=URL.createObjectURL(document.querySelector('input').files[0]);
  await v.play();
  return [v.videoWidth,v.videoHeight,v.captureStream().getAudioTracks().length];
 });
 assert.deepEqual(metadata,[960,540,0]);
 await player.waitForFunction(()=>document.querySelector('video').currentTime>0.5);
 await player.close();
}

// Synthetic documents stay in memory. No real paper, account or model is used.
function mockFilm(){
 const article={
  Category:'自然',Title:'河岸浅滩的潮汐变化',URL:'https://arxiv.org/abs/2001.00001',
  Source:'测试文献库',Tags:[],Date:Date.now(),
  Summary:'本文记录河岸浅滩不同时间的水位变化。观测员每天沿着相同的河段行走，对比水面与标尺的相对位置，并记录当天的天气。该记录只描述当地的季节变化。'
 };
 const scenes=[
  {label:'问题',heading:'林间的水分变化',script:'这份观察记录想了解，林地里那些被树冠遮挡的区域，土壤水分怎样变化。'},
  {label:'做法',heading:'在不同样地重复观察',script:'观察员在每天相同的时刻检查林间空地和树荫下的土壤，同时记下当天的天气。'},
  {label:'边界',heading:'只代表当地样地',script:'这份材料只描述所选样地的变化，没有给出其他林地的结果，也没有验证变化的原因。'}
 ].map(row=>({...row,source:1}));
 const marker='林间水分观察手记',text=marker+'。'+scenes.map(s=>s.script).join('\n\n');
 return {article,scenes,text,marker,consent:false,calls:[]};
}
async function verifyFilm(page,film,shot){
 const {article,scenes,text,marker,calls}=film;
 const el=selector=>page.locator(selector);
 const source=el('#filmText'),scripts=el('.filmScript');
 const edited='手动修改示例，仅根据本次观察说明所选样地的情况。';
 const assertPrivate=async()=>{
  const state=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));
  for(const value of [marker,'生态记录.md',edited,scenes[0].heading]){
   assert.ok(!state.includes(value),'imported document or scene was stored in the browser')
  }
 };
 await el('#side [data-id=papers]').click();
 await el('.focusOpen').filter({hasText:article.Title}).click();
 await el('#modal [data-act=paperFilm][data-id=current]').click();
 await source.waitFor({state:'attached'});
 assert.ok((await source.inputValue()).includes(article.Summary),'selected paper was not imported');
 assert.equal(calls.length,0);
 await el('#filmExpand').click();
 await page.waitForFunction(()=>document.querySelector('#filmText')?.value.startsWith('正文样本'));
 assert.ok(await el('#filmExpand').isHidden());
 await el('#filmFile').setInputFiles({name:'long.md',mimeType:'text/markdown',buffer:Buffer.from('开头条件。'+'静态描述。'.repeat(5800)+'尾部局限。')});
 await page.waitForFunction(()=>document.querySelector('#filmText')?.value.endsWith('尾部局限。'));
 const excerpt=await source.inputValue();
 assert.ok(excerpt.startsWith('开头条件。')&&excerpt.length<=12000&&excerpt.includes('[…]'));
 const long=Array.from({length:58},(_,j)=>'第'+(j+1)+'组观测：在河岸测量每个标记处的水深，使用同一方法取样，数据由独立人员整理并在图中逐项比较。').join('')+'结果表明，水位的差距逐步缩小。局限在于本次观测只覆盖雨季。';
 await source.fill(long);
 await el('#filmExtract').click();
 const nAuto=await scripts.count();
 assert.ok(nAuto>5&&nAuto<=60,'durations should grow with material');
 assert.ok(Number(await el('#filmTimeline').getAttribute('max'))>120,'long document still limited to two minutes');
 assert.ok((await scripts.allTextContents()).some(l=>l.includes('只覆盖雨季')),'lost late limitations');
 await el('[data-depth=brief]').click();
 const brief=await scripts.count();assert.ok(brief<nAuto);
 await el('[data-depth=deep]').click();
 const deep=await scripts.count();assert.ok(deep>nAuto);
 await el('#filmTimeline').focus();await page.keyboard.press('End');
 assert.equal(await el('#skPause').textContent(),'重播');
 await el('[data-insert="0"]').click();
 assert.equal(await scripts.count(),deep+1);
 await el('[data-remove="1"]').click();
 assert.equal(await scripts.count(),deep);
 await el('[data-depth=auto]').click();
 assert.equal(await scripts.count(),deep,'depth change silently discarded edits');
 await el('#filmGenerate').click();
 await el('[data-depth=brief]').click();
 assert.ok(await el('#filmConfirm').isHidden(),'changing depth did not invalidate consent');
 await el('[data-depth=auto]').click();
 assert.equal(calls.length,0);
 console.log('PASS adaptive scenes, brief / auto / deep:',brief,nAuto,deep);
 await el('[data-sk=game]').click();
 await el('[data-sk=film]').click();
 await el('#filmFile').setInputFiles({name:'first.txt',mimeType:'text/plain',buffer:Buffer.from('这是一次临时导入。下一次会换成其他材料。')});
 await page.waitForFunction(()=>document.querySelector('#filmText')?.value.startsWith('这是一次临时导入'));
 await el('#filmGenerate').click();
 await el('#filmBack').click();
 assert.ok(await el('#filmConfirm').isHidden());
 assert.equal(calls.length,0,'cancelled review sent the first draft');
 await el('#filmFile').setInputFiles({name:'生态记录.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
 await page.waitForFunction(term=>document.querySelector('#filmText')?.value.includes(term),marker);
 assert.ok(!(await source.inputValue()).includes(article.Summary),'old paper content leaked into the new script');
 await el('#filmExtract').click();
 await scripts.first().waitFor();
 assert.ok((await scripts.first().inputValue()).trim(),'local extraction returned no editable script');
 await scripts.first().fill(edited);
 await scripts.first().blur();
 assert.equal(await scripts.first().inputValue(),edited);
 await assertPrivate();
 assert.equal(calls.length,0,'local editing contacted a model');
 await el('#filmGenerate').click();
 await el('#filmConfirm').waitFor();
 assert.equal(calls.length,0,'preview sent the document without confirmation');
 film.consent=true;
 await el('#filmConfirm').click();
 await page.waitForFunction(expected=>document.querySelector('.filmScript')?.value===expected,scenes[0].script);
 film.consent=false;
 assert.equal(await scripts.count(),scenes.length);
 assert.equal(calls.length,1,'expected exactly one confirmed film request');
 const data=JSON.parse(calls[0].context);
 assert.equal(data.depth,'auto');
 assert.ok(data.suggestedScenes[0]>0&&data.suggestedScenes[0]<nAuto);
 assert.equal(data.sources.length,1);
 assert.equal(data.sources[0].text,text);
 assert.ok(!calls[0].context.includes('生态记录.md')&&!calls[0].context.includes(article.Summary),'model request included filename or unrelated material');
 await assertPrivate();
 const first=await frame(page);
 await el('.sceneSteps button').nth(1).click();
 await frame(page,first);
 await el('.sceneSteps button').first().click();
 await el('#scroll').evaluate(node=>{node.scrollTop=0});
 await el('#toast.show').waitFor({state:'detached'});
 await el('#toast').evaluate(node=>Promise.all(node.getAnimations().map(a=>a.finished)));
 await shot('film');
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});
  assert.ok(await page.evaluate(()=>document.querySelector('#scroll').scrollWidth<=innerWidth),'film overflow at '+width);
 }
 await shot('film-mobile');
 await page.setViewportSize({width:1360,height:860});
 const [dl]=await Promise.all([page.waitForEvent('download',{timeout:90000}),el('#filmExport').click()]);
 const ext=path.extname(dl.suggestedFilename());
 assert.match(ext,/^\.(webm|mp4)$/);
 const file=artifact('film'+ext);
 await dl.saveAs(file);
 await verifyRecording(page.context(),file);
 await assertPrivate();
 await page.reload();
 await el('#side [data-id=studio]').click();
 await el('[data-sk=film]').click();
 await source.waitFor({state:'attached'});
 assert.ok(!(await source.inputValue()).includes(marker),'private upload survived page reload');
 assert.equal(calls.length,1);
 console.log('PASS paper detail, local import and draft, edits, explicit model confirmation, private storage and silent movie',ext);
}

// Neither the test server nor the browser may contact a video service.
// Hold creation open until the UI proves it has locked the submit button.
function mockVideo(){
 const calls=[],keys={seedance:'fictional-seed-credential',minimax:'fictional-mini-credential'};
 const result='https://studio.invalid/test.mp4?signature=only-in-memory';
 let release;
 const hold=new Promise(resolve=>{release=resolve});
 async function serve(route){
  const request=route.request().postDataJSON();
  calls.push(request);
  const {action,provider,id}=request;
  if(action==='create'){
   await hold;
   return route.fulfill({json:{status:'queued',id:'qa-'+provider+'-00000000000001'}});
  }
  return route.fulfill({json:{id,status:'succeeded',url:result}});
 }
 return {calls,keys,result,release,serve};
}

async function verifyCloud(page,mock,shot){
 const {calls,keys,result}=mock;
 const el=selector=>page.locator(selector);
 const job=provider=>el('.vcJob').filter({hasText:'qa-'+provider+'-'});
 const review=()=>el('#vcReview').click();
 await el('[data-sk=cloud]').click();
 await el('#vcIdea').click();
 await review();
 assert.match(await el('#vcMsg').textContent(),/API Key/);
 assert.ok(await el('#vcConfirm').isHidden());
 await el('#vcKey').fill(keys.seedance);
 await review();
 assert.match(await el('#vcConfirm').innerText(),/付费/);
 await el('#vcBack').click();
 await review();
 assert.equal(calls.length,0,'review must not create a paid job');
 try{
  await Promise.all([
   page.waitForRequest('**/control/video'),
   el('#vcSend').evaluate(b=>{b.click();b.click()})
  ]);
  assert.ok(await el('#vcSend').isDisabled());
  assert.ok(await el('#vcReview').isDisabled());
 }finally{mock.release()}
 await job('seedance').waitFor();
 assert.equal(calls.length,1,'only one request on double click');
 assert.equal(calls[0].confirmed,true);
 assert.equal(calls[0].action,'create');
 assert.equal(calls[0].key,keys.seedance);
 assert.equal(calls[0].prompt,await el('#vcPrompt').inputValue());
 await el('#vcProvider').selectOption('minimax');
 assert.equal(await el('#vcKey').inputValue(),'');
 await el('#vcSecs').selectOption('10');
 await review();
 assert.ok(await el('#vcConfirm').isHidden(),'each provider needs its own key');
 await el('#vcKey').fill(keys.minimax);
 await review();
 assert.match(await el('#vcConfirm').innerText(),/MiniMax.*10 秒/);
 assert.equal(calls.length,1);
 await el('#vcSend').click();
 await job('minimax').waitFor();
 assert.equal(calls[1].provider,'minimax');
 assert.equal(calls[1].key,keys.minimax);
 assert.equal(calls[1].seconds,10);
 assert.equal(calls[1].confirmed,true);

 // Query the earlier job while a different provider is selected.
 await job('seedance').locator('[data-query]').click();
 const open=job('seedance').locator('[data-result]');
 await open.waitFor();
 assert.equal(calls.length,3);
 assert.equal(calls[2].action,'query');
 assert.equal(calls[2].confirmed,false);
 assert.equal(calls[2].prompt,'');
 assert.equal(calls[2].provider,'seedance');
 assert.equal(calls[2].key,keys.seedance);
 assert.ok(calls[2].id.startsWith('qa-seedance-'));
 await page.evaluate(()=>{window.open=url=>{window.qaOpened=url}});
 await open.click();
 assert.equal(await page.evaluate(()=>window.qaOpened),result);
 const secrets=[keys.seedance,keys.minimax,result];
 assert.ok(await page.evaluate(values=>{
  const storage=JSON.stringify([localStorage,sessionStorage]);
  return values.every(secret=>!storage.includes(secret));
 },secrets),'keys or download URL persisted in browser storage');
 await el('#toast.show').waitFor({state:'detached'});
 await el('#toast').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
 await shot('cloud');
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});
  assert.ok(await page.evaluate(()=>document.querySelector('#scroll').scrollWidth<=innerWidth),'cloud overflow at '+width);
 }
 await shot('cloud-mobile');

 // Job IDs remain after refresh, while temporary credentials and links expire.
 await page.reload();
 await el('#bottom [data-id=menu]').click();
 await el('#modal [data-id=studio]').click();
 await el('[data-sk=cloud]').click();
 assert.equal(await el('.vcJob').count(),2);
 assert.equal(await el('[data-result]').count(),0);
 await review();
 assert.match(await el('#vcMsg').textContent(),/API Key/);
 assert.equal(calls.length,3);
 await el('#vcKey').fill(keys.seedance);
 await el('.skCloud summary').click();
 await el('#vcID').fill('qa-restored-task');
 await el('#vcRecover').click();
 await el('.vcJob').filter({hasText:'qa-restored-task'}).locator('[data-result]').waitFor();
 assert.equal(calls.length,4);
 assert.equal(calls[3].action,'query');
 assert.equal(calls[3].confirmed,false);
 console.log('PASS simulated cloud consent, duplicate prevention, provider switching, status, volatile keys and links, mobile layout');
}

async function exercise(context,url){
 const errors=[],requests=[],video=mockVideo(),film=mockFilm();
 context.on('page',tab=>tab.on('pageerror',err=>errors.push(err.message)));
 // The test origin has no actual session. Only fixture responses are used.
 await context.addInitScript(()=>{
  if(location.protocol==='http:'&&window===window.top){
   sessionStorage.setItem('zhiyu-key','ui-fixture');
   localStorage.setItem('zy.shown',JSON.stringify(new Date().toLocaleDateString('sv-SE')));
  }
 });
 await context.route(/^https?:/,route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==url||u.pathname.startsWith('/feed/')){
   errors.push('unexpected external or feed request');
   return route.abort();
  }
  if(req.url().includes(encodeURIComponent(film.marker))||
     (req.postData()||'').includes(film.marker)&&(!film.consent||u.pathname!=='/control/analysis')){
   errors.push('document outside confirmed model request');
   return route.abort();
  }
  if(u.pathname==='/control/article'){
   assert.equal(u.search,'?id=2001.00001');
   return route.fulfill({json:{text:'正文样本。先观察同一条河的不同位置。实验中测量水位。结果显示水位发生变化。局限是没有完整的全年资料。',sections:3,truncated:true}})
  }
  if(u.pathname==='/control/video')return video.serve(route);
  if(u.pathname==='/board/papers')return route.fulfill({json:{AsOf:Date.now(),Items:[film.article]}});
  if(u.pathname==='/control/status')return route.fulfill({json:{codex:true,apps:[],address:'',watchConfigured:false}});
  if(u.pathname.startsWith('/control/watch/')){errors.push('unconfigured watch request');return route.abort()}
  if(u.pathname==='/control/analysis'){
   const data=req.postDataJSON();
   if(data.kind==='film'){
    film.calls.push(data);
    if(!film.consent){errors.push('unconfirmed film request');return route.abort()}
    return route.fulfill({json:{text:JSON.stringify({scenes:film.scenes})}});
   }
   requests.push(data);
   const text=fs.existsSync(fixture)?fs.readFileSync(fixture,'utf8'):'';
   return route.fulfill({json:{text}});
  }
  return route.continue();
 });
 const page=await context.newPage();
 const el=selector=>page.locator(selector);
 const click=op=>el('[data-sk="'+op+'"]').click();
 const shot=name=>page.screenshot({path:artifact(name+'.png')});
 async function download(op,extension){
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:20000}),click(op)]);
  const ext=path.extname(dl.suggestedFilename());
  assert.match(ext,extension);
  const file=artifact('download'+ext);
  await dl.saveAs(file);
  assert.ok(fs.statSync(file).size>1000,'empty download');
  return file;
 }
 async function edit(source){
  await click('edit');
  await el('#skCode').fill(source);
  await click('edit');
 }
 try{
  await page.goto(url);
  if(process.env.TEST_FILM){
   await verifyFilm(page,film,shot);
   assert.deepEqual(errors,[]);
   return
  }
  await el('#side [data-id="studio"]').click();
  const home=await frame(page);
  assert.equal(await el('#skTitle').textContent(),'小橘摘星记');
  assert.ok(await el('iframe[sandbox="allow-scripts"]').evaluate(f=>!f.contentDocument));
  await shot('game');
  await el('#studio canvas').click();
  await frame(page,home);
  await click('pause');
  assert.match(await el('#skPause').textContent(),/继续/);
  await click('reset');
  await page.waitForFunction(()=>document.querySelector('#skPause').textContent.includes('暂停'));
  console.log('PASS game, pointer input, pause and restart');

  const html=await download('export',/^\.html$/);
  const offline=await context.newPage();
  await offline.goto(pathToFileURL(html).href);
  const titleFrame=await frame(offline);
  // A short tap between two frames must still reach the worker.
  await offline.locator('canvas').press('Space');
  await frame(offline,titleFrame);
  await offline.screenshot({path:artifact('standalone.png')});
  await offline.close();
  console.log('PASS exported game in file://, keyboard input');

  await edit('function frame(ctx){ctx.fillStyle="#33bb77";ctx.fillRect(0,0,960,540)}');
  await page.waitForFunction(()=>document.querySelector('#studio canvas').getContext('2d').getImageData(20,20,1,1).data[1]===187);
  await edit('function frame(){throw Error("isolated-frame-error")}');
  await el('#skMessage.skError').filter({hasText:'isolated-frame-error'}).waitFor();
  assert.equal(await el('iframe[title="隔离画布"]').count(),0);
  await edit('function frame(){while(true){}}');
  await el('#skMessage.skError').filter({hasText:'超时'}).waitFor();
  await click('example');
  await frame(page);
  assert.equal(await el('#skTitle').textContent(),'小橘摘星记');
  console.log('PASS editor, worker failure, timeout and recovery');

  await click('video');
  const first=await frame(page);
  await frame(page,first);
  assert.equal(await el('#skTitle').textContent(),'极光之湖');
  await shot('video');
  const js=await download('source',/^\.js$/);
  assert.equal(fs.readFileSync(js,'utf8'),await el('#skCode').inputValue());
  await el('#skLength').selectOption('2');
  await click('export');
  await click('cancel');
  await el('#skMessage').filter({hasText:'已取消'}).waitFor();
  const movie=await download('export',/^\.(webm|mp4)$/);
  await verifyRecording(context,movie);
  console.log('PASS animation, JS download, cancel, recorded and decoded',path.extname(movie),fs.statSync(movie).size,'bytes');

  if(fs.existsSync(fixture)){
   await el('#skLength').selectOption('3');
   await el('#skPrompt').fill('深蓝星空中的月亮');
   await click('generate');
   await el('#skTitle').filter({hasText:'我的短动画'}).waitFor();
   assert.equal(requests.length,1);
   assert.equal(requests[0].kind,'studio');
   const sent=JSON.parse(requests[0].context);
   assert.equal(sent.kind,'video');
   assert.equal(sent.seconds,3);
   assert.equal(sent.source,'');
   await frame(page,await frame(page));
   await el('#skClock').filter({hasText:'0:01'}).waitFor();
   await shot('generated');
   await click('undo');
   assert.equal(await el('#skTitle').textContent(),'极光之湖');
   console.log('PASS saved model response through isolated preview and undo');
  }
  await verifyFilm(page,film,shot);
  await verifyCloud(page,video,shot);
  await click('game');
  await frame(page);
  await page.setViewportSize({width:390,height:844});
  await shot('mobile');
  assert.ok(await page.evaluate(()=>document.querySelector('#scroll').scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('PASS mobile width, no application errors or external requests');
 }catch(e){
  await shot('failed').catch(()=>{});
  console.error('Studio status:',await el('#skMessage,#vcMsg').textContent({timeout:500}).catch(()=>'not mounted'));
  if(errors.length)console.error(errors.slice(0,3));
  throw e;
 }
}
async function main(){
 fs.mkdirSync(work,{recursive:true});
 const tmp=fs.mkdtempSync(path.join(work,'studio-browser-'));
 const exe=path.join(tmp,process.platform==='win32'?'test.exe':'test');
 let browser,child,exit;
 try{
  cp.execFileSync('go',['test','-c','-o',exe,'.'],{stdio:'inherit'});
  child=cp.spawn(exe,['-test.run=^TestStudioBrowserServer$'],{
   cwd:tmp,env:{STUDIO_BROWSER_TEST:'1',HOME:tmp},stdio:['pipe','pipe','inherit']
  });
  exit=once(child,'exit');
  const lines=createInterface({input:child.stdout});
  const [url]=await Promise.race([once(lines,'line'),exit]);
  assert.match(url||'',/^http:\/\/127\.0\.0\.1:\d+$/,'test server did not start');
  browser=await chromium.launch({headless:true,executablePath:headlessShell(),
   args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1360,height:860}});
  context.setDefaultTimeout(8500);
  await exercise(context,url);
 }finally{
  child?.stdin.end();
  await browser?.close();
  if(exit)await exit;
  fs.rmSync(tmp,{force:true,recursive:true});
 }
}
main().catch(err=>{console.error(err);process.exitCode=1});
