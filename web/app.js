'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const i = (name, size=19) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${paths[name]||paths.compass}</svg>`;
const btn=(action,label,content,cls='',id='')=>`<button type="button" data-act="${action}" data-id="${esc(id)}" class="${cls}" title="${esc(label)}" aria-label="${esc(label)}">${content}</button>`;
const iconBtn=(action,label,icon,id='',cls='')=>btn(action,label,i(icon),'icon '+cls,id);
const topics={
 ai:['人工智能','#8361f2','brain-circuit'], tech:['前沿科技','#357bfa','cpu'],
 biz:['商业财经','#f49b39','chart-no-axes-combined'], global:['全球动态','#15b58d','earth'],
 science:['科学探索','#00a9cf','telescope'], tools:['效率工具','#e37194','panels-top-left'],
 news:['综合新闻','#ee6352','newspaper']
};
const tabs={home:['今日概览','house'],news:['资讯中心','newspaper'],history:['简报存档','clock-3'],jobs:['求职行情','briefcase-business'],papers:['论文追踪','book-open'],games:['游戏榜单','gamepad'],anime:['动漫更新','tv'],studio:['创作工坊','sparkles'],apps:['应用库','layout-grid'],todo:['待办清单','circle-check-big'],saved:['我的收藏','bookmark']};
const webApps=[
 ['ChatGPT','chatgpt.com','messages-square','#21a486'],['GitHub','github.com','code-xml','#262939'],
 ['少数派','sspai.com','book-open','#e24242'],['知乎','www.zhihu.com','lightbulb','#2476f6'],
 ['飞书','www.feishu.cn','send','#177afa'],['哔哩哔哩','www.bilibili.com','panels-top-left','#fa7299'],
 ['IT之家','www.ithome.com','newspaper','#d52a2a'],['邮箱','mail.qq.com','mail','#3389ed']
].map(([Name,host,symbol,color])=>({ID:'web-'+host,Name,url:'https://'+host,symbol,color}));
const desktop=window.webkit?.messageHandlers?.desktop;
const native=(op,id='')=>desktop.postMessage({op,id});
const session=location.hash.slice(1)||sessionStorage.getItem('zhiyu-key');
if(location.hash){sessionStorage.setItem('zhiyu-key',session);history.replaceState(null,'',location.pathname)}
if(desktop) document.body.classList.add('mac');
const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem('zy.'+k))??fallback}catch{return fallback}};
function save(k,v){
 try{localStorage.setItem('zy.'+k,JSON.stringify(v))}
 catch{toast('本机存储已满，内容未能保存')}
}
async function api(url,params){
 const res=await fetch(url,params);
 if(!res.ok) throw Error(res.status);
 return res.json()
}
const control=path=>api('control/'+path,{method:'POST',headers:{'X-Zhiyu':session}});
let prefs=read('prefs',{name:'',follows:[],keywords:[],disabled:[],pins:null,links:[],refresh:30});
let saved=read('saved',[]), tasks=read('tasks',[]), feeds=read('feeds',{}), sources=read('sources',[]);
let active='home', filter='pick', count=24, loading=false, failed=[], refreshing=false, nextUpdate=0;
let installed=[], user='', phone='', canShare=false, refs=new Map(), viewType='', toastTimer;
const userName=()=>prefs.name||user||'朋友';
const apps=()=>[...installed,...prefs.links,...webApps.filter(a=>!installed.some(b=>b.Name===a.Name))];
const pinned=()=>{
 const all=apps();
 if(prefs.pins) return prefs.pins.map(id=>all.find(a=>a.ID===id)).filter(Boolean);
 const order=['微信','飞书','Chrome','ChatGPT','VS Code','备忘录','日历','网易云音乐'];
 return [...new Set([...order.map(name=>all.find(a=>a.Name===name)),...all].filter(Boolean))].slice(0,8)
};
const isSaved=url=>saved.some(a=>a.URL===url);
const enabled=()=>sources.filter(s=>!prefs.disabled.includes(s.ID));
const nPending=()=>tasks.filter(t=>!t.done).length;
const srcName=a=>sources.find(s=>s.ID===a.Source)?.Name.split(' · ')[0]||a.Source;
const lastTime=()=>Math.max(0,...enabled().map(s=>feeds[s.ID]?.Fetched||0));
const fmtTime=t=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const fmtDate=t=>new Date(t).toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
function ago(t){
 const mins=Math.floor((Date.now()-t)/60000);
 if(mins<1)return '刚刚';
 if(mins<60)return mins+' 分钟前';
 if(mins<1440)return Math.floor(mins/60)+' 小时前';
 if(mins<7*1440)return Math.floor(mins/1440)+' 天前';
 return new Date(t).getFullYear()===new Date().getFullYear()?fmtDate(t):new Date(t).toLocaleDateString('zh-CN')
}
function toast(msg){
 $('#toast').textContent=msg;$('#toast').classList.add('show');
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2500)
}
function articles(){
 const seen=new Set();
 return enabled().sort((a,b)=>+(a.ID==='cn')-+(b.ID==='cn')).flatMap(s=>feeds[s.ID]?.Items||[]).filter(a=>{
  const title=a.Title.replace(/\s/g,'').toLowerCase();
  if(seen.has(a.URL)||seen.has(title))return false;
  seen.add(a.URL);seen.add(title);return true;
 }).sort((a,b)=>b.Date-a.Date)
}
function recommend(items){
 const result=[], used={}, bySource={};
 const pool=items.map(a=>{
  const age=Math.max(0,(Date.now()-a.Date)/3600000);
  const key=prefs.keywords.some(k=>[a.Title,a.Summary].join(' ').toLowerCase().includes(k.toLowerCase()));
  const fav=prefs.follows.indexOf(a.Topic);
  const score=(key?14:0)+(fav>=0?6:0)+(a.Image?2:0)-4*Math.log(1+age);
  return {score,a};
 });
 // Encourage several subjects and publishers in the first screen of the digest.
 while(pool.length && result.length<32){
  let idx=0, best=-Infinity;
  pool.forEach(({a,score},j)=>{
   let value=score-4*(used[a.Topic]||0)-2.2*(bySource[a.Source]||0);
   if(value>best){idx=j;best=value}
  });
  const {a}=pool.splice(idx,1)[0];
  result.push(a);used[a.Topic]=(used[a.Topic]||0)+1;bySource[a.Source]=(bySource[a.Source]||0)+1
 }
 return [...result,...pool.map(o=>o.a)]
}
const digest=items=>recommend(items.filter(a=>Date.now()-a.Date<86400000)).slice(0,6);
function status(){
 if(loading)return '正在更新资讯';
 if(failed.length===enabled().length&&failed.length)return lastTime()?'离线 · 本地缓存':'暂时无法连接';
 if(failed.length)return failed.length+' 个来源未更新';
 return lastTime()?'更新于 '+fmtTime(lastTime()):'等待更新'
}
function renderSide(){
 const buttons=Object.entries(tabs).map(([k,[title,ico]])=>btn('nav',title,i(ico,20)+'<span>'+title+'</span>'+(k==='todo'&&nPending()?`<small>${nPending()}</small>`:''),'nav '+(active===k?'chosen':''),k)).join('');
 const modelNav=canShare?btn('model','模型设置',i('brain-circuit')+'模型设置','nav'):'';
 $('#side').innerHTML=`<div class="brand"><img src="logo.svg"><span>${settingsNameEsc()}</span></div>
 <div class="asideBody">${buttons}</div>
 <div class="asideFoot">${modelNav}
 ${canShare?btn('phone','连接手机',i('smartphone')+(phone?'手机访问中':'连接手机'),'nav'):''}
 ${btn('settings','偏好设置',i('settings')+'偏好设置','nav')}
 ${btn('sources','查看更新状态','<b></b>'+status(),'status '+(failed.length?'warn':''))}</div>`;
 $('#bottom').innerHTML=mobileTabs()
}
function renderTop(){
 const now=new Date();
 const date=fmtDate(now)+'　星期'+'日一二三四五六'[now.getDay()];
 let lunar='';
 try{
  const parts=new Intl.DateTimeFormat('zh-CN-u-ca-chinese',{month:'long',day:'numeric'}).formatToParts(now);
  const n=Number(parts.find(p=>p.type==='day').value);
  const day=n===10?'初十':n===20?'二十':n===30?'三十':['初','十','廿'][Math.floor(n/10)]+'一二三四五六七八九'[n%10-1];
  lunar=parts.find(p=>p.type==='month').value+day
 }catch{}
 $('#top').innerHTML=`<div class="date">${i('calendar-days',18)}<span>${date}</span>${lunar?'<em>农历'+lunar+'</em>':''}</div>
 <div class="tools">
 ${btn('buddy','和小橘说话',i('paw-print',18)+'<span>找小橘</span>','petLink')}
 ${btn('search','搜索',i('search',17)+'<span>搜索岗位、论文、资讯和应用</span><kbd>'+(desktop||/Mac/.test(navigator.platform)?'⌘ K':'Ctrl K')+'</kbd>','search')}
 ${iconBtn('refresh','刷新资讯','refresh-cw','',loading?'spinning':'')}
 ${btn('settings','个人偏好','<span></span>','avatar')}</div>`
}
function hero(items){
 const h=new Date().getHours();
 const greeting=h<5?'夜深了':h<11?'早上好':h<13?'中午好':h<18?'下午好':'晚上好';
 const available=rowsFor('papers').length||items.length;
 const info=available?'今天的重点整理好了'+(nPending()?'，还有 '+nPending()+' 项待办':'，一起看看吧！'):loading?'正在汇总今天的内容…':'暂时没有新资料，稍后再来看看吧。';
 return `<section class="hero"><h1>${greeting}，${esc(userName())}</h1><p>${info}</p>
 <div class="heroBtns">${btn('digest','今日简报',i('sparkles',17)+'今日简报','primary')}${btn('readToday','朗读今日重点',i('volume-2',17)+'听一听','listenToday')}</div>
 ${btn('buddy','点我，和小橘说话',`<img alt="" src="kitten.svg#${mood()}"><span>找我聊聊</span>`,'heroPet')}</section>`
}
function heading(title,icon,right=''){
 return `<div class="heading"><h2>${i(icon,21)}${title}</h2>${right}</div>`
}
function filterBar(home,savedOnly=false){
 const list=savedOnly?['all',...new Set(saved.map(a=>a.Topic))]:['pick','latest',...new Set([...prefs.follows,...Object.keys(topics).filter(k=>!sections[k])])];
 const labels={pick:'为你推荐',latest:'最新发布',all:'全部'};
 const out=(home?list.slice(0,5):list).map(k=>{
  const name=labels[k]||topics[k][0];
  return btn('filter',name,name,filter===k?'on':'',k)
 }).join('');
 return `<div class="filters">${out}</div>`
}
function thumb(a){
 const [name,color,symbol]=topics[a.Topic];
 return `<div class="thumb" style="--tone:${color}" aria-hidden="true">${i(symbol,37)}${a.Image?`<img src="${esc(a.Image)}" loading="lazy" referrerpolicy="no-referrer" alt="">`:''}</div>`
}
function bookmark(a){
 const marked=isSaved(a.URL);
 return iconBtn('bookmark',marked?'取消收藏':'收藏','bookmark',a.URL,marked?'marked':'')
}
function meta(a){
 const [title,color]=topics[a.Topic];
 return `<div class="meta"><span>${esc(srcName(a))}</span><b>·</b>${ago(a.Date)}<em style="--tone:${color}">${title}</em></div>`
}
function row(a){
 refs.set(a.URL,a);
 return `<article>${btn('article',a.Title,thumb(a)+`<div class="text"><strong>${esc(a.Title)}</strong>${meta(a)}</div>`,'story',a.URL)}${bookmark(a)}</article>`
}
function empty(icon,title,action=''){
 return `<div class="empty">${i(icon,34)}<span>${title}</span>${action}</div>`
}
function listNews(home=false){
 const all=active==='saved'?saved:articles();
 let items=filter==='pick'?recommend(all):topics[filter]?all.filter(a=>a.Topic===filter):all;
 let zero=active==='saved'?empty('bookmark','还没有收藏的资讯',btn('nav','去看资讯','去看资讯','subtle','news')):loading?'<div class="skeleton"></div>'.repeat(3):empty('newspaper',failed.length?'暂时无法更新，稍后再试':'这个分类暂时没有资讯',btn('sources','管理订阅源','查看订阅源','subtle'));
 if(home&&filter==='pick'&&items.length){
  const p=picks('papers',1)[0],j=picks('jobs',1)[0];
  if(p&&inBrief('papers'))items.splice(1,0,normalized(p,'papers'));
  if(j&&inBrief('jobs'))items.splice(3,0,normalized(j,'jobs'))
 }
 const max=home?8:count;
 let more=items.length>max?(home?btn('moreNews','更多资讯','查看更多资讯'+i('chevron-right',16),'more'):btn('more','加载更多','加载更多','more')):'';
 const stale=failed.length&&lastTime()?`<button data-act="sources" class="cacheWarn">${failed.length===enabled().length?'当前显示本地缓存':'部分来源未更新'} · 查看详情 ${i('chevron-right',13)}</button>`:'';
 return `<section class="card news">${home?heading('今日资讯','newspaper',btn('moreNews','全部资讯','全部资讯'+i('chevron-right',15),'moreLink')):''}
 ${filterBar(home,active==='saved')}${stale}
 <div class="articles">${items.length?items.slice(0,max).map(row).join('')+more:zero}</div></section>`
}
function appIcon(a){
 if(a.Icon)return `<img src="${a.Icon}" alt="">`;
 return `<div class="webicon" style="background:${a.color||'#527df3'}">${i(a.symbol||({notepad:'file-text',calc:'calculator',explorer:'folder',paint:'palette',code:'code-xml'})[a.ID]||'globe',24)}</div>`
}
function appTile(a,edit=false){
 return btn(edit?'pin':'launch',a.Name+(a.url?' · 网页':''),appIcon(a)+`<span>${esc(a.Name)}</span>`+(edit&&pinned().some(p=>p.ID===a.ID)?`<b>${i('check',12)}</b>`:''),'appTile',a.ID)
}
function quick(){
 return `<section class="card quick">${heading('常用应用','layout-grid',iconBtn('editPins','编辑常用应用','pencil'))}
 <div class="apps">${pinned().map(a=>appTile(a)).join('')||btn('editPins','固定应用',i('plus')+'固定应用','more')}</div></section>`
}
function addField(){
 return `<form id="taskForm">${i('plus',18)}<input maxlength="140" name="task" aria-label="新待办" placeholder="添加待办事项…" autocomplete="off" required><button type="submit" class="icon" title="添加" aria-label="添加">${i('arrow-right',16)}</button></form>`
}
function taskRow(t){
 return `<div class="task ${t.done?'checked':''}">${btn('done',t.done?'标记未完成':'完成待办',t.done?i('check',13):'','box',t.id)}
 ${btn('editTask','编辑待办',esc(t.title),'taskTitle',t.id)}
 ${iconBtn('removeTask','删除待办','trash-2',t.id)}</div>`
}
function todo(home=false){
 const pending=tasks.filter(t=>!t.done),done=tasks.filter(t=>t.done);
 return `<section class="card todo">${heading(home?'今日待办':'未完成','circle-check-big',home?btn('nav','所有待办',`${done.length} / ${tasks.length} ${i('chevron-right',15)}`,'moreLink','todo'):'<small>'+pending.length+' 项</small>')}
 ${addField()}
 ${pending.length?pending.slice(0,home?4:pending.length).map(taskRow).join(''):`<div class="noTasks"><img src="plane.svg" alt="">${done.length?'都完成了，休息一下吧':'暂无待办，享受自由时光'}</div>`}
 ${home&&pending.length>4?btn('nav','更多待办','还有 '+(pending.length-4)+' 项待办','more','todo'):''}
 ${home&&done.length?taskRow(done[0]):''}
 </section>${!home&&done.length?`<section class="card todo completed">${heading('已完成','check-check','<small>'+done.length+' 项</small>')}${done.map(taskRow).join('')}</section>`:''}`
}
function appPage(){
 return `<section class="card library">${heading('常用应用','pin',btn('editPins','管理常用应用','编辑','subtle'))}
 <div class="apps">${pinned().map(a=>appTile(a)).join('')||'尚未固定应用'}</div></section>
 ${installed.length?`<section class="card library">${heading('本机应用','monitor',iconBtn('rescan','重新检测','refresh-cw'))}<div class="apps">${installed.map(a=>appTile(a)).join('')}</div></section>`:''}
 <section class="card library">${heading('网页快捷方式','globe',btn('link','添加网址',i('plus',15)+'添加网址','subtle'))}
 <div class="apps">${apps().filter(a=>a.url).map(a=>`<div class="shortcut">${appTile(a)}${prefs.links.includes(a)?iconBtn('removeLink','移除网站','x',a.ID):''}</div>`).join('')}</div></section>`
}
function render(){
 if(!modal.open)refs.clear();
 renderSide();renderTop();
 if(active==='studio'){mountStudio();return}
 if($('#studio'))leaveStudio();
 let body='';
 if(active==='home')body=hero(articles())+hub()+`<div class="columns">${listNews(true)}<div class="right">${quick()}${todo(true)}</div></div>`;
 else if(sections[active])body=boardPage(active);
 else if(active==='history')body=historyPage();
 else body=`<div class="pageTitle"><h1>${tabs[active][0]}</h1>${active==='news'?btn('sources','订阅源',i('rss',16)+'订阅源','subtle'):''}</div>`+
 (active==='todo'?todo():active==='apps'?appPage():listNews());
 const draft=$('#taskForm input')?.value,focus=document.activeElement===$('#taskForm input');
 $('#page').innerHTML=body;
 const bar=$('.filters'),selected=$('.filters .on');
 if(bar&&selected&&bar.scrollWidth>bar.clientWidth){
  bar.scrollLeft=selected.getBoundingClientRect().left-bar.getBoundingClientRect().left-(bar.clientWidth-selected.clientWidth)/2
 }
 if(draft&&$('#taskForm input'))$('#taskForm input').value=draft;
 if(focus)$('#taskForm input')?.focus({preventScroll:true});
}
function nav(key,f){
 closeModal();resetBoard();active=key;filter=f||(key==='saved'?'all':'pick');count=24;render();$('#scroll').scrollTop=0
}

const modal=$('#modal');
function show(type,title,content,wide=false){
 if(viewType==='buddy'&&!lastPanel)cancelVoice();
 detachPlayer();viewType=type;
 modal.className=wide?'wide':'';
 modal.innerHTML=`<div class="modalTop"><h2>${title}</h2>${iconBtn('close','关闭','x')}</div><div class="modalContent">${content}</div>`;
 if(!modal.open)modal.showModal();
 $('.modalContent').scrollTop=0;
 modal.querySelector('[autofocus]')?.focus();renderPlayer()
}
function closeModal(){
 if(viewType==='buddy'&&!lastPanel)cancelVoice();
 detachPlayer();if(modal.open)modal.close();viewType='';renderPlayer()
}
function openSettings(focus=''){
 show('settings',i('settings')+'偏好设置',`<form id="prefs">\n ${reminderPanel()}
 ${btn('voiceSettings','伙伴与语音',i('paw-print',17)+'伙伴与语音'+i('chevron-right',15),'settingRow')}
 ${canShare?btn('watch','本机关注',i('book-open',17)+'本机关注'+i('chevron-right',15),'settingRow'):''}
 ${briefPrefs()}<label>怎么称呼你<input name="name" value="${esc(prefs.name||user)}" placeholder="你的昵称" maxlength="16"></label>
 <label class="inline">打开期间自动刷新<select name="period">${[15,30,60,0].map(n=>`<option value="${n}" ${prefs.refresh===n?'selected':''}>${n?n+' 分钟':'仅手动'}</option>`).join('')}</select></label>
 ${btn('sources','管理订阅源',i('rss',17)+'管理订阅源 <small>'+enabled().length+' 个已启用</small>'+i('chevron-right',15),'settingRow')}
 ${canShare?btn('phone','连接手机',i('smartphone',17)+'连接手机'+i('chevron-right',15),'settingRow'):''}
 ${canShare?btn("model","模型设置",i("brain-circuit",17)+"模型设置"+i("chevron-right",15),"settingRow"):""}
 <p class="hint privacy">${settingsNameEsc()} v0.7 · 偏好、待办与收藏仅保存在当前设备。<br>订阅内容和封面由对应媒体提供。</p>
 <button class="primary full" type="submit">保存设置</button></form>`);
 previewReminder($('#prefs'));initInterests($('#prefs'),focus)
}
function openSources(){
 show('sources',i('rss')+'管理订阅源',`<form id="subscriptions"><p class="hint">选择要汇总的来源。更新失败时会保留上次成功读取的内容。</p>
 ${sources.map(s=>{
  const f=feeds[s.ID],err=failed.includes(s.ID);
  return `<label class="source"><input type="checkbox" name="source" value="${s.ID}" ${prefs.disabled.includes(s.ID)?'':'checked'}><span>${esc(s.Name)}
  <small>${err?'未能更新 · ':''}${f?fmtDate(f.Fetched)+' '+fmtTime(f.Fetched)+' · '+f.Items.length+' 条':loading?'更新中':'暂无本地记录'}</small></span>
  ${btn('url','查看订阅地址',i('external-link',16),'icon',s.URL)}</label>`
 }).join('')}
 <button type="submit" class="primary full">保存并更新</button></form>`)
}
function showArticle(a){
 if(a?.focus)return openFocus(a);
 if(!a)return;
 displayed=a;refs.set(a.URL,a);
 show('article',i('book-open')+'资讯摘要',`<h3>${esc(a.Title)}</h3>${meta(a)}
 ${a.Image?`<img class="cover" src="${esc(a.Image)}" referrerpolicy="no-referrer" alt="">`:''}
 <p class="summary">${esc(a.Summary||'来源未提供摘要，请前往原文阅读。')}</p>
 <div class="hint">${new Date(a.Date).toLocaleString('zh-CN')} 发布 · 摘自 ${esc(srcName(a))}</div>
 <div class="actions">${readArticleButton()}${btn('bookmark','收藏',i('bookmark',17)+(isSaved(a.URL)?'已收藏':'收藏'),isSaved(a.URL)?'marked subtle':'subtle',a.URL)}
 ${btn('url','阅读原文','阅读原文'+i('arrow-up-right',16),'primary',a.URL)}</div>`,true)
}
function showDigest(){showReport(todaysReport())}
function managePins(){
 const scroll=$('.pinList')?.scrollTop||0;
 const list=pinned();
 const ordered=[...list,...apps().filter(a=>!list.includes(a))];
 show('editPins',i('pin')+'常用应用',`<p class="hint">按选择顺序显示，最多固定 8 个。再次点按可取消固定。</p>
 <div class="pinList apps">${ordered.map(a=>appTile(a,true)).join('')}</div>
 <div class="actions">${btn('resetPins','恢复默认','恢复默认','subtle')}${btn('close','完成','完成（'+list.length+'/8）','primary')}</div>`,true);
 $('.pinList').scrollTop=scroll
}
async function phonePanel(){
 let qr='';
 if(phone&&desktop)qr=await native('qr',phone);
 show('phone',i('smartphone')+'连接手机',phone?
 `<div class="pair">${qr?`<img src="${qr}" alt="手机访问二维码">`:''}
 <strong>${qr?'用手机相机扫描二维码':'在手机浏览器打开以下地址'}</strong>
 <p class="hint">请连接同一个 Wi-Fi，并保持本机个人助理运行。关闭访问后，重新连接需要使用新地址。</p>
 <input readonly value="${esc(phone)}" aria-label="手机访问地址">
 ${btn('stopPhone','关闭手机访问','关闭手机访问','subtle full')}</div>`:
 `<p class="summary">在同一 Wi-Fi 下，用手机浏览器阅读资讯、记录待办。手机有独立的收藏和偏好，无法访问电脑应用或个人数据。</p>
 <p class="hint">只在可信的私人网络中开启。使用局域网 HTTP，持有临时链接的人可以访问公开资讯页面。退出个人助理时自动关闭。</p>
 ${btn('startPhone','开启手机访问',i('smartphone',16)+'开启手机访问','primary full')}`)
}
function search(){
 show('search',i('search')+'快速搜索',`<input id="query" placeholder="搜索岗位、论文、资讯和应用，或输入「待办 买牛奶」" autocomplete="off" autofocus maxlength="140"><div id="results"></div>`,true);
 searchResults('')
}
function searchResults(value){
 const q=value.trim().toLowerCase(),match=s=>s.toLowerCase().includes(q);
 const name=q.replace(/^(打开|启动)\s*/,'');
 let results=[];
 const add=(action,title,symbol,id='',tag='')=>results.push({action,title,symbol,id,tag});
 if(/^待办[:：\s]+.+/.test(q)){
  const text=value.trim().replace(/^待办[:：\s]+/,'');
  add('addTask','添加待办「'+text+'」','plus',text)
 }
 if(!q||match('今日简报'))add('digest','查看今日简报','sparkles');
 (q?apps().filter(a=>[a.Name,a.Base].some(s=>s&&s.toLowerCase().includes(name))).slice(0,9):pinned()).forEach(a=>add('launch',a.Name,'layout-grid',a.ID,a.url?'网页':'应用'));
 if(q){
  boardSearch(q,add);
  tasks.filter(t=>match(t.title)).slice(0,6).forEach(t=>add('editTask',t.title,'circle-check-big',t.id,'待办'));
  const visited=new Set();
  [...saved,...articles()].filter(a=>match(a.Title)||match(srcName(a))||match(topics[a.Topic][0])).slice(0,40).forEach(a=>{
   if(visited.has(a.URL))return;visited.add(a.URL);refs.set(a.URL,a);
   add('article',a.Title,'newspaper',a.URL,srcName(a))
  });
  if(!results.length)add('addTask','添加待办「'+value.trim()+'」','plus',value.trim())
 }
 $('#results').innerHTML=results.map(({action,title,symbol,id,tag})=>btn(action,title,i(symbol,17)+`<span>${esc(title)}</span><small>${esc(tag)}</small>`,'result',id)).join('')
}
async function openURL(url){
 if(!/^https:\/\//i.test(url))return toast('只支持 HTTPS 链接');
 if(desktop)await native('link',url);
 else window.open(url,'_blank','noopener,noreferrer')
}
function editTask(id){
 const task=tasks.find(t=>t.id===id);
 if(!task)return;
 show('editTask',i('pencil')+'编辑待办',`<form id="editTask" data-id="${esc(id)}"><input name="title" value="${esc(task.title)}" required autofocus maxlength="140"><div class="actions">${btn('removeTask','删除待办','删除','subtle danger',id)}<button type="submit" class="primary">保存</button></div></form>`)
}
const key=()=>Date.now().toString(36)+Math.random().toString(36).slice(2);
function addTask(title){
 if(!title.trim())return;
 tasks.unshift({id:key(),title:title.trim(),done:false});save('tasks',tasks);render()
}
async function loadApps(){
 if(desktop){
  const data=await native('list');
  user=data.name;installed=data.apps.sort((a,b)=>a.Name.localeCompare(b.Name,'zh-CN'))
 }
 if(session){
  const result=await control('status');
  canShare=true;phone=result.address;localCLI=result.model;hasCLI=result.codex;syncBuddy();
  void refreshSubscriptions(result.watchConfigured);
  if(result.platform==='windows')installed=result.apps||[]
 }
 render()
}
async function refresh(manual=false){
 if(loading){if(manual)toast('正在更新资讯');return}
 loading=true;failed=[];renderSide();renderTop();
 const old=lastTime();
 try{
  sources=await api('sources');save('sources',sources);
  const feedList=enabled();
  let pending;
  await Promise.all(feedList.map(async s=>{
   try{
    feeds[s.ID]=await api('feed/'+s.ID);
    if(!old&&!pending)pending=setTimeout(()=>{render();pending=null},250)
   }catch{failed.push(s.ID)}
  }));
  clearTimeout(pending);
  save('feeds',feeds);
  if(manual)toast(failed.length?status():`已更新，共 ${articles().length} 条资讯`);
 }catch{failed=enabled().map(s=>s.ID);toast('本地资讯服务未连接，请重新打开个人助理')}
 finally{
  loading=false;nextUpdate=Date.now()+prefs.refresh*60000;
  render();
  if(viewType==='digest'&&displayed?.day===currentDay()&&!dailyFile.includes(displayed)&&!modelBusy)showDigest();
  if(refreshing){refreshing=false;refresh(true)}
 }
}
async function act(action,id){
 switch(action){
  case 'nav':nav(id);break;
  case 'topic':nav('news',id);break;
  case 'moreNews':nav('news',filter);break;
  case 'more':count+=24;render();break;
  case 'filter':filter=id;count=24;render();break;
  case 'close':closeModal();break;
  case 'refresh':refresh(true);updateBoards(true);break;
  case 'search':search();break;
  case 'settings':openSettings();break;
  case 'sources':openSources();break;
  case 'digest':showDigest();break;
  case 'buddy':openBuddy();break;
  case 'voiceSettings':voiceSettings();break;
  case 'voicePause':await pauseVoice();break;
  case 'voiceStop':await audioOp('stopSpeech');break;
  case 'resetPet':await petSet('reset');$('#voiceError').textContent='已移回屏幕右下角。';break;
  case 'previewVoice':await previewVoice(id);break;
  case 'qwenUnload':await unloadQwen();break;
  case 'readToday':await readDaily();break;
  case 'readReportAloud':await readDaily(displayed);break;
  case 'readArticle':{
   const a=displayed,ai=$('#analysisText .machine b')?.nextSibling?.textContent;
   if(a?.Title)await speakText(ai||[a.Title,a.Summary].filter(Boolean).join('。'),a.Title);break
  }
  case 'article':showArticle(refs.get(id)||articles().find(a=>a.URL===id)||saved.find(a=>a.URL===id));break;
  case 'url':await openURL(id);break;
  case 'bookmark':{
   const a=refs.get(id);if(!a)return;
   const exists=isSaved(id);
   if(exists)saved=saved.filter(x=>x.URL!==id);else saved.unshift(a);
   save('saved',saved);
   if(active==='saved'&&topics[filter]&&!saved.some(x=>x.Topic===filter))filter='all';
   render();if(viewType==='article')showArticle(a);
   else toast(exists?'已取消收藏':'已保存至我的收藏');break
  }
  case 'rescan':await loadApps();toast('应用库已更新');break;
  case 'launch':{
   const a=apps().find(a=>a.ID===id);
   if(!a) return;
   closeModal();
   if(a.url)await openURL(a.url);
   else if(desktop)await native('launch',id);
   else await control('open?id='+encodeURIComponent(id));
   break
  }
  case 'editPins':managePins();break;
  case 'resetPins':prefs.pins=null;save('prefs',prefs);managePins();render();break;
  case 'pin':{
   const ids=pinned().map(a=>a.ID);
   if(!ids.includes(id)&&ids.length>=8){
    $('.modalContent .hint').textContent='常用应用已满，请先取消固定一个应用。';return
   }
   prefs.pins=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];
   save('prefs',prefs);managePins();render();break
  }
  case 'link':show('link','添加网页快捷方式',`<form id="newLink"><label>名称<input name="name" maxlength="20" required autofocus></label><label>网址<input name="link" placeholder="https://example.com" maxlength="500" required></label><p class="hint" id="err">仅支持 HTTPS 网页。</p><button class="primary full" type="submit">添加到应用库</button></form>`);break;
  case 'removeLink':prefs.links=prefs.links.filter(a=>a.ID!==id);if(prefs.pins)prefs.pins=prefs.pins.filter(x=>x!==id);save('prefs',prefs);render();break;
  case 'editTask':editTask(id);break;
  case 'addTask':closeModal();addTask(id);toast('已加入待办清单');break;
  case 'done':{
   const t=tasks.find(t=>t.id===id);if(t)t.done=!t.done;
   save('tasks',tasks);render();if(viewType==='digest')showReport(displayed);break
  }
  case 'removeTask':{
   const t=tasks.find(t=>t.id===id);if(!t)return;
   show('delete','删除这项待办？',`<p class="summary">${esc(t.title)}</p><div class="actions">${btn('close','取消','取消','subtle')}${btn('deleteTask','确认删除','删除','primary danger',id)}</div>`);break
  }
  case 'deleteTask':tasks=tasks.filter(t=>t.id!==id);save('tasks',tasks);closeModal();render();break;
  case 'phone':await phonePanel();break;
  case 'startPhone':
  case 'stopPhone':{
   const result=await control('mobile/'+(action==='startPhone'?'start':'stop'));
   if(result.error){$('.modalContent .hint').textContent=result.error;return}
   phone=result.address;renderSide();await phonePanel();break
  }
  default:await briefAction(action,id)
 }
}
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-act]');
 if(el)act(el.dataset.act,el.dataset.id).catch(()=>{if(modal.open)closeModal();toast('操作失败，请检查连接或重新打开个人助理')});
 if(ev.target===modal){
  const rect=modal.getBoundingClientRect();
  if(ev.clientX<rect.left||ev.clientX>rect.right||ev.clientY<rect.top||ev.clientY>rect.bottom)closeModal()
 }
});
modal.addEventListener('cancel',e=>{e.preventDefault();closeModal()});
document.addEventListener('error',ev=>{if(ev.target.tagName==='IMG')ev.target.hidden=true},true);
document.addEventListener('input',ev=>{if(ev.target.id==='query')searchResults(ev.target.value)});
document.addEventListener('keydown',ev=>{
 if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==='k'){ev.preventDefault();search()}
 if(viewType==='search'&&!ev.isComposing){
  if(ev.key==='Enter'&&ev.target.id==='query')$('#results .result')?.click();
  if(['ArrowDown','ArrowUp'].includes(ev.key)){
   const options=Array.from(modal.querySelectorAll('#query,.result'));
   const j=options.indexOf(ev.target);
   ev.preventDefault();options[Math.max(0,Math.min(options.length-1,j+(ev.key==='ArrowUp'?-1:1)))].focus()
  }
 }
});
document.addEventListener('submit',ev=>{
 ev.preventDefault();
 const form=ev.target,d=new FormData(form);
 switch(form.id){
  case 'voiceForm':saveVoice().catch(()=>{$('#voiceError').textContent='未能保存设置。'});break;
  case 'modelForm':saveModel().catch(()=>{$('#testMsg').textContent='未能保存凭据，请检查钥匙串权限。'});break;
  case 'prefs':void savePreferences(form,d);break;
  case 'subscriptions':{
   if(!d.getAll('source').length){$('.modalContent .hint').textContent='请至少选择一个订阅源。';return}
   prefs.disabled=sources.map(s=>s.ID).filter(id=>!d.getAll('source').includes(id));save('prefs',prefs);closeModal();render();
   if(loading)refreshing=true;else refresh(true);break
  }
  case 'newLink':{
   try{
    const raw=d.get('link').trim();
    const u=new URL(raw.includes('://')?raw:'https://'+raw);
    if(u.protocol!=='https:'||!u.hostname||u.username||u.password||!d.get('name').trim())throw Error();
    prefs.links.push({ID:'custom-'+key(),Name:d.get('name').trim(),url:u.href});
    save('prefs',prefs);closeModal();render()
   }catch{$('#err').textContent='请填写名称和有效的 HTTPS 网址。'}
   break
  }
  case 'taskForm':form.reset();addTask(d.get('task'));$('#taskForm input')?.focus({preventScroll:true});break;
  case 'editTask':{
   const t=tasks.find(t=>t.id===form.dataset.id);
   if(!t||!d.get('title').trim())return;
   t.title=d.get('title').trim();save('tasks',tasks);closeModal();render();break
  }
 }
});
function tick(){
 if(document.hidden||loading)return;
 if(prefs.refresh&&Date.now()>=nextUpdate)Promise.allSettled([refresh(),updateBoards()]).then(afterLoad);
 else if(!modal.open){renderTop();if(active==='home')$('.hero').outerHTML=hero(articles())}
}
document.addEventListener('visibilitychange',tick);
setInterval(tick,60000);
setInterval(()=>checkDaily(),20000);
prepareBrief();
prepareBuddy();
render();
Promise.allSettled([loadApps().catch(()=>toast('无法读取应用库，可使用网页快捷方式')),refresh(),startBrief()]).then(afterLoad);
