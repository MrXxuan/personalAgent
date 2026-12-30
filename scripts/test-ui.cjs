// Run the frontend against deterministic data and a disposable rendering profile.
const fs=require('node:fs'),path=require('node:path')
const cp=require('node:child_process'),{pathToFileURL}=require('node:url')
// All data is synthetic, including the response to a device-specific paper query.
function installFixtures(){
 localStorage.clear();
 window.offline=false;
 window.paperRequests=[];
 const fixtures=[{ID:'ithome',Name:'测试科技报'},{ID:'global',Name:'测试国际报'}];
 const boards={
  jobs:[
   {Category:'编辑',Title:'图书编辑实习生',Stage:'实习',Tags:['校对','写作'],City:'北城'},
   {Category:'策划',Title:'活动策划',Stage:'社招',Tags:['预算','写作'],City:'南城'},
   {Category:'编辑',Title:'新闻编辑',Stage:'校招',Tags:['排版','写作'],City:'北城'}
  ],
  papers:[
   {Category:'自然',Title:'海岸带潮汐记录'},
   {Category:'人文',Title:'图书馆与社区阅读'},
   {Category:'自然',Title:'季节性迁徙观察'}
  ],
  games:[{Category:'热门游戏',Title:'彩虹快递'},{Category:'新发售',Title:'方块拼图'}],
  anime:[{Category:'热门番剧',Title:'林间来信'},{Category:'新番',Title:'海边的一天'},{Category:'国创',Title:'故乡的风'}]
 };
 const ok=value=>({ok:true,json:()=>value});
 window.fetch=async(url,options={})=>{
  if(url.startsWith('board/')){
   const k=url.slice(6).split('?')[0];
   let rows=boards[k];
   if(k==='papers'&&options.method==='POST'){
    window.paperRequests.push(options);
    rows=JSON.parse(options.body).topics.map(t=>({Category:t.label,Title:t.label+' · 检索样本'}))
   }
   return ok({AsOf:Date.now(),Note:'虚构测试数据',Items:rows.map((row,i)=>({
    Source:'测试来源',Summary:row.Title+'的示例摘要。',Date:Date.now()-3600000*(i+1),
    URL:'https://example.org/'+k+'/'+i,Tags:[],...row
   }))})
  }
  if(url==='sources')return ok(fixtures);
  if(url==='control/status')return ok({watchConfigured:false,apps:[],address:''});
  if(offline||!url.startsWith('feed/'))return {ok:false};
  const s=url.split('/')[1];
  return ok({Fetched:Date.now(),Items:Array.from({length:12},(_,j)=>({
   Source:s,Title:(s==='ithome'?'前沿技术资讯':'最新国际动态')+(j+1)+' · 测试数据',
   Summary:'测试摘要。',Topic:s==='ithome'?(j%2?'ai':'tech'):'global',
   URL:'https://example.org/'+s+j,Date:Date.now()-3600000*(j+1)
  }))})
 }
}
async function testInterests(test){
 const select=(name,value)=>$('#prefs [name="'+name+'"][value="'+value+'"]');
 const submit=async()=>{
  $('#prefs').requestSubmit();
  await new Promise(r=>setTimeout(r,5))
 };
 const queries=()=>Array.from(document.querySelectorAll('[name=researchQuery]'));
 const labels=()=>Array.from(document.querySelectorAll('[name=researchLabel]'));
 const add=()=>$('[data-research=add]').click();
 test(!researchTopics().length&&!prefs.jobTerms.length&&!prefs.keywords.length&&!prefs.follows.length,'no default personal interests');
 test(!paperRequests.length&&subjects('papers').length===2,'general feed without custom search');
 const original=todaysReport();
 test(Object.keys(sectionNames).every(k=>original.entries.some(a=>a.k===k)),'default daily sections');
 nav('papers');await act('editInterests','papers');
 test(!queries()[0].value&&$('#paperInterests').scrollWidth<=$('#paperInterests').clientWidth,'empty paper settings fit');
 for(const el of document.querySelectorAll('[name=digestSection]'))el.checked=false;
 await submit();
 test(modal.open&&!$('#reminderError').hidden&&!paperRequests.length,'empty daily selection rejected');
 select('digestSection','papers').click();select('digestSection','jobs').click();
 select('follow','global').click();
 const form=$('#prefs').elements;
 form.keywords.value='海岸、海岸,花园';form.jobTerms.value='校对';form.stage.value='实习';form.city.value='北城';
 labels()[0].value='海岸研究';queries()[0].value='https://example.org/private';
 await submit();
 test(modal.open&&!$('#reminderError').hidden&&!paperRequests.length,'invalid query rejected');
 queries()[0].value='coastal erosion';add();
 labels()[1].value='古代文献';queries()[1].value='Coastal Erosion';
 await submit();
 test(modal.open&&!$('#reminderError').hidden&&!paperRequests.length,'duplicate query rejected');
 queries()[1].value='ancient texts';
 for(let i=0;i<5;i++)add();
 test(queries().length===6&&$('[data-research=add]').disabled,'six directions limit');
 Array.from(document.querySelectorAll('[data-research=remove]')).slice(2).forEach(e=>e.click());
 test(queries().length===2&&!$('[data-research=add]').disabled,'direction removal unlocks add');
 await submit();
 const p=read('prefs',{});
 test(!modal.open&&p.follows.join()==='global'&&p.keywords.join()==='海岸,花园','preferences persist and deduplicate');
 test(p.research.length===2&&p.jobTerms[0]==='校对'&&p.digestSections.join()==='papers,jobs','saved research and daily sections');
 const query=paperRequests[0],data=JSON.parse(query.body);
 test(paperRequests.length===1&&query.headers['Content-Type']==='application/json'&&/^[a-f0-9]{32}$/.test(query.headers['X-Paper-Client']),'scoped paper request');
 test(JSON.stringify(data)===JSON.stringify({topics:p.research}),'paper request contains only chosen topics');
 test(subjects('papers').join()==='海岸研究,古代文献'&&$('.paperTags').textContent.includes('古代文献'),'fresh categories after search');
 const r=todaysReport();
 test(r!==original&&r.entries.length===3&&r.entries.every(a=>inBrief(a.k))&&r.entries.find(a=>a.k==='jobs').title==='图书编辑实习生','filtered daily edition');
 test(r.skillsLine.includes('校对')&&!r.skillsLine.includes('预算')&&!r.boardDates.some(line=>line.includes('游戏')),'filtered job statistics and sources');
 showDigest();
 test($('.reportSources [data-group=papers]')&&!$('.reportSources [data-group=news]'),'visible daily sections');closeModal();
 await act('issue','papers');
 test($('.issue').textContent.includes('古代文献 · 检索样本')&&!$('.issue').textContent.includes('海岸带潮汐记录'),'live topical issue');
 closeModal();await buddyAction('send','推荐古代文献论文');
 test(responseText.includes('古代文献 · 检索样本'),'recommend a custom direction');
 openSettings('#paperInterests');
 test(queries()[0].value==='coastal erosion'&&labels()[1].value==='古代文献','reopen saved directions');
 document.querySelectorAll('[data-research=remove]').forEach(e=>e.click());
 await submit();
 test(!researchTopics().length&&paperRequests.length===1&&subjects('papers').includes('自然'),'clearing directions returns to general feed');
 clearTimeout(toastTimer);$('#toast').className='';
 openSettings('#myInterests')
}
// This test profile fakes only the Mac message bridge. No speakers or model run.
function installVoiceMock(){
 sessionStorage.setItem('zhiyu-key','offline-fixture');
 const m=window.voiceMock={available:true,loaded:false,spoken:[],unloads:0,reminders:[],raises:0}
 window.webkit={messageHandlers:{desktop:{postMessage:async msg=>{
  switch(msg.op){
   case 'list':return {name:'测试',apps:[]}
   case 'pet':return {enabled:true,size:112}
   case 'notice':m.reminders.push(msg);if(m.failNotice)throw Error('无法设置 Mac 提醒');return true
   case 'raise':m.raises++;return true
   case 'voices':return [{id:'old-mac',lang:'zh-CN',name:'原来的音色'}]
   case 'qwenStatus':return {available:m.available,loaded:m.loaded,idleSeconds:60}
   case 'qwenUnload':m.unloads++;m.loaded=false;return true
   case 'speak':
    m.spoken.push(msg);
    if(msg.voice.startsWith('qwen:')){m.loaded=true;receiveVoice({type:'preparing',text:'本机合成中'})}
    else receiveVoice({type:'speaking'});
    return true
   case 'stopSpeech':receiveVoice({type:'idle'});return true
   default:return true
  }
 }}}}
}
// Freeze the local clock before startup so the default 11:00 job cannot race the tests.
function installReminderClock(){
 const Clock=Date,now=window.reminderClock=new Clock(2000,11,30,9);
 window.Date=class extends Clock{
  constructor(...args){super(...(args.length?args:[+now]))}
  static now(){return +now}
 }
}
async function testReminders(test){
 const mac=window.voiceMock,now=window.reminderClock;
 const at=(h,m)=>{const t=new Date();t.setHours(h,m,0,0);return t};
 const settings=()=>{openSettings();return $('#prefs').elements};
 const choose=(f,h,m)=>{
  f.hour.value=h;f.minute.value=m;
  f.minute.dispatchEvent(new Event('change',{bubbles:true}))
 };
 const preview=()=>$('#nextReminder').textContent;
 const submit=async()=>{$('#prefs').requestSubmit();await new Promise(r=>setTimeout(r,1))};
 const stored=()=>read('prefs',{});
 const synced=(time,on)=>!mac||(mac.reminders.at(-1)?.id===time&&mac.reminders.at(-1).enabled===on);
 modelSettings.auto=false;
 if(location.search==='?reminderMac'){
  test(mac&&desktop&&prefs.notice===false&&reportTime()==='23:59','restore Mac settings with empty web storage');
  delete prefs.notice;delete prefs.noticeTime
 }
 test(reportTime()==='11:00'&&!reminderDue(at(10,59))&&reminderDue(at(11,0)),'default reminder at 11');
 for(const value of ['24:00','00:60','9:01','15:2','11:00 ',null]){
  prefs.noticeTime=value;
  test(!validHHMM(value)&&reportTime()==='11:00','invalid stored time '+value)
 }
 delete prefs.noticeTime;
 let f=settings();
 test(f.notice.checked&&selectedTime(f)==='11:00'&&f.hour.length===24&&f.minute.length===60,'default time selectors');
 test($('.reminderBox').scrollWidth<=$('.reminderBox').clientWidth,'reminder panel fits');
 choose(f,'14','60');await submit();
 test(modal.open&&!stored().noticeTime&&!mac?.reminders.length,'invalid selection ignored');
 choose(f,'14','37');test(preview().includes('今天 14:37'),'custom time preview');
 await submit();
 test(!modal.open&&stored().noticeTime==='14:37'&&synced('14:37','1')&&historyPage().includes('每天 14:37'),'custom time saved');
 await checkDaily(at(14,36));
 test(!modal.open&&!read('shown',''),'no early popup');
 now.setHours(14,37);
 await Promise.all([checkDaily(),checkDaily()]);
 test(modal.open&&viewType==='digest'&&read('shown','')===currentDay()&&read('reports',[]).length===1,'on-time popup');
 closeModal();await checkDaily();
 test(!modal.open&&(!mac||mac.raises===1),'no duplicate popup');
 f=settings();
 test(preview().includes('明天 14:37'),'already shown today');
 f.notice.click();
 test(f.hour.disabled&&f.minute.disabled&&preview().includes('已关闭'),'disabled preview');
 await submit();
 test(stored().notice===false&&stored().noticeTime==='14:37'&&synced('14:37','0')&&historyPage().includes('已关闭弹窗提醒'),'disable keeps time');
 now.setDate(now.getDate()+1);
 await checkDaily();test(!modal.open&&!reminderDue(new Date()),'disabled next day');
 f=settings();
 test(!f.notice.checked&&selectedTime(f)==='14:37','reopen disabled settings');
 f.notice.click();choose(f,'00','00');
 test(!f.hour.disabled&&!f.minute.disabled&&preview().includes('明天 00:00'),'midnight preview');
 await submit();
 window.autoBrief=true;
 test(stored().notice&&stored().noticeTime==='00:00'&&synced('00:00','1')&&!reminderDue(at(23,59)),'skip stale launch before midnight');
 now.setDate(now.getDate()+1);now.setHours(0,0,0,0);
 await checkDaily();
 test(modal.open&&read('shown','')===currentDay()&&read('reports',[]).length===2,'midnight popup next day');
 closeModal();f=settings();choose(f,'14','37');
 if(mac){
  mac.failNotice=true;await submit();
  test(modal.open&&!$('#reminderError').hidden&&reportTime()==='00:00'&&stored().noticeTime==='00:00','Mac failure keeps last schedule');
  mac.failNotice=false
 }
 await submit();
 test(!modal.open&&stored().noticeTime==='14:37'&&synced('14:37','1')&&!reminderDue(at(14,37)),'change cannot repeat a reminder today');
 clearTimeout(toastTimer);$('#toast').className='';
 settings()
}
async function testChat(test){
 const m=window.voiceMock;
 const next=()=>new Promise(res=>setTimeout(res,10));
 const before=window.fetch,initialModel=modelSettings,savedReports=dailyFile;
 dailyFile=[];canShare=true;hasCLI=true;modelSettings={provider:'codex',auto:false};
 let modelCalls=0,watchCalls=0,finish,enabled=false;
 const sample={Configured:true,Title:'展馆动态',Aliases:['展馆公告'],Source:'https://example.org/events/',Remote:false,Result:null};
 window.fetch=async(url,options)=>{
  if(url==='control/analysis'){
   modelCalls++;
   const payload=JSON.parse(options.body);
   test(payload.kind==='buddy'&&!payload.context.includes('秘密待办'),'model payload');
   return new Promise(resolve=>{finish=text=>resolve({ok:true,json:()=>({text})})})
  }
  if(url.startsWith('control/watch/')){
   watchCalls++;
   if(url.endsWith('/on'))enabled=true;
   if(url.endsWith('/off'))enabled=false;
   return {ok:true,json:()=>({...sample,Enabled:enabled})}
  }
  return before(url,options)
 };
 await refreshSubscriptions(false);
 test(!watchCalls&&!fundState,'new installation makes no watch requests');
 showWatch();test(!$('#modal .fundCard')&&!$('#modal [data-act=watchOp]'),'no predefined watch in the interface');closeModal();
 await refreshSubscriptions(true);
 test(watchCalls===1&&!fundState.Enabled,'read optional device watch');
 showWatch();test($('.fundCard').textContent.includes(sample.Title)&&$('#modal [data-act=watchOp][data-id=on]'),'configured source is opt-in');closeModal();
 openBuddy();
 const target=$('#buddy input'),send=$('#buddy button[type=submit]'),mic=$('[data-buddy=mic]');
 const enter=()=>target.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
 target.value='你好';target.dispatchEvent(new CompositionEvent('compositionstart'));enter();await next();
 test(target.value==='你好'&&!buddyQuestion,'IME not submitted');
 target.dispatchEvent(new CompositionEvent('compositionend'));enter();await next();
 test(!target.value&&responseText.includes('收到')&&$('.buddySent').textContent==='你好','text submit and echo');
 mic.click();await next();test(capturing()&&target.readOnly&&send.disabled,'recording state');
 receiveVoice({type:'listening',mode:'local'});receiveVoice({type:'partial',text:'帮我跟踪'});
 receiveVoice({type:'finishing'});test(stream==='finishing'&&target.readOnly,'finishing');
 receiveVoice({type:'final',text:'帮我跟踪 展馆公告，放在明天的日报里'});
 test(!enabled&&!target.readOnly&&target.value.includes('展馆公告'),'transcript only');
 send.click();await next();
 test(enabled&&!target.value&&responseText.includes('已关注')&&!modelCalls,'watch before generic daily');
 await editWatch('check');test(watchCalls===3,'local source checked only on request');
 target.value='停止跟踪展馆公告';send.click();await next();
 test(!enabled&&responseText.includes('暂停'),'stop watch');
 target.value='跟踪 https://example.org/extra';enter();await next();
 test(!prefs.keywords.length&&watchCalls===4&&!modelCalls,'chat cannot register arbitrary URLs');
 target.value='关注 城市绿化';enter();await next();
 test(prefs.keywords.includes('城市绿化'),'keyword follow');
 target.value='取消关注 城市绿化';enter();await next();test(!prefs.keywords.includes('城市绿化'),'keyword pause');
 mic.click();await next();receiveVoice({type:'error',text:'请允许麦克风'});test(!target.readOnly&&responseText.includes('麦克风'),'mic failure recovery');
 target.value='待办 秘密待办';enter();await next();
 target.value='怎么理解极限？';enter();await next();
 test(modelCalls===1&&queryRunning&&responseText.includes('思考')&&!target.value,'real send routing');
 target.value='新草稿';enter();await next();test(target.value==='新草稿'&&modelCalls===1,'busy input retained');
 finish('这是模型回复');await next();test(responseText==='这是模型回复'&&!queryRunning&&target.value==='新草稿','finish without losing input');
 window.fetch=async()=>{throw Error('Failed to fetch')};
 send.click();await next();test(!queryRunning&&responseText.includes('中断')&&responseLabel==='重新发送 →','error with retry');
 window.fetch=before;
 const savedAction=window.buddyAction;
 window.buddyAction=async()=>{throw Error('连接异常')};
 target.value='保留草稿';send.click();await next();
 test(target.value==='保留草稿'&&$('#buddy footer span').textContent==='连接异常','bridge failure');
 window.buddyAction=savedAction;
 fundState={...sample,Enabled:true,Result:{Published:'2000-01-01',URL:sample.Source,People:[{Name:'示例甲',Institution:'示例单位',Project:'示例题目'}]}};
 const f=fundEdition('2000-01-02');
 test(!fundEdition('2000-01-01').result&&f.result.People.length===1,'only next day');
 const rr={...createReport(),day:'2000-01-02',fund:f};
 showReport(rr);test($('.fundCard').textContent.includes('示例甲')&&$('.reportPoints li').textContent.includes(sample.Title),'pinned names');
 storeReport(rr);test(!fundEdition('2000-01-03'),'no duplicate');
 dailyFile=[];fundState.Result.People=null;
 storeReport({...rr,fund:fundEdition('2000-01-02')});fundState.Result={...fundState.Result,People:[{Name:'示例乙'}]};
 test(fundEdition('2000-01-03')?.result?.People?.length===1,'receive late names');
 closeModal();tasks=[];dailyFile=savedReports;modelSettings=initialModel;canShare=false;hasCLI=false;fundState=null;buddyQuestion='';responseText='';m.spoken=[]
}

async function testQwen(test){
 const m=window.voiceMock,last=()=>m.spoken.at(-1)
 audioPrefs.voice='old-mac'
 voiceSettings();await refreshQwenStatus()
 const f=$('#voiceForm').elements
 test(!m.spoken.length&&f.engine.value==='qwen','default to installed model without speaking')
 test(f.buddyVoice.options.length===9&&f.buddyVoice.value==='Vivian'&&f.reportVoice.value==='Serena','two default timbres')
 test(f.voice.value==='old-mac'&&$('.systemVoice').hidden,'keep old Mac voice')
 f.speed.value='1.15'
 await act('previewVoice','buddy')
 test(last().voice==='qwen:Vivian'&&last().rate==='1.15','preview buddy with speed')
 test($('#playback small').textContent==='本机合成中'&&$('[data-act="voicePause"]').disabled&&!$('[data-act="voiceStop"]').disabled,'cancel preparation')
 await act('voiceStop');await act('previewVoice','report')
 test(last().voice==='qwen:Serena','preview brief')
 receiveVoice({type:'speaking'})
 test(!$('[data-act="voicePause"]').disabled,'pause available when speaking')
 await act('voiceStop');await refreshQwenStatus();await act('qwenUnload')
 test(!m.loaded&&m.unloads===1&&$('[data-act="qwenUnload"]').disabled,'unload local model')
 f.engine.value='system';f.engine.dispatchEvent(new Event('change'))
 test(!$('.systemVoice').hidden&&$('.qwenRows').hidden,'revert to system')
 await act('previewVoice');test(last().voice==='old-mac','system preview');await act('voiceStop')
 f.engine.value='qwen';f.engine.dispatchEvent(new Event('change'))
 f.buddyVoice.value='Uncle_Fu';f.reportVoice.value='Dylan';await saveVoice()
 openBuddy();await buddyAction('replyAudio')
 test(last().voice==='qwen:Uncle_Fu'&&$('[data-buddy="pause"]').disabled,'saved buddy and preparation')
 await buddyAction('stop');await buddyAction('read')
 test(last().voice==='qwen:Dylan','saved report')
 await buddyAction('stop');closeModal()
 displayed={Title:'文学史',Summary:'测试论文'};await act('readArticle')
 test(last().voice==='qwen:Dylan','articles use report voice')
 await act('voiceStop');m.available=m.loaded=false
 voiceSettings();await refreshQwenStatus()
 test($('#qwenFields').hidden&&!$('.systemVoice').hidden,'missing model fallback')
 await act('previewVoice');test(last().voice==='old-mac','kept Mac voice')
 await act('voiceStop');closeModal()
 m.available=true;audioPrefs={rate:1,voice:'old-mac'};voiceSettings();await refreshQwenStatus()
 test($('#voiceForm').scrollWidth<=$('#voiceForm').clientWidth,'voice settings width')
}
const src=fs.readFileSync('web/index.html','utf8').replace('</head>',`<script>
(${installReminderClock})();
if(location.search==="?reminderMac")window.macReminder={time:"23:59",enabled:false};
if(["?voice","?reminderMac"].includes(location.search))(${installVoiceMock})();
</script></head>`)
const page=src.replace('<head>',`<head><base href="../web/"><script>(${installFixtures})();</script>`).replace('</body>',`<script>
document.addEventListener("DOMContentLoaded",async ()=>{
  try{
    const test=(val,name)=>{if(!val)throw Error(name)};
    localStorage.clear();
    await new Promise(resolve=>setTimeout(resolve,20));
    if(location.search.startsWith("?reminder")){await (${testReminders})(test);document.title="PASS";return}
    if(location.search==="?interests"){await (${testInterests})(test);document.title="PASS";return}
    if(location.search==="?voice"){await (${testChat})(test);await (${testQwen})(test);document.title="PASS";return}
    test(articles().length===24,"feed merge");
    test(digest(articles()).length===6,"digest");
    test(digest([{Date:Date.now()-86400001}]).length===0,"old digest");
    const sameAge=articles().map(a=>({...a,Date:Date.now()}));
    test(digest(sameAge)[0].Topic===sameAge[0].Topic&&!prefs.follows.length,"neutral initial ranking");
    test(!canShare,"mobile has no desktop access");
    showDigest();test(document.querySelectorAll(".brief").length>=12,"digest modal");closeModal();
    showDigest();
    test(document.querySelectorAll(".reportPoints li").length===3,"three brief highlights");
    test(!document.querySelector(".reportSources details[open]"),"folded by default");
    test(reportSpeechText(displayed).length<210,"compact speech");
    const opened=document.querySelector(".reportSources details");opened.open=true;
    displayed.ai='「科研」先看海岸观察。\\n「求职」学习文学史。\\n「休闲」看看新番。';
    refreshCompactReport(displayed);
    test(opened.open&&document.querySelector('.reportPoints').textContent.includes('海岸观察'),"retain expansion");
    delete displayed.ai;
    receiveVoice({type:'speaking'});
    test(!document.querySelector("dialog #playback").hidden,"audio bar in modal");
    closeModal();
    test(!document.querySelector("body > #playback").hidden,"audio persists after close");
    receiveVoice({type:'paused'});test(document.querySelector('[data-act="voicePause"]').title==='继续朗读',"resumable");
    receiveVoice({type:'idle'});test(document.querySelector('#playback').hidden,"stop playback");
    openBuddy();
    test(document.querySelector('#buddy [data-buddy="mic"]').hidden,"no web mic");
    await buddyAction('papers');
    test(responseText.length>9,"paper recommendation");
    await buddyAction('details');test(document.querySelector('#modal h3')&&viewType==='article',"open paper from chat");
    closeModal();openBuddy();
    stream='waiting';receiveVoice({type:'listening',mode:'local'});
    receiveVoice({type:'partial',text:'待办'});receiveVoice({type:'final',text:'待办 确认后添加'});
    test(!nPending()&&document.querySelector('#buddy input').value==='待办 确认后添加',"no execution before approval");
    document.querySelector('#buddy form').requestSubmit();
    test(nPending()===1&&tasks[0].title==='确认后添加',"manual send");
    await act('deleteTask',tasks[0].id);
    openBuddy();
    await buddyAction("send","实习要什么技能");
    test(responseText.includes("实习样本")&&responseText.includes('份'),"job statistics");
    await buddyAction("send","推荐新番");
    test(responseText.includes("新番"),"new anime");
    await buddyAction("send","推荐热门游戏");
    test(responseText.includes("热门游戏"),"popular games");
    await buddyAction('settings');
    test(prefsFromVoice().rate===1&&!prefsFromVoice().network,"voice defaults");
    test(!document.querySelector('#qwenFields'),"no Mac voice controls on web");
    closeModal();
    for (const k of ['jobs','papers','games','anime']){
     nav(k);
     test(document.querySelector('.focusOpen'),k+' feed');
     await act('subject',subjects(k)[1]);test(filtered(k).length>0,k+' filter');
     test(document.querySelector('#scroll').scrollWidth<=innerWidth,k+' width');
    }
    await act("issue","jobs");test($(".issue").textContent.includes(rowsFor("jobs")[0].Title)&&$(".issue").textContent.includes("实习"),"report from current sample");closeModal();
    nav("jobs");chosen.stage="实习";render();test(filtered('jobs').every(a=>a.Stage==='实习'),"stage");
    nav("papers");const paper=rowsFor("papers")[0];await act("article",paper.URL);
    test(document.querySelector("dialog h3").textContent===paper.Title,"paper detail");
    await act("bookmark",paper.URL);test(isSaved(paper.URL),"save paper");
    closeModal();await act("bookmark",paper.URL);
    modelPanel();test(draftModel().provider==="codex","model");closeModal();
    prefs.notice=true;const noon=new Date();noon.setHours(11,1,0);
    await checkDaily(noon);test(read("shown","")===currentDay()&&read("reports",[]).length===1,"daily at 11");
    closeModal();await checkDaily(noon);test(!modal.open,"once a day");
    nav("home");
    const item=articles()[0];await act("bookmark",item.URL);
    test(read("saved",[]).length===1&&isSaved(item.URL),"save");
    nav("saved");test(document.querySelectorAll("article").length===1,"saved view");
    await act("bookmark",item.URL);test(!isSaved(item.URL),"unsave");
    nav("home");addTask("受控测试");test(nPending()===1,"task");
    const tid=tasks[0].id;await act("done",tid);test(nPending()===0&&read("tasks",[])[0].done,"done");
    await act("deleteTask",tid);test(read("tasks",[]).length===0,"remove");
    openSettings();const form=document.querySelector("#prefs");
    form.elements.namedItem("name").value="测试";
    form.elements.namedItem("keywords").value="国际动态、Apple";
    form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
    test(userName()==="测试"&&read("prefs",{}).keywords.length===2,"settings");
    test(digest(articles())[0].Topic==="global","keyword priority");
    search();searchResults("待办 读书");
    test(document.querySelector(".result").dataset.id==="读书","search");
    closeModal();const id=pinned()[0].ID;
    await act("pin",id);test(pinned().length===7,"unpin");await act("pin",id);
    test(pinned().length===8,"pin");closeModal();
    offline=true;await refresh();
    test(articles().length===24&&failed.length===2&&document.querySelector(".cacheWarn"),"offline");
    offline=false;await refresh();test(!failed.length,"recovery");
    prefs.name="";prefs.keywords=[];prefs.pins=null;nav("home");
    test(document.querySelector("#scroll").scrollWidth<=innerWidth,"overflow");
    if(innerWidth<760)test(document.querySelector(".quick").clientWidth===document.querySelector(".news").clientWidth,"mobile width");
    clearTimeout(toastTimer);document.querySelector("#toast").className="";
    nav(innerWidth>1200?"home":innerWidth>800?"jobs":"home");localStorage.clear();
    if(location.search==="?chat"){responseText="";openBuddy()}
    if(location.search==="?digest")showDigest();
    document.title="PASS"
  }catch(e){document.title="FAIL "+e.message;console.error(e)}
})
</script></body>`)
fs.mkdirSync('.work',{recursive:true})
const output='.work/qa.html'
fs.writeFileSync(output,page)
const chrome=process.env.HEADLESS_SHELL||path.join(process.env.HOME,'Library/Caches/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-arm64/chrome-headless-shell')
const reminders=['320,700?reminder','1280,860?reminderMac'],interests=['320,700?interests','1280,860?interests']
for (const value of process.env.TEST_CHAT ? ['1280,860?voice'] : process.env.TEST_REMINDER ? reminders : process.env.TEST_INTERESTS ? interests : ['390,844','320,700','1024,768','1280,860','390,844?chat','1280,860?digest','390,844?digest','1280,860?voice',...reminders,...interests]){
 const [size,scenario]=value.split('?');
 const result=cp.spawnSync(chrome,['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--disable-gpu','--no-first-run','--user-data-dir='+path.resolve('.work/profile'), '--window-size='+size,'--virtual-time-budget=2000','--screenshot='+path.resolve('.work/qa-'+(scenario||'')+size+'.png'),'--dump-dom',pathToFileURL(path.resolve(output)).href+(scenario?"?"+scenario:"")],{encoding:'utf8',maxBuffer:6000000,timeout:45000})
 const status=result.stdout?.match(/<title>(.*?)<\/title>/)?.[1]
 console.log(value,status)
 if(status!=='PASS'){console.error(result.stderr?.slice(-1500),result.error);process.exit(1)}
}
