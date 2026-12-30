'use strict';
// Each board has its own refresh interval and source date. Local filters and remote paper searches use separate paths.
const sections={
 jobs:['求职行情','briefcase-business','#2576ef','份岗位样本'],
 papers:['论文追踪','book-open','#8659e8','篇论文'],
 games:['游戏榜单','gamepad','#0c9d83','款游戏'],
 anime:['动漫更新','tv','#e76391','部作品']
};
const subjectOrder={
 jobs:[],
 papers:[],
 games:['热门游戏','新发售'],anime:['热门番剧','新番','国创']
};
const datestr=t=>{
 const d=new Date(t);
 return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(v=>(''+v).padStart(2,'0')).join('-')
};
const boards={}, busy=new Set(), pendingBoards={}, chosen={category:'',stage:'',tag:'',city:'',historic:'',q:''};
const rowsFor=k=>boards[k]?.Items||[];
const settingsName=()=>prefs.brand||'个人助理';
const currentDay=()=>datestr(Date.now());
const unique=arr=>[...new Set(arr.filter(Boolean))];
const clip=(t,n)=>t?.length>n?t.slice(0,n)+'…':t||'';
let localCLI='',hasCLI=false, dailyFile=[], displayed=null, modelSettings={}, tempKey='', modelBusy='', autoAfterRefresh=false;
function preferenceScore(a){
 const text=[a.Title,a.Category,a.Summary,...a.Tags||[],a.City].join(' ').toLowerCase();
 let score=prefs.keywords.filter(k=>text.includes(k.toLowerCase())).length*5;
 if(a.Stage&&a.Stage===prefs.stage)score+=4;
 if(a.Stage&&prefs.jobTerms?.some(t=>text.includes(t.toLowerCase())))score+=8;
 if(a.City&&prefs.city&&a.City.includes(prefs.city))score+=5;
 if(a.Source?.includes('历史样本'))score-=2;
 return score
}
function picks(k,limit=2){
 const out=[], pool=rowsFor(k).slice().sort((a,b)=>preferenceScore(b)-preferenceScore(a));
 for(const a of pool)if(!out.some(x=>x.Category===a.Category))out.push(a);
 return [...out,...pool.filter(a=>!out.includes(a))].slice(0,limit)
}
function boardNav(key){
 const [name,icon,color,unit]=sections[key],n=rowsFor(key).length;
 return btn('nav',name,`<span class="tint" style="--tone:${color}"><img src="${key}.svg" alt=""></span><div><strong>${name}</strong><small>${n?n+' '+unit:busy.has(key)?'更新中':'查看动态'}</small></div>${i('chevron-right',15)}`,'boardNav',key)
}
function hub(){
 return `<section class="hub">${Object.keys(sections).map(boardNav).join('')}</section>`
}
function resetBoard(){for(const k of Object.keys(chosen))chosen[k]=''}
function mobileTabs(){
 const entries=['home','news','history','todo','menu'];
 return entries.map(k=>{
  const [label,image]=k==='menu'?['更多','menu']:tabs[k];
  return btn(k==='menu'?'menu':'nav',label,i(image,20)+'<span>'+label+'</span>','nav '+(active===k||k==='menu'&&!entries.includes(active)?'chosen':''),k)
 }).join('')
}
function moreMenu(){
 show('menu',settingsNameEsc(),hub()+['studio','apps','saved','todo','news'].map(k=>btn('nav',tabs[k][0],i(tabs[k][1])+tabs[k][0],'nav',k)).join('')+btn('settings','偏好设置',i('settings')+'偏好设置','nav'))
}
function settingsNameEsc(){return esc(settingsName())}
function subjects(k){
 const available=unique(rowsFor(k).map(x=>x.Category));
 return unique([...subjectOrder[k],...available]).filter(x=>available.includes(x))
}
function options(items,value,first='全部'){
 return (first?[['',first]]:[]).concat(items.map(val=>Array.isArray(val)?val:[val,val])).map(([v,label])=>`<option value="${esc(v)}" ${value===v?'selected':''}>${esc(label)}</option>`).join('')
}
const clockPart=n=>String(n).padStart(2,'0');
const validHHMM=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const reportTime=()=>validHHMM(prefs.noticeTime)?prefs.noticeTime:'11:00';
const localHHMM=now=>clockPart(now.getHours())+':'+clockPart(now.getMinutes());
function reminderPanel(){
 const [hour,minute]=reportTime().split(':'),on=prefs.notice!==false;
 const picker=(name,caption,length,selected)=>`<select name="${name}" aria-label="${caption}" ${on?'':'disabled'}>${options(Array.from({length},(_,j)=>clockPart(j)),selected,'')}</select>`;
 return `<section class="reminderBox">
 <label class="toggle">${i('bell',17)} 每日简报提醒<input type="checkbox" name="notice" ${on?'checked':''}></label>
 <div class="reminderTime"><span>每天弹出时间</span><div>${picker('hour','提醒小时',24,hour)}<b>:</b>${picker('minute','提醒分钟',60,minute)}</div></div>
 <p class="hint" id="nextReminder" aria-live="polite"></p>
 <p id="reminderError" role="alert" hidden></p></section>`
}
const selectedTime=f=>f.hour.value+':'+f.minute.value;
function nextReminderLabel(time,on,now=new Date()){
 if(!on)return '已关闭弹窗，仍可随时查看今日简报。';
 const tomorrow=read('shown','')===datestr(now)||time<localHHMM(now);
 return '下次提醒 · '+(tomorrow?'明天 ':'今天 ')+time+'（本地时间）'+(desktop?'':' · 请保持页面打开')
}
function previewReminder(form){
 const f=form.elements;
 f.hour.disabled=f.minute.disabled=!f.notice.checked;
 form.querySelector('#nextReminder').textContent=nextReminderLabel(selectedTime(f),f.notice.checked)
}
async function savePreferences(form,d){
 const f=form.elements,time=selectedTime(f),on=d.has('notice');
 const button=form.querySelector('[type=submit]'),failure=form.querySelector('#reminderError');
 if(button.disabled||!validHHMM(time))return;
 const next={...prefs,notice:on,noticeTime:time,name:d.get('name').trim(),follows:d.getAll('follow'),keywords:splitTerms(d.get('keywords')),jobTerms:splitTerms(d.get('jobTerms')),refresh:Number(d.get('period'))};
 if(on&&(time!==reportTime()||prefs.notice===false))next.skipReminderDay=time<localHHMM(new Date())?currentDay():'';
 for(const key of ['brand','stage','city'])next[key]=(d.get(key)||'').trim();
 const oldTopics=topicKey(),previous=rankingKey(prefs);
 try{
  next.research=readResearch(form);next.digestSections=allowedTopics(d);
  button.disabled=true;failure.hidden=true;button.textContent='正在保存…';
  if(desktop){
   if(!await desktop.postMessage({op:'notice',id:time,enabled:on?'1':'0'}))throw Error('未能同步到 Mac，请重试。')
  }
  localStorage.setItem('zy.prefs',JSON.stringify(next));
  prefs=next;applyBrand();nextUpdate=Date.now()+prefs.refresh*60000;
  if(form.isConnected)closeModal();
  if(oldTopics!==topicKey()){
   delete boards.papers;localStorage.removeItem('zy.board.papers');resetBoard();
   void syncBoard('papers',true).then(afterLoad)
  }
  if(previous!==rankingKey(next)){
   prefs.revision=(prefs.revision||0)+1;save('prefs',prefs)
  }
  if(active==='home')filter='pick';
  render();toast(on?'已保存 · 每天 '+time+' 提醒':'已保存 · 简报提醒已关闭')
 }catch(e){
  const text=e.name==='QuotaExceededError'?'本机空间不足，请清理后重试。':(e.message||'无法保存设置，请重试。');
  failure.textContent=text;failure.hidden=false;failure.scrollIntoView({block:'nearest'});
  if(!form.isConnected)toast(text)
 }finally{button.disabled=false;button.textContent='保存设置'}
}
function briefPrefs(){
 return interestsPanel()+`<label>应用显示名称<input name="brand" maxlength="12" value="${settingsNameEsc()}" placeholder="个人助理"></label>`
}
function applyBrand(){
 document.title=settingsName();
 if(desktop)native('title',settingsName()).catch(()=>{})
}
function labeledSelect(key,list,title){
 return `<select data-filter="${key}" aria-label="${title}">${options(list,chosen[key],title)}</select>`
}
function filtered(k,ignoreTag=false){
 return rowsFor(k).filter(a=>
  (!chosen.category||chosen.category===a.Category)&&(!chosen.stage||a.Stage===chosen.stage)&&
  (!chosen.city||a.City.includes(chosen.city))&&(!chosen.historic||!a.Source.includes('历史样本'))&&
  (ignoreTag||!chosen.tag||(a.Tags||[]).includes(chosen.tag))&&
  (!chosen.q||[a.Title,a.Source,a.Summary,a.City,...a.Tags||[]].join(' ').toLowerCase().includes(chosen.q.trim().toLowerCase()))
 )
}
function skills(list,limit=8){
 const freq=new Map();
 for(const a of list)for(const t of unique(a.Tags||[]))freq.set(t,(freq.get(t)||0)+1);
 return Array.from(freq).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN')).slice(0,limit)
}
function skillText(list,n=4){
 return skills(list,n).map(([s,count])=>s+' '+count+'/'+list.length).join('、')
}
function stats(list){
 const n=list.length, archive=list.filter(a=>a.Source.includes('历史样本')).length;
 if(!n)return '';
 const top=skills(list);
 const action=canShare?btn('analysis','解读求职行情',i('sparkles',15)+'解读行情','subtle','jobs'):'';
 return `<section class="skillReport">${heading('技能提及率','chart-no-axes-combined',action)}
 <div class="scope">${n} 份岗位要求${archive?'，含 '+archive+' 份历史样本':''} · 含可选技能和加分项 · 点按技能筛选岗位</div>
 <div class="barGrid">${top.map(([label,num])=>{
 const pct=Math.round(100*num/n);
 return btn('skill',label,`<span>${esc(label)}</span><span class="track"><b style="width:${pct}%"></b></span><small>${num}/${n}</small><strong>${pct}%</strong>`,'bar '+(chosen.tag===label?'selected':''),label)
 }).join('')||'<p class="hint">未识别到预设技能词。</p>'}</div>
 <div class="stages">${['实习','校招','社招'].map(stage=>{
 const subset=list.filter(a=>a.Stage===stage);
 return subset.length?`<div><strong>${stage} · ${subset.length} 份</strong><small>${esc(skillText(subset,3)||'暂无命中')}</small></div>`:''
 }).join('')}</div></section>`
}
function normalized(a,k){
 return {...a,Topic:k,Date:a.Date||boards[k]?.AsOf||Date.now(),originalDate:a.Date||0,focus:true}
}
function detailMeta(a){
 return [a.Source,a.Stage,a.City,a.Metric,a.originalDate?datestr(a.originalDate):''].filter(Boolean).map(esc).join(' · ')
}
function tags(a,n=8){return `<div class="tagrow">${(a.Tags||[]).slice(0,n).map(t=>`<span>${esc(t)}</span>`).join('')}</div>`}
function focusCard(a,k){
 const item=normalized(a,k);refs.set(a.URL,item);
 const media=['games','anime'].includes(k);
 const label=a.Rank?'#'+a.Rank:a.Category;
 const badge=`<em>${esc(label)}</em>`;
 const image=media?`<div class="poster">${a.Image?`<img src="${esc(a.Image)}" loading="lazy" referrerpolicy="no-referrer" alt="">`:i(sections[k][1],40)}${badge}</div>`:'';
 return `<section class="focusCard">
 ${btn('article',a.Title,`${image}<div class="focusCopy">${media?'':`<div class="meta">${badge}<span>${esc(a.Stage||a.Source)}</span>${a.City?' · '+esc(a.City):''} · ${a.Date?datestr(a.Date):''}${a.Stage?' · '+esc(a.Source):''}</div>`}
 <strong>${esc(a.Title)}</strong>${media?`<div class="rating">${esc(a.Metric)}${a.Date&&a.Rank===0?' · '+datestr(a.Date):''}</div>`:`<p>${esc(clip(a.Summary,275))}</p>`}${tags(a,media?3:6)}</div>`,'focusOpen',a.URL)}
 ${bookmark(item)}</section>`
}
function boardPage(k){
 const [name,icon,tone]=sections[k], board=boards[k], list=rowsFor(k);
 const cats=subjects(k);
 const categories=(k==='jobs'||k==='papers'?['',...cats]:cats);
 if(!categories.includes(chosen.category))chosen.category=categories[0]||'';
 const allTags=skills(filtered(k,true),100).map(([t])=>t);
 if(chosen.tag&&!allTags.includes(chosen.tag))chosen.tag='';
 const filteredList=filtered(k).sort((a,b)=>preferenceScore(b)-preferenceScore(a)), cityList=unique(list.flatMap(a=>(a.City||'').split(/[、,，/]/)));
 const navs=categories.map(c=>btn('subject',c||'全部',esc(c||'全部'),c===chosen.category?'on':'',c)).join('');
 const extras=k==='jobs'?labeledSelect('stage',['实习','校招','社招'],'全部阶段')+labeledSelect('city',cityList,'全部城市')+labeledSelect('historic',[['live','仅动态采集']],'所有样本'):'';
 const filterTags=k==='papers'?'':labeledSelect('tag',allTags,k==='jobs'?'全部技能':'全部标签');
 return `<div class="pageTitle"><h1>${name}</h1><div class="boardActions">${k==='papers'?btn('paperFilm','制作论文讲解',i('play',15)+'制作讲解','primary','latest'):''}${['papers','jobs'].includes(k)?btn('editInterests','设置方向',i('settings-2',16)+'设置方向','subtle',k):''}${btn('issue','查看专题报告',i('file-text',16)+'专题报告','subtle',k)}</div></div>
 <section class="card focusPanel ${k}" style="--tone:${tone}">
 <div class="boardStatus">${i(icon,18)}<b>${board?.AsOf?datestr(board.AsOf)+' '+fmtTime(board.AsOf)+' 采集':busy.has(k)?'获取资料中':'暂无数据'}</b>${board?.Stale?' · 更新失败，显示缓存':busy.has(k)?' · 正在更新':''}
 ${btn('syncBoard','刷新栏目',i('refresh-cw',15),'icon '+(busy.has(k)?'spinning':''),k)}</div>
 <p class="hint">${esc(board?.Note||'')}</p>
 ${k==='papers'&&researchTopics().length?'<div class="paperTags">'+researchTopics().map(t=>'<span>'+esc(t.label)+'</span>').join('')+'</div>':''}
 <div class="filters">${navs}</div>
 <div class="selectors">${extras}${filterTags}<label class="findField">${i('search',16)}<input id="filterQuery" type="search" value="${esc(chosen.q)}" placeholder="搜索${name}" maxlength="90"></label>${btn('resetBoard','清空筛选','重置','moreLink')}</div>
 ${k==='jobs'?stats(filtered(k,true)):''}
 <div class="sampleCount">${filteredList.length} ${sections[k][3]}${chosen.tag?' · '+esc(chosen.tag):''}</div>
 <div class="focusCards">${filteredList.slice(0,count).map(a=>focusCard(a,k)).join('')}</div>
 ${!filteredList.length?(busy.has(k)?'<div class="skeleton"></div>':empty(icon,'暂无匹配结果',btn('resetBoard','重置筛选','重置筛选','subtle'))):filteredList.length>count?btn('more','加载更多','加载更多','more'):''}
 </section>`
}
function openFocus(a){
 refs.set(a.URL,a);
 const k=a.Topic,caption={jobs:'查看岗位原文',papers:'阅读论文',games:'前往 Steam',anime:'查看番剧'}[k];
 const lead=`<h3>${esc(a.Title)}</h3><div class="hint">${esc(a.Category)} · ${detailMeta(a)}</div>`;
 const cover=a.Image?`<img class="cover" src="${esc(a.Image)}" referrerpolicy="no-referrer" alt="">`:'';
 const study=k==='papers'&&canShare?btn('analysis','论文导读',i('sparkles',16)+'中文精读','subtle','paper'):'';
 const note=k==='jobs'&&a.Source.includes('历史样本')?'<p class="hint">此记录用于分析任职要求，当前是否可投请核对官网。</p>':'';
 show('article',i(sections[k][1])+sections[k][0],lead+cover+`<p class="summary">${esc(a.Summary)}</p>${note}${tags(a,20)}
 <div id="analysisText"></div>
 <div class="actions">${readArticleButton()}${k==='papers'?btn('paperFilm','制作视频讲解',i('play',15)+'制作视频讲解','primary','current'):''}${study}${btn('bookmark','收藏',i('bookmark',17)+(isSaved(a.URL)?'已收藏':'收藏'),isSaved(a.URL)?'marked subtle':'subtle',a.URL)}
 ${btn('url',caption,caption+i('arrow-up-right',15),'primary',a.URL)}</div>`,true);
 displayed=a
}
function boardSearch(q,add){
 for(const k of Object.keys(sections)){
  rowsFor(k).filter(a=>[a.Title,a.Category,...a.Tags||[]].join(' ').toLowerCase().includes(q)).slice(0,5).forEach(a=>{
   refs.set(a.URL,normalized(a,k));add('article',a.Title,sections[k][1],a.URL,sections[k][0])
  })
 }
}
function updateBoards(force=false){
 return Promise.allSettled(Object.keys(sections).map(k=>syncBoard(k,force)))
}
function syncBoard(k,force=false){
 const key=k==='papers'?topicKey():k;
 if(pendingBoards[k]?.key===key)return pendingBoards[k].task;
 const job={key};pendingBoards[k]=job;
 busy.add(k);
 if(active===k)render();
 job.task=(async()=>{
  try{
   const custom=k==='papers'&&researchTopics().length;
   const packet=await api('board/'+k+'?sync='+(force?'force':'normal'),custom?paperOptions():undefined);
   if(pendingBoards[k]!==job)return;
   if(!packet.Items?.length&&k!=='papers')throw Error();
   const prev=boards[k];
   if(k==='papers'){packet.topicKey=key;packet.Items??=[]}
   if(k==='jobs')packet.general=true;
   boards[k]=!prev||packet.AsOf>=prev.AsOf?packet:{...prev,Stale:true};
   save('board.'+k,boards[k]);
   if(force&&active===k)toast(boards[k].Stale?'显示上次采集的资料':'已载入最新可用数据')
  }catch{
   if(pendingBoards[k]!==job)return;
   if(boards[k])boards[k].Stale=true;
   else if(k==='papers')boards[k]={Stale:true,Items:[],Note:'论文来源暂时不可用，请稍后刷新，或导入自己的文档制作讲解。'}
  }finally{
   if(pendingBoards[k]===job){
    busy.delete(k);delete pendingBoards[k];
    if([k,'home'].includes(active)&&document.activeElement?.id!=='filterQuery')render()
   }
  }
 })();
 return job.task
}

function reportEntry(k,a){
 const sub=k==='news'?srcName(a)+' · '+fmtTime(a.Date):[a.Category,a.City,a.Stage,a.Metric,a.Source].filter(Boolean).join(' · ');
 return {k,title:a.Title,url:a.URL,sub,summary:clip(a.Summary,190),date:a.Date,source:a.Source}
}
function createReport(){
 const entries=[];
 const prior=dailyFile.find(x=>x.day!==currentDay());
 const previous=new Set(prior?.entries.map(e=>e.url));
 const fresh=list=>list.slice().sort((a,b)=>preferenceScore(b)-preferenceScore(a)||Number(previous.has(a.URL))-Number(previous.has(b.URL)));
 const jobs=inBrief('jobs')?rowsFor('jobs').filter(matchJob):[];
 if(inBrief('news'))for(const a of digest(articles()).slice(0,4))entries.push(reportEntry('news',a));
 if(inBrief('papers'))for(const a of fresh(picks('papers',12)).slice(0,3))entries.push(reportEntry('papers',a));
 for(const a of fresh(jobs).slice(0,2))entries.push(reportEntry('jobs',a));
 for(const k of ['games','anime']){
  if(!inBrief(k))continue;
  for(const cat of subjects(k)){
   const first=fresh(rowsFor(k).filter(a=>a.Category===cat))[0];
   if(first)entries.push(reportEntry(k,first))
  }
 }
 const skillsLine=jobs.length&&skills(jobs).length?'本次 '+jobs.length+' 份岗位样本中，'+skillText(jobs,3)+'。可能包含历史样本和加分项。':'';
 const boardDates=Object.keys(sections).filter(k=>inBrief(k)&&boards[k]?.AsOf).map(k=>sections[k][0]+' '+datestr(boards[k].AsOf)+(boards[k].Stale?'（缓存）':''));
 return {day:currentDay(),time:Date.now(),entries,skillsLine,boardDates,seen:false,revision:prefs.revision||0,fund:fundEdition(currentDay())}
}
function storeReport(r){
 if(!r.entries.length&&!r.fund)return;
 dailyFile=[r,...dailyFile.filter(x=>x.day!==r.day)].sort((a,b)=>b.day.localeCompare(a.day)).slice(0,90);
 save('reports',dailyFile)
}
function todaysReport(){
 const stored=dailyFile.find(a=>a.day===currentDay()&&(a.revision||0)===(prefs.revision||0));
 if(stored)return stored;
 const r=createReport();
 if(!busy.size&&!loading)storeReport(r);
 return r
}
function historyPage(){
 return `<div class="pageTitle"><h1>简报存档</h1>${btn('digest','今日简报',i('sparkles',16)+'今日简报','primary')}</div>
 <section class="card history">
 ${heading('每日简报','calendar-days',iconBtn('settings','提醒设置','settings-2'))}
 <p class="hint">${prefs.notice===false?'已关闭弹窗提醒':'每天 '+reportTime()+' 弹窗提醒'} · 本机保留最近 90 期 · 点开查看原始链接</p>
 <div class="digestActions issues">${['jobs','papers','games','anime'].map((k,j)=>btn('issue','专题报告',i('book-open',15)+['求职报告','论文导读','游戏速报','动漫速报'][j],'subtle',k)).join('')}</div>
 ${dailyFile.map(r=>btn('readReport',r.day,`<span class="fileDate"><b>${r.day.slice(-2)}</b>${r.day.slice(5,7)} 月</span><div><strong>${r.day}${r.day===currentDay()?' · 今天':''}</strong><small>${fmtTime(r.time)} 保存 · ${r.entries.length} 条精选${r.ai?' · '+esc(r.model||'AI 解读'):''}</small><p>${esc(clip(r.ai||r.entries[0]?.title,96))}</p></div>${i('chevron-right',17)}`,'fileRow',r.day)).join('')||empty('calendar-days','汇总完成后会自动保存今日简报',btn('digest','查看今日简报','查看今日简报','primary'))}
 </section>`
}
function showReport(r){compactReport(r)}
function analysisMarkup(r){
 if(modelBusy===r.day)return '<div class="machine">正在生成速读，关闭窗口后仍会继续…</div>';
 if(r.error)return `<p class="hint">${esc(r.error)}</p>`;
 return r.ai?`<div class="machine"><b>${esc(r.model)} · AI 速读</b>${esc(r.ai)}</div>`:''
}
const providers={codex:['本机 Codex','',''],deepseek:['DeepSeek','deepseek-flash','https://api.deepseek.com'],openai:['OpenAI API','','https://api.openai.com/v1'],compatible:['兼容接口 / 本地模型','','']};
const providerID=s=>s.provider+'|'+(s.provider==='compatible'?s.base:'');
function modelPanel(){
 const s=modelSettings;
 show('model',i('brain-circuit')+'模型设置',`<form id="modelForm">
 <label>对话、解读与代码生成<select name="provider">${options(Object.entries(providers).map(([k,v])=>[k,v[0]]),s.provider,'')}</select></label>
 <div id="providerFields"></div>
 <label class="toggle">普通对话自动交给模型<input type="checkbox" name="chat" ${autoChat()?'checked':''}></label>
 <label class="toggle">随 ${reportTime()} 简报自动生成 AI 速读<input type="checkbox" name="auto" ${s.auto?'checked':''}></label>
 <p class="hint">开启普通对话或点「问模型」会把当前问题和本期公开简报发送给所选服务，可能产生用量。关闭后，回车仅处理本机指令。不会自动附上昵称、应用列表或待办。</p>
 <div id="testMsg" class="hint"></div>
 <div class="actions">${btn('testModel','测试连接','测试连接','subtle')}<button class="primary" type="submit">保存设置</button></div></form>`);
 providerFields()
}
function providerFields(){
 const f=$('#modelForm'), p=f.provider.value, saved=p===modelSettings.provider;
 const def=providers[p],codex=p==='codex';
 $('#providerFields').innerHTML=`<label>模型名<input name="model" maxlength="110" placeholder="${esc(codex?localCLI||'跟随本机配置':'服务商提供的模型 ID')}" value="${esc(saved?modelSettings.model:def[1])}"></label>
 ${p==='compatible'?`<label>API 基础地址<input name="base" type="url" required placeholder="https://example.com/v1" value="${esc(saved?modelSettings.base:'')}"></label><p class="hint">将自动追加 /chat/completions。仅信任你确认的服务，支持本机 localhost。</p>`:''}
 ${codex?`<p class="hint">${hasCLI?'已检测到本机 CLI · '+esc(localCLI||'默认模型')+'。留空跟随 Codex 配置，使用已有登录。':'未检测到 CLI，请安装并登录 Codex，或选择 API。'}</p>`:`<label>API Key<input name="secret" type="password" autocomplete="off" placeholder="${saved&&modelSettings.stored?'已保存，留空沿用':'请输入服务商密钥'}"></label>
 <p class="hint">${esc(def[2])} ${desktop?'密钥保存在 Mac 钥匙串。':'密钥仅在当前窗口有效。'}</p>
 ${desktop&&saved&&modelSettings.stored?btn('forgetKey','移除密钥','从钥匙串移除密钥','moreLink'):''}`}`;
 $('#testMsg').textContent=''
}
function draftModel(){
 const f=$('#modelForm');
 return {provider:f.provider.value,model:f.model.value.trim(),base:f.elements.namedItem('base')?.value.trim()||'',auto:f.elements.namedItem('auto').checked,chat:f.elements.namedItem('chat').checked}
}
async function secretFor(s){
 if(s.provider==='codex')return '';
 if(providerID(s)===providerID(modelSettings)&&tempKey)return tempKey;
 if(desktop&&providerID(s)===providerID(modelSettings)&&modelSettings.stored)return await native('readKey',providerID(s))||'';
 return ''
}
async function saveModel(){
 const s=draftModel(), k=$('#modelForm [name=secret]')?.value.trim()||'';
 const same=providerID(s)===providerID(modelSettings);
 if(s.provider!=='codex'&&!s.model){$('#testMsg').textContent='请填写模型名。';return}
 s.stored=same&&modelSettings.stored;
 if(k&&desktop){
  await desktop.postMessage({op:'writeKey',id:providerID(s),secret:k});s.stored=true
 }
 tempKey=desktop?'':(k||(same?tempKey:''));
 modelSettings=s;save('model',s);syncBuddy();if($('#studio'))studioMode();closeModal();toast('已保存模型设置')
}
async function modelRequest(kind,context,s=modelSettings,entered=''){
 const key=entered||await secretFor(s);
 const data=JSON.stringify(context);
 const result=await api('control/analysis',{method:'POST',headers:{'Content-Type':'application/json','X-Zhiyu':session},body:JSON.stringify({provider:s.provider,model:s.model,base:s.base,key,kind,context:['studio','film'].includes(kind)?data:data.slice(0,12500)})});
 if(result.error)throw Error(result.error);
 return result
}
async function analyze(kind,report=null){
 if(modelBusy){toast('已有一份解读正在生成');return}
 const record=kind==='daily'?report||displayed:null, paper=kind==='paper'?displayed:null;
 const jobs=kind==='jobs'?filtered('jobs',true):[];
 if(kind==='jobs')show('jobAI',i('sparkles')+'求职洞察','<div id="analysisText"></div>');
 const dest=$('#analysisText');
 modelBusy=record?.day||kind;
 if(dest)dest.innerHTML='<div class="machine">正在生成解读，请稍候…</div>';
 if(record)refreshCompactReport(record);
 const data=record?{date:record.day,skills:record.skillsLine,entries:record.entries.map(({title,summary,sub})=>({title,summary,sub}))}:paper?{title:paper.Title,summary:paper.Summary,source:paper.Metric}:{note:boards.jobs.Note,samples:jobs.length,skills:skillText(jobs,12),byStage:['实习','校招','社招'].map(stage=>[stage,skillText(jobs.filter(a=>a.Stage===stage))]),examples:jobs.slice(0,6).map(a=>[a.Title,a.Stage,a.Summary])};
 let message='',model='';
 try{
  const response=await modelRequest(kind,data);
  model=response.model||providers[modelSettings.provider][0];
  message=response.text;
  if(record){record.ai=message;record.model=model;delete record.error;storeReport(record)}
 }catch(e){message=e.message||'请检查模型设置。';if(record)record.error=message}
 finally{
  modelBusy='';
  if(dest?.isConnected)dest.innerHTML=`<div class="machine">${model?'<b>'+esc(model)+'</b>':''}${esc(message)}</div>`;
  if(record&&displayed===record&&viewType==='digest'&&$('#analysisText'))$('#analysisText').innerHTML=analysisMarkup(record);
  if(record)refreshCompactReport(record);
  if(active==='history')render()
 }
}
function afterLoad(){
 if(!dailyFile.some(r=>r.day===currentDay()&&(r.revision||0)===(prefs.revision||0))&&!loading&&!busy.size)storeReport(createReport());
 if(active==='history')render();
 if(viewType==='digest'&&displayed?.day===currentDay()&&!dailyFile.includes(displayed)&&!modelBusy)showDigest();
 checkDaily()
}
function reminderDue(now){
 const time=reportTime(),day=datestr(now),[hour,minute]=time.split(':').map(Number);
 const lag=now.getHours()*60+now.getMinutes()-hour*60-minute;
 return prefs.notice!==false&&prefs.skipReminderDay!==day&&read('shown','')!==day&&lag>=0&&(lag<60||window.autoBrief===true)
}
let dailyRunning=false;
async function checkDaily(now=new Date()){
 if(dailyRunning||!reminderDue(now))return;
 const slot=reportTime();
 if(modal.open&&viewType==='digest'&&displayed?.day!==datestr(now))closeModal();
 if(loading||busy.size||modal.open||$('#taskForm input')?.value)return;
 dailyRunning=true;
 try{
  await refreshSubscriptions();
  if((!lastTime()||Date.now()-lastTime()>5*60000))await Promise.allSettled([refresh(),updateBoards()]);
  if(modal.open||slot!==reportTime()||datestr(now)!==currentDay()||!reminderDue(now)||$('#taskForm input')?.value)return;
  const r=createReport();
  if(!r.entries.length&&!r.fund)return;
  storeReport(r);save('shown',r.day);window.autoBrief=false;
  if(desktop)native('raise').catch(()=>{});
  showReport(r);
  if(canShare&&modelSettings.auto)analyze('daily',r)
 }finally{dailyRunning=false}
}
function prepareBrief(){
 Object.assign(paths,{
 gamepad:'<path d="M7 6h10c2 0 3 1 3.5 3L22 17a2.5 2.5 0 0 1-4.4 2l-3-3H9.4l-3 3A2.5 2.5 0 0 1 2 17L3.5 9C4 7 5 6 7 6Z"/><path d="M8 9.5v4m-2-2h4m5 .5h.1m2.3-2h.1" />',
 tv:'<rect x="2" y="6" width="20" height="15" rx="4"/><path d="m8 2 4 4 4-4M8 12v3m8-3v3"/>'
 });
 prepareInterests();
 const mac=window.macReminder;
 if(desktop&&validHHMM(mac?.time)){
  if(!validHHMM(prefs.noticeTime))prefs.noticeTime=mac.time;
  if(typeof prefs.notice!=='boolean')prefs.notice=mac.enabled
 }
 dailyFile=read('reports',[]);
 modelSettings=read('model',{provider:'codex',model:'',base:'',auto:true});
 applyBrand();
 for(const [k,info] of Object.entries(sections)){
  topics[k]=[info[0],info[2],info[1]];
  const row=read('board.'+k,null);
  if(k==='papers'&&row?.topicKey!==topicKey())continue;
  if(k==='jobs'&&!row?.general)continue;
  boards[k]=row
 }
}
async function startBrief(){
 await Promise.allSettled(Object.keys(sections).map(async k=>{
  if(k==='papers'&&researchTopics().length)return;
  const init=await api('board/'+k);
  if(k==='papers'&&researchTopics().length)return;
  if(init.Items?.length&&(!boards[k]||init.AsOf>=boards[k].AsOf))boards[k]=init
 }));
 render();
 await updateBoards();
 afterLoad()
}
async function briefAction(action,id){
 switch(action){
 case 'editInterests':openSettings(id==='papers'?'#paperInterests':'#jobInterests');break;
 case 'paperFilm':openPaperFilm(id==='latest'?null:displayed);break;
 case 'watchOp':await editWatch(id);break;
 case 'watch':showWatch();break;
 case 'issue':showIssue(id);break
 case 'menu':moreMenu();break;
 case 'subject':resetBoard();chosen.category=id;count=24;render();break;
 case 'skill':chosen.tag=chosen.tag===id?'':id;count=24;render();break;
 case 'resetBoard':resetBoard();count=24;render();break;
 case 'syncBoard':await syncBoard(id,true);break;
 case 'readReport':showReport(dailyFile.find(a=>a.day===id));break;
 case 'rebuild':{
  if(modelBusy)return toast('请等待速读完成');
  const next=createReport();if(!next.entries.length)return toast('暂无新资料');storeReport(next);showReport(next);break
 }
 case 'model':modelPanel();break;
 case 'analysis':await analyze(id);break;
 case 'testModel':{
  const dest=$('#testMsg');dest.textContent='正在连接，可能需要约一分钟…';
  try{
   const r=await modelRequest('test',{},draftModel(),$('#modelForm [name=secret]')?.value.trim()||'');
   dest.textContent='已连接 · '+r.model
  }catch(e){dest.textContent=e.message}
  break
 }
 case 'forgetKey':await native('deleteKey',providerID(modelSettings));modelSettings.stored=false;save('model',modelSettings);modelPanel();break
 }
}
document.addEventListener('change',event=>{
 const e=event.target;
 if(e.dataset.filter){chosen[e.dataset.filter]=e.value;count=24;render()}
 if(e.form?.id==='prefs'&&['notice','hour','minute'].includes(e.name))previewReminder(e.form);
 if(e.name==='provider'){providerFields();$('#modelForm').elements.chat.checked=e.value===modelSettings.provider&&autoChat()}
});
document.addEventListener('input',event=>{
 if(event.target.id!=='filterQuery'||event.isComposing)return;
 chosen.q=event.target.value;const n=event.target.selectionStart;
 count=24;render();const box=$('#filterQuery');box.focus({preventScroll:true});box.setSelectionRange(n,n)
});
document.addEventListener('compositionend',e=>{
 if(e.target.id==='filterQuery')e.target.dispatchEvent(new Event('input',{bubbles:true}))
});
