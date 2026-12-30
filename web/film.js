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
 return {sources:[],scenes:[],duration:[],seconds:0,scope:'论文摘要',voice:desktop?(audioPrefs.engine==='system'?'system':audioPrefs.reportVoice==='Vivian'?'qwen:Vivian':'qwen:Serena'):'silent'}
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
 $('#filmExport').disabled=$('#skPause').disabled=$('#filmSave').disabled=!!locked||s.d.scenes.length<2;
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
    <div class="skBar skPlayback"><div class="skTools"><button id="skPause">播放</button><span id="skClock"></span></div><small>画面预览 · 960 × 540</small></div>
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
 $('#filmExtract').onclick=()=>extractFilm(s);
 $('#filmGenerate').onclick=()=>reviewFilm(s);
 $('#filmConfirm').onclick=()=>generateFilm(s);
 $('#filmModel').onclick=()=>{hideConsent();modelPanel()};
 $('#filmBack').onclick=hideConsent;
 $('#filmSave').onclick=()=>saveFilm(s).catch(e=>studioMessage(s,e.message,true));
 $('#filmExport').onclick=()=>{
  if(d.scenes.some(x=>!x.heading.trim()||!x.script.trim()))return studioMessage(s,'请补全每个镜头的标题和讲稿。',true);
  estimateFilm(d);
  exportSketch(s,'export').catch(e=>studioMessage(s,e.message||'导出失败，请缩短讲稿或改选系统语音。',true))
 };
 if(desktop)$('#filmVoice').onchange=e=>{d.voice=e.target.value};
 $('#skPause').onclick=()=>{if(s.player.playing){s.player.pause();$('#skPause').textContent='继续'}else playFilm(s)};
 $('#filmScenes').oninput=e=>{
  const a=e.target,row=Number(a.dataset.row);
  if(!a.dataset.key)return;
  d.scenes[row][a.dataset.key]=a.value;
  estimateFilm(d);seekFilm(s,row);hideConsent()
 };
 if(selectedPaper){const p=selectedPaper;selectedPaper=null;chooseMaterial(s,[paperMaterial(p)],'论文摘要')}
 else if(d.sources.length){showSource(s,true);if(d.scenes.length)mountScenes(s)}
 filmPicker(s);filmLock(s)
}
function hideConsent(){$('#filmConsent').hidden=true;if(studioLive?.k==='film')studioLive.review=null}
function clearScenes(s){
 s.d.scenes=[];s.player?.dispose();s.player=null;$('#filmEditor').hidden=true;
 $('#filmBlank').hidden=false;$('.sceneSteps').replaceChildren();$('#skClock').textContent='';$('#skTitle').textContent='论文讲解';
 $('#filmScenes').replaceChildren();s.canvas.width=960;filmLock(s)
}
function showSource(s,setText=false){
 const d=s.d;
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
   chooseMaterial(s,[{title:'本机文档',text:file.text,kind:'file',ref:name+(file.truncated?' · 前 12,000 字':'')}],file.truncated?'文档节选':'文档摘录');
   if(file.truncated)studioMessage(s,'文档较长，已截取前 12,000 字，请核对范围。')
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
  if(s===studioLive)chooseMaterial(s,[{title:'本机文档',kind:'file',text:shortText(text,12000),ref:'文本摘录'}],text.length>12000?'文档节选':'文档摘录')
 }catch(e){studioMessage(s,e instanceof TypeError?'请使用 UTF-8 编码的文件。':e.message,true)}
}
function estimateFilm(d){
 d.duration=d.scenes.map(x=>Math.min(6,Math.max(3,Math.ceil(x.script.length/8))));
 d.seconds=d.duration.reduce((a,b)=>a+b,0)
}
function extractFilm(s){
 const d=s.d;hideConsent();
 const clean=v=>v.replace(/https?:\/\/\S+/g,'').replace(/[#*_`]/g,'').replace(/\s+/g,' ').trim();
 const scenes=[];
 for(const [i,x] of d.sources.entries()){
  const text=clean(x.text);
  const pieces=text.match(/[^。！？!?\n]+[。！？!?]?/gu)?.flatMap(v=>v.replace(/([a-zA-Z]\.)\s+/g,'$1\n').split('\n'))||[];
  const blocks=[];
  for(const p of pieces){
   let chunk=p.trim();
   while(chunk&&blocks.length<5){
    const before=shortText(chunk,76);
    const cut=chunk.length<=76?chunk.length:Math.max(before.lastIndexOf(' '),before.lastIndexOf('，'),before.lastIndexOf('、'));
    const len=cut>30?cut:before.length;
    blocks.push(chunk.slice(0,len).trim());chunk=chunk.slice(len).trim()
   }
   if(blocks.length>=5)break
  }
  if(blocks.length===1&&d.sources.length===1&&blocks[0].length>5){
   const [a]=blocks;const j=Math.ceil(a.length/2);blocks.splice(0,1,a.slice(0,j),a.slice(j))
  }
  for(const b of blocks.slice(0,d.sources.length===1?4:1)){
   const title=b.split(/[，。！？,.!?:：]/)[0]||b;
   scenes.push({source:i+1,label:'摘录 '+(scenes.length+1),heading:clip(title,22),script:b})
  }
 }
 if(scenes.length<2)return studioMessage(s,'请添加包含至少两句话的文字。',true);
 d.scenes=scenes;mountScenes(s);
 studioMessage(s,'当前是原文摘句，可编辑分镜。需要中文解读时点「生成中文讲稿」。')
}
function filmPayload(d){
 const payload={scope:d.scope,sources:d.sources.map(x=>({title:x.kind==='file'?'本机材料':x.title,text:x.text}))};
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
  $('#filmConsent p').textContent='将向 '+studioName()+' 发送上方 '+payload.sources.length+' 份材料的正文及公开论文标题。请核对内容，生成后会替换当前分镜。不会发送原文件、路径或其他简报。';
  $('#filmConsent').hidden=false;
  $('#filmConsent').scrollIntoView({block:'nearest'})
 }catch(e){studioMessage(s,e.message,true)}
}
function readFilm(text,n){
 let r;try{r=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/```$/,'')).scenes}catch{}
 if(!Array.isArray(r)||r.length<2||r.length>5||r.some(a=>!['heading','script','label'].every(k=>typeof a?.[k]==='string'&&a[k].trim())||!Number.isInteger(a.source)||a.source<1||a.source>n||a.script.length>80)||new Set(r.map(x=>x.source)).size!==n)throw Error('分镜格式或来源不完整，已保留原稿。请重试。');
 return r.map(({label,heading,script,source})=>({label:shortText(label,8),heading:shortText(heading,28),script:script.trim(),source}))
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
  s.d.scenes=scenes;mountScenes(s);studioMessage(s,'中文分镜已生成，请对照原材料检查数字、术语和结论。')
 }catch(e){studioMessage(s,e.message||'模型暂时不可用，仍可使用本机摘句。',true)}
 finally{s.busy=false;filmLock(s)}
}
function mountScenes(s){
 const d=s.d;s.player?.dispose();estimateFilm(d);s.player=filmPlayer(s.canvas,d);
 $('#skTitle').textContent=d.sources.length>1?'论文速览':'研究手记';
 $('#filmEditor').hidden=true;$('#filmBlank').hidden=true;
 $('#filmScenes').innerHTML=d.scenes.map((x,j)=>`<div class="filmScene"><div class="skBar">
  <button data-pos="${j}">${String(j+1).padStart(2,'0')} · ${esc(x.label)}</button>
  <small>材料 ${x.source}</small></div>
  <input aria-label="分镜 ${j+1} 标题" maxlength="28" data-key="heading" data-row="${j}" value="${esc(x.heading)}">
  <textarea aria-label="分镜 ${j+1} 讲稿" class="filmScript" maxlength="80" data-key="script" data-row="${j}">${esc(x.script)}</textarea></div>`).join('');
 $('#filmEditor').hidden=false;
 $('.sceneSteps').innerHTML=d.scenes.map((x,j)=>`<button data-pos="${j}">${j+1} ${esc(x.label)}</button>`).join('');
 seekFilm(s,0);filmLock(s)
}
function seekFilm(s,n){
 s.player.pause();$('#skPause').textContent='播放';
 const t=s.d.duration.slice(0,n).reduce((a,b)=>a+b,0);
 s.player.seek(t);filmClock(s,t,n)
}
function filmClock(s,t,n){
 $('#skClock').textContent=Math.floor(t/60)+':'+clockPart(Math.floor(t)%60)+' / '+Math.floor(s.d.seconds/60)+':'+clockPart(s.d.seconds%60);
 for(const el of document.querySelectorAll('.sceneSteps button'))el.setAttribute('aria-pressed',Number(el.dataset.pos)===n?'true':'false')
}
function playFilm(s){
 $('#skPause').textContent='暂停';
 s.player.play(e=>studioMessage(s,e.message,true),(t,n)=>filmClock(s,t,n))
}
async function saveFilm(s){
 const d=s.d;
 const copy=d.scenes.map((x,j)=>`${j+1}. ${x.heading}\n${x.script}\n（材料 ${x.source}）`).join('\n\n')+'\n\n'+d.sources.map((x,j)=>`${j+1}. ${x.title} ${x.url||''}`).join('\n');
 const ok=await saveSketchBlob(new Blob([copy],{type:'text/plain;charset=utf-8'}),'script','讲解稿.txt');
 studioMessage(s,ok?'已保存讲稿。':'已取消保存。')
}
