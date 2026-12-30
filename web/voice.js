'use strict';
// Only voice preferences persist. No audio, transcripts or chat logs are archived.
let petConfig={enabled:false,size:112},audioPrefs={},utterance=null;
let stream='idle',nowReading='',recognitionMode='',voiceHint='',draftSerial=0;
let responseText='',responseLabel='',responseAction=null,replyEpoch=0,queryRunning=false;
let buddyQuestion='',listeningTimeout;
const autoChat=()=>canShare&&(modelSettings.chat??(modelSettings.provider==='codex'&&hasCLI));
let delight=false,delightTimer,lastPanel=false;
let preparingText='',readingQwen=false;
const capturing=()=>['waiting','listening','finishing'].includes(stream);
const playing=()=>['preparing','speaking','paused'].includes(stream);
const speechStatus=()=>stream==='preparing'?preparingText:stream==='paused'?'已暂停':'正在朗读';
const canSpeak=()=>!!desktop||!!(window.speechSynthesis&&window.SpeechSynthesisUtterance);
const mood=()=>capturing()?'listen':stream==='speaking'?'talk':delight?'joy':'';
function cheer(){
 delight=true;clearTimeout(delightTimer);
 delightTimer=setTimeout(()=>{delight=false;syncBuddy()},2000)
}
function answer(text,label='',action=null){
 replyEpoch++;responseText=text;responseLabel=label;responseAction=action;voiceHint='';
 syncBuddy()
}
function greet(){
 const n=nPending();
 answer('今天想先看什么？'+(n?'你还有 '+n+' 项待办。':'')+'\n可以让我挑篇论文，也可以说「打开微信」或「待办 读论文」。','看看今日简报 →',showDigest)
}
function syncBuddy(transcript=''){
 const state={
  mood:mood(),canRead:canSpeak(),playing:playing(),preparing:stream==='preparing',paused:stream==='paused',capturing:capturing(),
  status:stream==='waiting'?'等待语音授权…':stream==='finishing'?'正在转写…':capturing()?(recognitionMode==='network'?'Apple 联网识别中':'本机正在听…'):stream==='preparing'?clip(preparingText,24):playing()?speechStatus()+' · '+clip(nowReading,16):'你的个人助理',
  mic:!!desktop,text:responseText,question:buddyQuestion,label:responseLabel,
  tip:capturing()?'再点麦克风结束，确认文字后发送':queryRunning?'正在等模型回复，可以先收起窗口':voiceHint,
  mode:autoChat()?'普通问题发给 '+(modelSettings.provider==='codex'?'Codex':providers[modelSettings.provider]?.[0])+' · 指令本机处理':canShare?'本机模式 · 点「问模型」才联网':'指令在当前设备处理',
  canAsk:canShare&&!capturing(),busy:queryRunning,transcript,serial:transcript?++draftSerial:draftSerial
 };
 if(viewType==='buddy'&&modal.open)window.renderBuddy(state);
 if(desktop)native('buddySync',JSON.stringify(state)).catch(()=>{});
 for(const img of document.querySelectorAll('.heroPet img,.reportKitten')){
  const src='kitten.svg#'+state.mood;if(img.getAttribute('src')!==src)img.src=src
 }
 renderPlayer()
}
function renderPlayer(){
 const holder=$('#playback');
 if(!holder)return;
 if(!playing()||viewType==='buddy'){holder.hidden=true;return}
 const parent=modal.open?modal:document.body;
 if(holder.parentNode!==parent)parent.append(holder);
 holder.hidden=false;
 holder.innerHTML=`<img src="kitten.svg#${mood()}" alt=""><div><small role="status">${esc(speechStatus())}</small><strong>${esc(clip(nowReading,19))}</strong></div>
 ${iconBtn('voicePause',stream==='paused'?'继续朗读':'暂停朗读',stream==='paused'?'play':'pause')}
 ${iconBtn('voiceStop','停止朗读','square')}`;
 holder.querySelector('[data-act="voicePause"]').disabled=stream==='preparing'
}
function detachPlayer(){
 clearTimeout(qwenWatch);
 const el=$('#playback');if(el&&el.parentNode===modal)document.body.append(el)
}
function openBuddy(){
 if(lastPanel)cancelVoice();
 lastPanel=false;
 if(desktop)native('pet','dismiss').catch(()=>{});
 if(!responseText)greet();
 detachPlayer();viewType='buddy';modal.className='buddyDialog';
 modal.innerHTML='<div id="buddy"></div>';
 if(!modal.open)modal.showModal();
 syncBuddy();$('#buddy input').focus({preventScroll:true})
}
function receiveVoice(e){
 const text=e.text||'';
 if(['final','error','idle'].includes(e.type))clearTimeout(listeningTimeout);
 switch(e.type){
  case 'finishing':
   if(capturing()){stream='finishing';syncBuddy()}return;
  case 'partial':case 'listening':
   if(!capturing())return;
   if(e.mode)recognitionMode=e.mode;
   if(stream!=='finishing')stream='listening';
   syncBuddy(text);return;
  case 'final':
   if(!capturing())return;
   stream='idle';
   if(!text.trim()){answer('没有听清，请再试一次，或用键盘输入。');return}
   voiceHint=autoChat()?'确认后按回车 · 普通问题会发给模型':'确认文字后，点 ↑ 或按回车发送';syncBuddy(text);return;
  case 'error':
   stream='idle';
   if(viewType==='voice'&&$('#voiceError'))$('#voiceError').textContent=text;
   else if(viewType==='buddy'||lastPanel)answer(text);
   else toast(text);
   break;
  case 'preparing':stream='preparing';preparingText=text||'正在准备本地语音…';break;
  case 'idle':case 'speaking':case 'paused':stream=e.type;break;
  default:return
 }
 if(desktop&&viewType==='voice')refreshQwenStatus();
 syncBuddy()
}
async function audioOp(op,extra={}){
 try{
  if(desktop){await desktop.postMessage({op,id:'',...extra});return}
  if(!canSpeak())throw Error('此设备暂不支持朗读。');
  const synth=window.speechSynthesis;
  if(op==='speak'){
   utterance=null;synth.cancel();
   const line=utterance=new SpeechSynthesisUtterance(extra.id);
   const selected=synth.getVoices().find(x=>x.voiceURI===extra.voice);
   line.lang=selected?.lang||'zh-CN';if(selected)line.voice=selected;
   line.rate=Number(extra.rate);
   line.onend=()=>{if(utterance===line){utterance=null;receiveVoice({type:'idle'})}};
   line.onerror=()=>{if(utterance===line){utterance=null;receiveVoice({type:'error',text:'未能播放，请检查设备声音与中文语音包。'})}};
   synth.speak(line);receiveVoice({type:'speaking'})
  }else if(op==='pauseSpeech'){synth.pause();receiveVoice({type:'paused'})}
  else if(op==='resumeSpeech'){synth.resume();receiveVoice({type:'speaking'})}
  else if(op==='stopSpeech'){utterance=null;synth.cancel();receiveVoice({type:'idle'})}
 }catch(err){receiveVoice({type:'error',text:err?.message||'语音暂不可用，请检查系统权限。'})}
}
async function speakText(text,label='今日简报',prefs=audioPrefs,role='report'){
 if(!text?.trim())return;
 if(desktop&&!qwenStatus)await refreshQwenStatus();
 nowReading=label;
 readingQwen=!!(desktop&&qwenStatus?.available&&prefs.engine!=='system');
 const voice=readingQwen?'qwen:'+qwenSpeaker(prefs,role):prefs.voice||'';
 return audioOp('speak',{id:text.replace(/https?:\/\/\S+/g,'').slice(0,9000),rate:String(prefs.rate||1),voice})
}
function pauseVoice(){
 if(stream==='speaking'||stream==='paused')return audioOp(stream==='paused'?'resumeSpeech':'pauseSpeech')
}
function cancelVoice(){
 if(!capturing())return;
 clearTimeout(listeningTimeout);
 stream='idle';syncBuddy();return audioOp('cancelListen')
}
async function toggleListen(){
 if(!desktop)return;
 if(stream==='waiting')return cancelVoice();
 if(capturing()){stream='finishing';syncBuddy();return audioOp('stopListen')}
 stream='waiting';recognitionMode='';voiceHint='';syncBuddy();
 listeningTimeout=setTimeout(()=>{if(capturing()){cancelVoice();answer('没有收到听写结果。请检查麦克风与语音识别权限，或用键盘输入。')}},85000);
 return audioOp('listen',{allowNetwork:audioPrefs.network?'1':'0'})
}
function readDaily(r=todaysReport()){
 if(!r?.entries?.length){answer('正在等本期资料。稍后点「听简报」再试。');return toast('本期内容还在准备中')}
 return speakText(reportSpeechText(r),r.day===currentDay()?'今日简报':r.day+' 简报')
}
function readArticleButton(){
 return btn('readArticle','朗读摘要',i('volume-2',16)+'朗读','subtle')
}
async function petSet(op){
 if(!desktop)return;
 petConfig=await native('pet',op)
}

// The native bridge owns the model lifecycle. Reading status never starts it.
let qwenStatus=null,qwenWatch,qwenRevision=0;
const qwenSpeakers=[
 ['Vivian','十三 · Vivian · 普通话'],['Serena','苏瑶 · Serena · 普通话'],
 ['Uncle_Fu','傅叔 · 普通话'],['Dylan','Dylan · 北京话'],['Eric','Eric · 四川话'],
 ['Ryan','Ryan · 英语'],['Aiden','Aiden · 英语'],['Ono_Anna','Ono Anna · 日语'],['Sohee','Sohee · 韩语']
];
function qwenSpeaker(prefs,role){
 const saved=prefs[role+'Voice'];
 return qwenSpeakers.some(([id])=>id===saved)?saved:role==='buddy'?'Vivian':'Serena'
}
function qwenVoiceRow(role,title){
 const selected=qwenSpeaker(audioPrefs,role);
 const options=qwenSpeakers.map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join('');
 return `<div class="voiceRow">
  <label for="${role}Voice">${title}</label>
  <select id="${role}Voice" name="${role}Voice">${options}</select>
  ${btn('previewVoice','试听'+title,i('volume-2',15)+'试听','subtle',role)}
 </div>`
}
function mountQwenSettings(form){
 const panel=form.querySelector('#qwenFields');
 panel.innerHTML=`<label class="inline">朗读引擎<select name="engine">
   <option value="qwen">Qwen3-TTS 1.7B · 本机</option>
   <option value="system">系统语音</option>
  </select></label>
  <div class="qwenRows">
   ${qwenVoiceRow('buddy','小橘对话')}
   ${qwenVoiceRow('report','每日简报')}
   <p class="hint">论文和资讯也用简报音色。点击朗读或试听才会在本机合成。</p>
  </div>
  <div class="qwenRuntime">
   <div><b role="status"></b><small>空闲 ${Number(qwenStatus.idleSeconds)||60} 秒自动释放内存</small></div>
   ${btn('qwenUnload','释放本地语音模型','释放内存','moreLink')}
  </div>`;
 form.elements.engine.value=audioPrefs.engine==='system'?'system':'qwen';
 form.elements.engine.addEventListener('change',()=>toggleVoiceEngine(form))
}
function toggleVoiceEngine(form){
 const local=qwenStatus.available&&form.elements.engine?.value==='qwen';
 form.querySelector('#qwenFields').hidden=!qwenStatus.available;
 form.querySelector('.qwenRows').hidden=!local;
 form.querySelector('.systemVoice').hidden=local;
 form.querySelector('.actions [data-act="previewVoice"]').hidden=local
}
async function refreshQwenStatus(){
 if(!desktop)return;
 clearTimeout(qwenWatch);
 const revision=++qwenRevision;
 let status;
 try{status=await native('qwenStatus')}catch{status={available:false}}
 if(revision!==qwenRevision)return;
 qwenStatus=status||{available:false};
 const form=$('#voiceForm');
 if(!form||!modal.open||viewType!=='voice')return;
 if(qwenStatus.available&&!form.elements.engine)mountQwenSettings(form);
 if(!form.elements.engine)return;
 toggleVoiceEngine(form);
 if(!qwenStatus.available)return;
 const state=form.querySelector('.qwenRuntime');
 const active=readingQwen&&playing();
 state.classList.toggle('loaded',qwenStatus.loaded||active);
 state.querySelector('b').textContent='本地模型 · '+(active&&stream==='preparing'?'准备中':qwenStatus.loaded?'已加载':'未加载');
 const unload=state.querySelector('button');
 unload.disabled=!qwenStatus.loaded&&!active;
 unload.textContent=active?'停止并释放':'释放内存';
 unload.setAttribute('aria-label',unload.textContent);
 // Stop observing on dismissal, page hide, or the native idle unload.
 if(qwenStatus.loaded&&!active&&!document.hidden)qwenWatch=setTimeout(refreshQwenStatus,3000)
}
async function unloadQwen(){
 const button=$('#voiceForm [data-act="qwenUnload"]');
 if(!desktop||!button||button.disabled)return;
 button.disabled=true;
 try{
  if(readingQwen&&playing())await audioOp('stopSpeech');
  await native('qwenUnload')
 }catch{
  if(button.isConnected)$('#voiceError').textContent='未能释放模型，请稍后再试。'
 }finally{await refreshQwenStatus()}
}
function previewVoice(role){
 $('#voiceError').textContent='';
 const report=role==='report';
 return speakText(report?'今天的简报准备好了，一起看看最新动态。':'你好，我是小橘。今天的重点已经准备好啦。',
  report?'每日简报试听':role==='buddy'?'小橘对话试听':'声音试听',prefsFromVoice(),report?'report':'buddy')
}
function prefsFromVoice(){
 const f=$('#voiceForm').elements;
 const prefs={...audioPrefs,voice:f.voice.value,rate:Number(f.speed.value),network:!!f.network?.checked};
 if(f.engine)Object.assign(prefs,{engine:f.engine.value,buddyVoice:f.buddyVoice.value,reportVoice:f.reportVoice.value});
 return prefs
}
function voiceSettings(){
 const v=audioPrefs;
 show('voice',i('paw-print')+'伙伴与语音',`<form id="voiceForm">
  <div class="petIntro"><img src="kitten.svg#joy" alt=""><div><b>我叫小橘</b>
  <p>${desktop?'点我聊天，拖动换位置，右键打开菜单。关闭主窗口后我也能陪你，按 ⌘Q 一起退出。':'点首页的小橘聊天，输入「查待办」或「推荐论文」就能开始。'}</p></div></div>
  ${desktop?`<label class="toggle">在桌面显示小橘<input name="showPet" type="checkbox" ${petConfig.enabled?'checked':''}></label>
  <label class="inline">伙伴大小<select name="petSize">${[82,112,148].map((s,j)=>`<option value="${s}" ${petConfig.size===s?'selected':''}>${['小巧','标准','大号'][j]}</option>`).join('')}</select></label>
  ${btn('resetPet','移回右下角',i('refresh-cw',14)+'移回右下角','moreLink')}`:''}
  ${desktop?'<div id="qwenFields" hidden></div>':''}
  <label class="systemVoice">朗读声音<select name="voice"><option value="">系统普通话</option></select></label>
  <label class="inline">语速<select name="speed">${[.75,.9,1,1.15,1.3,1.5].map(n=>`<option value="${n}" ${n===(v.rate||1)?'selected':''}>${n} 倍</option>`).join('')}</select></label>
  ${desktop?`<label class="toggle">允许 Apple 联网识别<input type="checkbox" name="network" ${v.network?'checked':''}></label>
  <p class="hint" id="inputStatus" role="status"></p>
  <p class="hint">点麦克风后才听写，最多 15 秒，文字由你确认发送。默认仅用本机识别。开启后，缺少离线语音包时音频可能发给 Apple。</p>`:'<p class="hint">朗读由浏览器提供，部分声音可能需要联网。桌面悬浮与听写仅在 Mac 版提供。</p>'}
  <p id="voiceError" role="status" class="hint"></p>
  <div class="actions">${btn('previewVoice','试听',i('volume-2',16)+'试听','subtle')}<button class="primary" type="submit">保存设置</button></div></form>`);
 const select=$('#voiceForm [name=voice]');
 if(desktop){
  const info=$('#inputStatus');
  native('inputStatus').then(s=>{if(info.isConnected&&typeof s==='string')info.textContent=s}).catch(()=>{})
 }
 if(v.voice)select.add(new Option('已选声音',v.voice,false,true));
 if(desktop)refreshQwenStatus();
 const load=async()=>{
  const voices=desktop?await native('voices'):(window.speechSynthesis?.getVoices()||[]).filter(v=>/^zh/i.test(v.lang)).map(v=>({id:v.voiceURI,name:v.name,lang:v.lang}));
  if(!select.isConnected)return;
  const selected=select.value;
  select.length=1;
  for(const a of voices.sort((a,b)=>a.lang.localeCompare(b.lang)))select.add(new Option(a.name+' · '+a.lang,a.id,false,a.id===selected));
  if(selected&&!voices.some(a=>a.id===selected))select.add(new Option('已选声音',selected,false,true))
 };
 if(!desktop)window.speechSynthesis?.addEventListener('voiceschanged',load,{once:true});
 load().catch(()=>{})
}
async function saveVoice(){
 const v=prefsFromVoice(),f=$('#voiceForm').elements;
 if(desktop){
  const enabled=f.showPet.checked;
  await petSet(f.petSize.value);await petSet(enabled?'on':'off')
 }
 audioPrefs=v;save('voice',v);
 if(viewType==='voice')closeModal();toast('已保存伙伴与语音设置')
}
