'use strict';
// Documents, prompts and narration drafts live in memory only.
let filmDraft=null,selectedPaper=null;
function openPaperFilm(paper){
 if($('#studio')){leaveStudio();$('#page').replaceChildren()}
 selectedPaper=paper||filmRows()[0]||null;studioKind='film';nav('studio')
}
function shortText(value,max){return Array.from(String(value||'').trim()).slice(0,max).join('')}
function filmRows(){
 return rowsFor('papers').filter(p=>p.Title&&p.Summary).slice().sort((a,b)=>b.Date-a.Date)
}
function paperMaterial(p){
 return {title:p.Title,text:p.Summary,ref:[p.Metric||p.Source,p.Date?datestr(p.Date):''].filter(Boolean).join('   /   '),url:p.URL,kind:'paper'}
}
function blankFilm(){
 return {depth:'auto',sources:[],scenes:[],duration:[],seconds:0,scope:'论文摘要',voice:desktop?(audioPrefs.engine==='system'?'system':audioPrefs.reportVoice==='Vivian'?'qwen:Vivian':'qwen:Serena'):'silent'}
}
function filmMode(){
 if(!$('#filmGenerate'))return;
 $('#filmModel').textContent=canShare?studioName()+' · 模型设置':'仅本机摘句';
 $('#filmModel').disabled=!canShare||studioLive.busy||studioLive.exporting;
 $('#filmGenerate').disabled=!canShare||studioLive.busy||studioLive.exporting;
 if(!studioLive.busy&&!studioLive.exporting&&$('#filmPapers')&&studioLive.listKey!==filmRows().map(p=>p.URL).join('|'))filmPicker(studioLive)
}
function filmLock(s){
 if(s!==studioLive)return;
 const locked=s.busy||s.exporting;
 for(const el of document.querySelectorAll('#studio button,#studio textarea,#studio select,#studio input')){
  el.disabled=!!locked&&el.dataset.sk!=='cancel'
 }
 $('#filmExport').disabled=$('#skPause').disabled=$('#filmSave').disabled=!!locked||!s.d.scenes.length;
 $('#filmTimeline').disabled=!!locked||!s.d.scenes.length;
 for(const b of document.querySelectorAll('[data-depth]'))b.setAttribute('aria-pressed',b.dataset.depth===s.d.depth?'true':'false');
 for(const b of document.querySelectorAll('[data-insert]'))b.disabled=!!locked||s.d.scenes.length>=filmMaxScenes;
 for(const b of document.querySelectorAll('[data-remove]')){
  const src=s.d.scenes[+b.dataset.remove]?.source;
  b.disabled=!!locked||s.d.scenes.filter(x=>x.source===src).length<2
 }
 $('#filmExpand').hidden=!canShare||!articleID(s.d);
 $('#filmGenerate').textContent=s.busy?'正在整理讲稿…':'生成中文讲稿';
 filmMode()
}
function filmPicker(s){
 const rows=filmRows(),current=s.d.sources[0]?.url;
 s.rows=rows;s.listKey=rows.map(p=>p.URL).join('|');
 $('#filmPapers').innerHTML='<option value="">选择一篇论文或导入文件</option>'+
 (rows.length>1?'<option value="recent">最近 '+Math.min(rows.length,3)+' 篇 · 合集</option>':'')+
 rows.map((a,j)=>`<option value="${j}">${esc((a.Date?datestr(a.Date)+' · ':'')+a.Title)}</option>`).join('');
 const index=rows.findIndex(p=>p.URL&&p.URL===current);
 $('#filmPapers').value=s.d.sources.length>1?'recent':index>=0?String(index):'';
 if(!s.d.sources.length&&rows.length&&!$('#filmText').value)chooseMaterial(s,[paperMaterial(rows[0])],'论文摘要')
}
function mountFilm(){
 const d=filmDraft=selectedPaper?blankFilm():filmDraft||blankFilm();
 const s=studioLive={k:'film',d,busy:false,exporting:false,cancel:false,listKey:null};
 $('#page').innerHTML=`<section id="studio" class="film">
 ${studioHeader('film')}
 <div class="skGrid">
  <div class="filmMain">
   <div class="card skStage">
    <div class="skBar"><div class="skTitle"><span></span><strong id="skTitle">论文讲解</strong></div><small id="filmKind"></small></div>
    <div class="skSurface">
     <canvas width="960" height="540" aria-label="讲解视频预览"></canvas>
     <div id="filmBlank">${i('book-open',34)}<strong>从一篇论文开始</strong><span>选取摘要、导入文档或粘贴材料</span></div>
     <div id="skProgress" hidden><span></span><progress max="1"></progress><button data-sk="cancel">取消导出</button></div>
    </div>
    <div class="skBar skPlayback"><div class="skTools"><button id="skPause">播放</button><span id="skClock"></span></div><small id="filmTiming">画面预览 · 960 × 540</small></div>
    <input id="filmTimeline" aria-label="跳转到讲解时间" min="0" max="1" step="0.25" type="range" value="0" disabled>
    <div class="sceneSteps"></div>
    <div id="skMessage" role="status"></div>
    <div class="skBar skExports">
     <button id="filmSave">${i('file-text',16)}保存讲稿</button>
     ${desktop?`<select id="filmVoice" aria-label="导出旁白">${options([['qwen:Serena','苏瑶 · 本机'],['qwen:Vivian','十三 · 本机'],['system','系统中文'],['silent','仅字幕']],d.voice,'')} </select>`:''}
     <button id="filmExport" class="primary">${i('folder-open',16)}${desktop?'导出 MP4':'导出字幕视频'}</button>
    </div>
    <p class="filmHint">${desktop?'导出时在本机合成旁白，并按实际语音长度调整画面。未安装所选音色时使用系统语音。':'浏览器导出无声视频。Mac 应用可加入本机旁白。'}</p>
   </div>
   <section id="filmEditor" class="card" hidden><h2>${i('pencil',17)}核对分镜与讲稿</h2><p class="filmHint">逐镜核对数字、术语和出处。编辑后画面实时更新。</p><div id="filmScenes"></div></section>
  </div>
  <aside class="skForm card">
   <h2>${i('book-open',18)}讲解材料</h2>
   <div class="skBar filmSub"><span>最近收录的论文</span><button id="filmRefresh" title="刷新论文">${i('refresh-cw',15)}刷新</button></div>
   <select id="filmPapers" aria-label="选择论文"></select>
   <div class="skBar filmImports"><button id="filmUpload" class="subtle">${i('folder-open',16)}导入文件</button><button id="filmClear">清空材料</button></div>
   <input id="filmFile" type="file" accept=".txt,.md,text/plain,text/markdown" hidden>
   <small>${desktop?'PDF（可复制文字）、TXT、Markdown':'TXT、Markdown 或粘贴文字'}</small>
   <label for="filmText" class="skBar">文本预览<small id="filmCount"></small></label>
   <textarea id="filmText" spellcheck="false" maxlength="12000" placeholder="在此粘贴摘要或文档片段，最多 12,000 字"></textarea>
   <div id="filmSources"></div>
   <button id="filmExpand" class="moreLink" hidden>从 arXiv 补充正文节选</button>
   <div class="filmPlan">
    <div class="filmDepth" role="group" aria-label="讲解深度">${Object.entries(filmDepths).map(([key,value])=>`<button data-depth="${key}">${value}</button>`).join('')}</div>
    <div id="filmForecast" aria-live="polite"></div>
   </div>
   <button class="subtle full" id="filmExtract">本机摘句 · 无需模型</button>
   <button class="primary full" id="filmGenerate">生成中文讲稿</button>
   <div id="filmConsent" hidden><p></p><div class="skBar"><button id="filmBack">取消</button><button id="filmConfirm" class="primary">确认发送</button></div></div>
   <button id="filmModel" class="moreLink"></button>
   <p class="skNote">材料和分镜仅在本次窗口保留。导入时在本机提取文字，确认后才将所选材料发给模型。请先移除私人信息。</p>
  </aside>
 </div></section>`;
 s.canvas=$('#studio canvas');
 $('#studio').onclick=ev=>{
  const b=ev.target.closest('button');if(!b)return;
  const k=b.dataset.sk;
  if(k==='cancel'){s.cancel=true;if(desktop)native('studioMovieCancel').catch(()=>{});return}
  if(s.busy||s.exporting)return;
  if(k){switchStudio(k);return}
  if(b.dataset.depth){
   if(b.dataset.depth===d.depth)return;
   d.depth=b.dataset.depth;hideConsent();showPlan(d);filmLock(s);
   if(d.mode==='local'&&!d.edited)extractFilm(s);
   else if(d.scenes.length)studioMessage(s,'已保留当前讲稿。重新生成或摘句后应用新深度。');
   return
  }
  if(b.dataset.insert!=null||b.dataset.remove!=null){
   const add=b.dataset.insert!=null,n=+(b.dataset.insert??b.dataset.remove),x=d.scenes[n];
   if(!x)return;
   if(add&&d.scenes.length<filmMaxScenes)d.scenes.splice(n+1,0,{heading:'',source:x.source,script:'',label:'补充'});
   else if(!add&&d.scenes.filter(a=>a.source===x.source).length>1)d.scenes.splice(n,1);
   else return;
   d.edited=true;hideConsent();mountScenes(s);
   const row=Math.min(n+Number(add),d.scenes.length-1);seekFilm(s,row);
   const field=$('.filmScene input[data-row="'+row+'"]');
   if(field){field.focus();field.scrollIntoView({block:'nearest'})}
   return
  }
  if(b.dataset.pos!=null)seekFilm(s,Number(b.dataset.pos))
 };
 $('#filmPapers').onchange=e=>{
  const v=e.target.value;if(!v)return;
  chooseMaterial(s,(v==='recent'?s.rows.slice(0,3):[s.rows[Number(v)]]).map(paperMaterial),'论文摘要')
 };
 $('#filmRefresh').onclick=async()=>{
  studioMessage(s,'正在更新论文…');await syncBoard('papers',true);
  if(studioLive!==s)return;
  filmPicker(s);studioMessage(s,boards.papers?.Stale?'暂时无法更新，仍可导入文档。':'可选 '+s.rows.length+' 篇论文，按投稿时间排列。')
 };
 $('#filmClear').onclick=()=>{chooseMaterial(s,[],'自填材料');$('#filmText').focus()};
 $('#filmUpload').onclick=()=>desktop?importMac(s):$('#filmFile').click();
 $('#filmFile').onchange=e=>loadFilmText(s,e.target.files[0]);
 $('#filmText').oninput=e=>{
  const v=e.target.value;
  if(d.sources.length===1&&d.sources[0].kind!=='paper'){d.sources[0].text=v}
  else {d.sources=[{title:'自填材料',kind:'file',text:v,ref:'文本摘录'}];d.scope='自填材料';$('#filmPapers').value=''}
  hideConsent();clearScenes(s);showSource(s);studioMessage(s,'材料已修改，请重新摘句或生成讲稿。')
 };
 $('#filmTimeline').oninput=e=>{
  const t=+e.target.value;
  s.player.pause();$('#skPause').textContent='播放';
  filmClock(s,t,s.player.seek(t))
 };
 $('#filmExpand').onclick=()=>expandArticle(s);
 $('#filmExtract').onclick=()=>extractFilm(s);
 $('#filmGenerate').onclick=()=>reviewFilm(s);
 $('#filmConfirm').onclick=()=>generateFilm(s);
 $('#filmModel').onclick=()=>{hideConsent();modelPanel()};
 $('#filmBack').onclick=hideConsent;
 $('#filmSave').onclick=()=>saveFilm(s).catch(e=>studioMessage(s,e.message,true));
 $('#filmExport').onclick=()=>{
  if(d.scenes.some(x=>!x.heading.trim()||!x.script.trim()))return studioMessage(s,'请补全每个镜头的标题和讲稿。',true);
  if(!d.timed)estimateFilm(d);
  if(d.seconds>1200&&(!desktop||d.voice==='silent'))return studioMessage(s,'字幕视频超过 20 分钟，请拆分后导出。',true);
  exportSketch(s,'export').catch(e=>studioMessage(s,e.message||'导出失败，请缩短讲稿或改选系统语音。',true))
 };
 if(desktop)$('#filmVoice').onchange=e=>{d.voice=e.target.value;estimateFilm(d);refreshFilmTiming(s);if(d.scenes.length)seekFilm(s,0)};
 $('#skPause').onclick=()=>{if(s.player.playing){s.player.pause();$('#skPause').textContent='继续'}else playFilm(s)};
 $('#filmScenes').oninput=e=>{
  const a=e.target,row=Number(a.dataset.row);
  if(!a.dataset.key)return;
  d.edited=true;
  d.scenes[row][a.dataset.key]=a.dataset.key==='points'?a.value.split(/[、,，]/).map(x=>shortText(x,8)).filter(Boolean).slice(0,3):a.value;
  if(a.dataset.key==='script')estimateFilm(d);
  refreshFilmTiming(s);seekFilm(s,row);hideConsent()
 };
 if(selectedPaper){const p=selectedPaper;selectedPaper=null;chooseMaterial(s,[paperMaterial(p)],'论文摘要')}
 else if(d.sources.length){showSource(s,true);if(d.scenes.length)mountScenes(s)}
 filmPicker(s);showPlan(d);filmLock(s)
}
function hideConsent(){$('#filmConsent').hidden=true;if(studioLive?.k==='film')studioLive.review=null}
function clearScenes(s){
 s.d.scenes=[];s.d.seconds=0;s.d.timed=false;s.d.edited=false;s.d.mode='';s.current=-1;
 $('#filmTimeline').value=0;$('#filmTiming').textContent='画面预览 · 960 × 540';s.player?.dispose();s.player=null;$('#filmEditor').hidden=true;
 $('#filmBlank').hidden=false;$('.sceneSteps').replaceChildren();$('#skClock').textContent='';$('#skTitle').textContent='论文讲解';
 $('#filmScenes').replaceChildren();s.canvas.width=960;filmLock(s)
}
function articleID(d){
 return d.sources.length===1&&d.scope==='论文摘要'?d.sources[0].url?.match(/^https:\/\/arxiv\.org\/abs\/(\d{4}\.\d{4,5}(?:v\d+)?)$/)?.[1]:''
}
async function expandArticle(s){
 const d=s.d,id=articleID(d);
 if(!id||!canShare||s.busy||s.exporting)return;
 const source=d.sources[0];
 if((d.edited||d.mode==='model')&&!confirm('补充正文会替换当前讲稿和分镜，继续吗？'))return;
 s.busy=true;hideConsent();filmLock(s);studioMessage(s,'正在读取 arXiv 正文，暂不发送模型…');
 try{
  const part=await control('article?id='+encodeURIComponent(id));
  if(studioLive!==s||d.sources[0]!==source)return;
  if(!part.text)throw Error(part.error||'没有可读取的正文，可导入 PDF。');
  chooseMaterial(s,[{...source,ref:source.ref+' · 正文节选',text:part.text}],'正文节选');
  studioMessage(s,'已提取正文段落，可先核对材料，再生成讲稿。图表、附录和公式请查阅原文。')
 }catch(e){studioMessage(s,'已保留原摘要。'+(e.message||'暂时无法读取正文，请导入 PDF。'),true)}
 finally{s.busy=false;filmLock(s)}
}
function showPlan(d){
 const plan=planFilm(d),hint=$('#filmForecast');
 if(!plan.count){hint.textContent='添加材料后，按内容安排分镜与时长。';return}
 const label=plan.topics.length?'线索含'+plan.topics.join('、'):'按材料长度估算';
 if(d.mode==='model'&&d.generatedDepth===d.depth&&d.scenes.length){
  hint.innerHTML=`<strong>当前讲稿 · ${d.scenes.length} 镜 · ${d.timed?'实长':'预计'} ${filmTime(d.seconds)}</strong><span>编辑讲稿会自动更新时长。</span>`;
  return
 }
 hint.innerHTML=`<strong>建议约 ${plan.count} 镜 · ${filmTime(plan.low)} – ${filmTime(plan.high)}</strong><span>${esc(label)}。按需调整，资料不足时缩短。</span>`
}
function showSource(s,setText=false){
 const d=s.d;
 showPlan(d);
 $('#filmExpand').hidden=!canShare||!articleID(d);
 $('#filmKind').textContent=d.scope;
 if(setText)$('#filmText').value=d.sources.map(x=>x.text).join('\n\n');
 $('#filmCount').textContent=Array.from($('#filmText').value).length+' 字';
 $('#filmSources').innerHTML=d.sources.map(x=>x.url?btn('url',x.title,esc(x.title)+' ↗','',x.url):`<small>${esc(x.ref)}</small>`).join('');
 const idx=s.rows?.findIndex(p=>p.URL===d.sources[0]?.url)??-1;
 $('#filmPapers').value=d.sources.length>1?'recent':idx>=0?String(idx):''
}
function chooseMaterial(s,sources,scope){
 const d=s.d;d.sources=sources;d.scope=scope;
 clearScenes(s);hideConsent();showSource(s,true);
 if(sources.length)extractFilm(s);
 else studioMessage(s,'已清空。可以粘贴材料或导入文件。')
}
async function importMac(s){
 try{
  const file=await native('paperImport');
  if(file&&studioLive===s){
   const name=file.pages?'PDF · '+file.pages+' 页':'文本文档';
   const excerpt=filmExcerpt(file.text);
   const sampled=file.truncated||excerpt!==file.text;
   chooseMaterial(s,[{title:'本机文档',text:excerpt,kind:'file',ref:name+(sampled?' · 跨段节选':'')}],sampled?'文档节选':'文档摘录');
   if(sampled)studioMessage(s,'已在本机跨段选取材料。'+(file.truncated?'仅从前 12 万字选取。':'')+'请核对预览中的节选。')
  }
 }catch(e){studioMessage(s,e.message||'导入失败，请检查文件类型。',true)}
}
async function loadFilmText(s,file){
 if(!file)return;
 $('#filmFile').value='';
 try{
  if(!/\.(txt|md)$/i.test(file.name)||file.size>16*1024*1024)throw Error('请选择不超过 16 MB 的 TXT 或 Markdown 文本。');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()).trim();
  if(!text||text.includes('\0'))throw Error('没有可读取的文字。');
  if(s===studioLive){
   const excerpt=filmExcerpt(text);
   chooseMaterial(s,[{title:'本机文档',kind:'file',text:excerpt,ref:excerpt===text?'文本摘录':'跨段节选'}],excerpt!==text?'文档节选':'文档摘录');
   if(excerpt!==text)studioMessage(s,'从本机文档的前 12 万字内跨段节选，请核对材料预览。')
  }
 }catch(e){studioMessage(s,e instanceof TypeError?'请使用 UTF-8 编码的文件。':e.message,true)}
}
function extractFilm(s){
 const d=s.d;hideConsent();
 const scenes=localScenes(d);
 if(!scenes.length)return studioMessage(s,'请先选取论文或补充可朗读的文字。',true);
 d.mode='local';d.edited=false;d.scenes=scenes;mountScenes(s);
 studioMessage(s,'当前为本机原文摘句。生成中文讲稿后会按所选深度解释内容。')
}
function filmPayload(d){
 const plan=planFilm(d);
 if(!plan.count||plan.sources.some(x=>!x.count))throw Error('请补充可朗读的材料。');
 const payload={depth:d.depth,suggestedScenes:plan.sources.map(x=>x.count),scope:d.scope,sources:d.sources.map(x=>({title:x.kind==='file'?'本机材料':x.title,text:x.text}))};
 const txt=JSON.stringify(payload);
 if(!payload.sources.length||payload.sources.some(x=>!x.text.trim()))throw Error('请先选取论文或导入文字。');
 if(/(?:sk-|ghp_|github_pat_|hf_)[A-Za-z0-9_-]{16,}/i.test(txt))throw Error('材料中可能含有密钥，请先删除。');
 if(new TextEncoder().encode(txt).length>47000)throw Error('材料过长，请缩短后重试。');
 return payload
}
function reviewFilm(s){
 try{
  const payload=filmPayload(s.d);
  s.review={payload:JSON.stringify(payload),model:JSON.stringify(modelSettings)};
  $('#filmConsent p').textContent='将向 '+studioName()+' 发送上方 '+payload.sources.length+' 份材料的正文及公开论文标题，按「'+filmDepths[s.d.depth]+'」整理。请核对内容，生成后会替换当前分镜。不会发送原文件、路径或其他简报。';
  $('#filmConsent').hidden=false;
  $('#filmConsent').scrollIntoView({block:'nearest'})
 }catch(e){studioMessage(s,e.message,true)}
}
function readFilm(text,n){
 let r;try{r=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/```$/,'')).scenes}catch{}
 if(!Array.isArray(r)||r.length<1||r.length>filmMaxScenes||r.some(a=>!['heading','script','label'].every(k=>typeof a?.[k]==='string'&&a[k].trim())||!Number.isInteger(a.source)||a.source<1||a.source>n||a.script.length>480)||new Set(r.map(x=>x.source)).size!==n)throw Error('分镜格式或来源不完整，已保留原稿。请重试。');
 const scenes=r.flatMap(({label,heading,script,source,points})=>{
  const cards=Array.isArray(points)?points.filter(x=>typeof x==='string'&&x.trim()).map(x=>shortText(x,8)).slice(0,3):[];
  return filmPieces(script,80).map((text,j)=>({label:j?'接上段':shortText(label,8),heading:shortText(heading,28),script:text,source,points:cards}))
 });
 if(scenes.length>filmMaxScenes)throw Error('分镜超过 60 个，请分批生成。已保留原稿。');
 return scenes
}
async function generateFilm(s){
 if(s.busy||s.exporting||$('#filmConsent').hidden||!canShare)return;
 try{
  const payload=filmPayload(s.d);
  if(s.review?.payload!==JSON.stringify(payload)||s.review.model!==JSON.stringify(modelSettings))throw Error('材料或模型已变化，请重新确认。');
  s.busy=true;filmLock(s);hideConsent();studioMessage(s,'正在整理中文讲稿，当前草稿会保留到生成成功。');
  const r=await modelRequest('film',payload);
  const scenes=readFilm(r.text,payload.sources.length);
  if(studioLive!==s)return;
  s.d.mode='model';s.d.generatedDepth=s.d.depth;s.d.edited=false;s.d.scenes=scenes;mountScenes(s);studioMessage(s,'中文分镜已生成，请对照原材料检查数字、术语和结论。')
 }catch(e){studioMessage(s,e.message||'模型暂时不可用，仍可使用本机摘句。',true)}
 finally{s.busy=false;filmLock(s)}
}
function mountScenes(s){
 const d=s.d;s.player?.dispose();estimateFilm(d);s.player=filmPlayer(s.canvas,d);
 $('#skTitle').textContent=d.sources.length>1?'论文速览':'研究手记';
 $('#filmEditor').hidden=true;$('#filmBlank').hidden=true;
 $('#filmScenes').innerHTML=d.scenes.map((x,j)=>`<div class="filmScene"><div class="skBar">
  <button data-pos="${j}">${String(j+1).padStart(2,'0')} · ${esc(x.label)}</button>
  <small>材料 ${x.source} · <span data-duration="${j}"></span></small><div class="skTools">
   <button data-insert="${j}" aria-label="在分镜 ${j+1} 后添加">＋ 加一镜</button><button data-remove="${j}" aria-label="删除分镜 ${j+1}">删除</button></div></div>
  <input aria-label="分镜 ${j+1} 标题" maxlength="28" data-key="heading" data-row="${j}" value="${esc(x.heading)}">
  <input aria-label="分镜 ${j+1} 图示" class="filmPoints" maxlength="30" data-key="points" data-row="${j}" placeholder="可选图示词，逗号分隔，每个 8 字，最多 3 个" value="${esc((x.points||[]).join('、'))}">
  <textarea aria-label="分镜 ${j+1} 讲稿" class="filmScript" maxlength="80" data-key="script" data-row="${j}">${esc(x.script)}</textarea></div>`).join('');
 $('#filmEditor').hidden=false;
 $('.sceneSteps').innerHTML=d.scenes.map((x,j)=>`<button data-pos="${j}">${j+1} ${esc(x.label)}</button>`).join('');
 s.current=-1;refreshFilmTiming(s);seekFilm(s,0);filmLock(s)
}
function refreshFilmTiming(s){
 if(studioLive!==s)return;
 const d=s.d;
 showPlan(d);
 $('#filmTimeline').max=d.seconds||1;
 $('#filmTiming').textContent=d.scenes.length+' 镜 · '+(d.timed?'配音实长 ':d.mode==='local'?'摘句预计 ':'讲稿预计 ')+filmTime(d.seconds);
 let at=0;
 for(const [i,t] of d.duration.entries()){
  const el=$('[data-duration="'+i+'"]');
  if(el)el.textContent=filmTime(at)+' 起 · '+t+' 秒';
  at+=t
 }
}
function seekFilm(s,n){
 s.player.pause();$('#skPause').textContent='播放';
 const t=s.d.duration.slice(0,n).reduce((a,b)=>a+b,0);
 s.player.seek(t);filmClock(s,t,n)
}
function filmClock(s,t,n){
 $('#skClock').textContent=filmTime(t)+' / '+filmTime(s.d.seconds);
 $('#filmTimeline').value=t;
 if(t>=s.d.seconds)$('#skPause').textContent='重播';
 if(s.current===n)return;
 s.current=n;
 for(const el of document.querySelectorAll('.sceneSteps button')){
  el.setAttribute('aria-pressed',Number(el.dataset.pos)===n?'true':'false');
  if(+el.dataset.pos===n){
   const list=el.parentElement;
   list.scrollLeft=el.offsetLeft+el.offsetWidth/2-list.clientWidth/2
  }
 }
}
function playFilm(s){
 $('#skPause').textContent='暂停';
 s.player.play(e=>studioMessage(s,e.message,true),(t,n)=>filmClock(s,t,n))
}
async function saveFilm(s){
 const d=s.d;
 const copy=(d.timed?'配音时间':'预估时间')+' · '+filmTime(d.seconds)+' · '+d.scope+'\n\n'+d.scenes.map((x,j)=>`[${filmTime(d.duration.slice(0,j).reduce((a,b)=>a+b,0))}] ${j+1}. ${x.heading}\n${x.script}\n（材料 ${x.source}）`).join('\n\n')+'\n\n'+d.sources.map((x,j)=>`${j+1}. ${x.title} ${x.url||''}`).join('\n');
 const ok=await saveSketchBlob(new Blob([copy],{type:'text/plain;charset=utf-8'}),'script','讲解稿.txt');
 studioMessage(s,ok?'已保存讲稿。':'已取消保存。')
}
