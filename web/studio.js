'use strict';
const workshops={
 game:{name:'小游戏',example:'小橘摘星记',icon:'orbit',help:'点画面开始，拖动飞船或用方向键，集齐 12 颗星星。',placeholder:'设计一款萤火虫收集露珠的夜间飞行游戏，碰到蒲公英就弹开。',ideas:[['星际弹球','用左右键移动弧形挡板，反弹发光的小球击碎太空水晶，带连击计分和拖动控制。'],['海底寻宝','潜水猫咪在珊瑚丛里搜寻珍珠，躲开水母，捡气泡补氧，支持拖动和键盘。']]},
 video:{name:'短动画',example:'极光之湖',icon:'play',help:'夜色中的极光和雪山倒映在湖面，镜头缓慢横移。',placeholder:'傍晚，镜头掠过海面，远处的灯塔逐渐亮起，天空划过一颗流星。',ideas:[['星云粒子','镜头穿过蓝紫色星云，星尘逐渐旋转聚成发光的星系，再缓慢散开，首尾无缝。'],['落日海岸','海边日落，云层缓移，橙色太阳映在起伏的海面，三只海鸥划过前景，远处灯塔亮起。']]}
};
let studioKind='game',studioLive=null,studioSeed='';
const studioDrafts={};
function openStudio(q){
 studioKind=cloudIntent(q)&&session?'cloud':/视频|动画/.test(q)?'video':'game';
 studioSeed=q.includes('创作工坊')?'':q;
 if($('#studio')){leaveStudio();$('#page').replaceChildren()}
 nav('studio')
}
function leaveStudio(){
 const s=studioLive;if(!s)return;
 clearTimeout(s.poll);s.player?.dispose();s.cancel=true;
 if(s.k==='film'&&s.exporting&&desktop)native('studioMovieCancel').catch(()=>{});
 s.exportPlayer?.dispose();studioLive=null
}
function studioDraft(k){
 if(studioDrafts[k])return studioDrafts[k];
 const data=read('studio.'+k,{});
 return studioDrafts[k]={code:typeof data.code==='string'?data.code:studioExamples[k],prompt:data.prompt||'',seconds:Math.min(30,Math.max(1,parseInt(data.seconds)||8)),undo:data.undo||'',modify:false,busy:false}
}
function storeDraft(k){
 const {code,prompt,seconds,undo}=studioDraft(k);
 save('studio.'+k,{code,prompt,seconds,undo})
}
function studioName(){
 return modelSettings.provider==='codex'?'Codex':providers[modelSettings.provider]?.[0]||'选择模型'
}
function studioMode(){
 if(!$('#studio')||studioLive?.k==='cloud')return;
 if(studioLive?.k==='film'){filmMode();return}
 const model=$('#skModel');
 model.textContent=canShare?studioName()+' · 模型设置':'电脑端可生成代码';
 $('#skGenerate').disabled=!canShare||studioLive.d.busy||studioLive.exporting;
 model.disabled=!canShare||studioLive.exporting||studioLive.d.busy
}
function studioHeader(k){
 return `  <div class="pageTitle"><h1>创作工坊</h1>
   <div class="skSwitch">${Object.entries({...workshops,film:{name:'论文讲解',icon:'book-open'},...(session?{cloud:{name:'云端视频',icon:'cloud-sun'}}:{})}).map(([key,w])=>`<button data-sk="${key}" aria-pressed="${k===key}">${i(w.icon,16)}${w.name}</button>`).join('')}</div>
  </div>
`
}
function switchStudio(k){
 if(studioKind!==k){leaveStudio();$('#page').replaceChildren();studioKind=k;mountStudio()}
}
function mountStudio(){
 if($('#studio')){studioMode();return}
 if(studioKind==='cloud')return mountCloud();
 if(studioKind==='film')return mountFilm();
 const k=studioKind,game=k==='game',spec=workshops[k],d=studioDraft(k);
 if(studioSeed){d.prompt=studioSeed;studioSeed='';storeDraft(k)}
 const s=studioLive={k,d,player:null,editing:false,exporting:false,cancel:false};
 const icon=(op,title,glyph)=>`<button data-sk="${op}" title="${title}" aria-label="${title}">${i(glyph,17)}</button>`;
 $('#page').innerHTML=`<section id="studio">
  ${studioHeader(k)}
  <div class="skGrid">
   <div class="skStage card">
    <div class="skBar"><div class="skTitle"><span></span><strong id="skTitle"></strong></div><div class="skTools">
     <button data-sk="edit" id="skEdit">${i('code-xml',16)}编辑代码</button>
     ${icon('undo','切换到上一版','arrow-left')}
     ${icon('example','载入原创示例','refresh-cw')}
    </div></div>
    <div class="skSurface">
     <canvas tabindex="0" width="960" height="540" aria-label="${spec.name}预览"></canvas>
     <textarea id="skCode" hidden spellcheck="false" autocomplete="off" aria-label="JavaScript 代码" maxlength="60000"></textarea>
     <div id="skProgress" hidden><span></span><progress value="0" max="1"></progress><button data-sk="cancel">取消导出</button></div>
    </div>
    <div class="skBar skPlayback">
      <div class="skTools"><button data-sk="pause" id="skPause">${i('pause',17)}暂停</button>${icon('reset','从头播放','refresh-cw')}<span id="skClock">0:00</span></div>
      <small>960 × 540 ${game?'':' · 24 帧/秒'}</small>
    </div>
    <div id="skMessage" role="status"></div>
    <div class="skBar skExports"><button data-sk="source">${i('file-text',16)}保存 JS</button>
     ${game?'':'<button data-sk="html">保存网页</button>'}
     <button data-sk="export" class="primary">${i('folder-open',16)}${game?'导出游戏 HTML':desktop?'导出 MP4':'导出视频'}</button>
    </div>
   </div>
   <aside class="skForm card">
    <h2>${i('sparkles',18)}让小橘写代码</h2>
    <p>${game?'描述玩法、画面和操作方式。':'描述场景、运动和镜头变化。'}</p>
    <textarea id="skPrompt" maxlength="1000" placeholder="${spec.placeholder}" aria-label="创意描述"></textarea>
    <div class="skIdeas">${spec.ideas.map(([v],j)=>`<button data-sk="idea${j}">${v}</button>`).join('')}</div>
    ${game?'':`<label class="inline">动画时长<select id="skLength">${Array.from({length:30},(_,j)=>`<option value="${j+1}" ${d.seconds===j+1?'selected':''}>${j+1} 秒</option>`).join('')}</select></label>`}
    <label class="toggle">修改当前代码<input type="checkbox" id="skModify" ${d.modify?'checked':''}></label>
    <button id="skGenerate" data-sk="generate" class="primary full">${i('sparkles',16)}生成代码</button>
    <button data-sk="model" id="skModel"></button>
    <p class="skNote">${canShare?'发送创意给所选模型。开启修改后会附上当前代码。':'可离线编辑、预览和导出。生成请在电脑端使用。'}</p>
    <details><summary>绘制接口与导出说明</summary><p>入口为 frame(ctx,t,dt,input,state)。t 和 dt 以秒计，state 跨帧保留。用 input.x、y、pressed 和 keys 读取操作。支持常见 Canvas 2D 矢量绘制，不提供网页、网络和文件接口。</p><p>草稿存在本机，每种类型保留当前和上一版。游戏可以导出为独立网页，短动画导出无声视频。</p></details>
   </aside>
  </div></section>`;
 const root=$('#studio'),prompt=$('#skPrompt'),code=$('#skCode');
 prompt.value=d.prompt;code.value=d.code;s.canvas=$('#studio canvas');
 prompt.oninput=()=>{d.prompt=prompt.value;storeDraft(k)};
 code.oninput=()=>{
  if(!s.edited){s.edited=true;d.undo=d.code;studioLock(s)}
  d.code=code.value;storeDraft(k)
 };
 code.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();previewSketch(s)}};
 $('#skModify').onchange=e=>{d.modify=e.target.checked;$('.skNote').textContent=d.modify?'本次发送创意和当前代码，请勿包含密钥。':'只发送创意，不附带当前代码。'};
 if(!game)$('#skLength').onchange=e=>{
  const prev=d.seconds;d.seconds=Number(e.target.value);
  if(d.code===studioExamples.video.replace('const loop = 8,','const loop = '+prev+',')){
   d.code=studioExamples.video.replace('const loop = 8,','const loop = '+d.seconds+',');code.value=d.code
  }
  storeDraft(k);if(!s.editing)previewSketch(s)
 };
 root.addEventListener('click',e=>{
  const op=e.target.closest('[data-sk]')?.dataset.sk;
  if(op)studioAction(s,op).catch(err=>studioMessage(s,err.message||'操作未完成，请重试。',true))
 });
 studioMode();previewSketch(s);studioLock(s)
}
function studioMessage(s,text,bad=false){
 if(studioLive!==s)return;
 const el=$('#skMessage');el.textContent=text;el.classList.toggle('skError',bad)
}
function studioLock(s){
 if(studioLive!==s)return;
 if(s.k==='film')return filmLock(s);
 const busy=s.d.busy,locked=s.exporting;
 for(const node of document.querySelectorAll('#studio button,#studio select,#skModify')){
  const op=node.dataset.sk;
  node.disabled=op==='cancel'?false:locked||busy&&!['reset','pause','video','game'].includes(op)
 }
 $('#skCode').readOnly=busy||locked;$('#skPrompt').readOnly=busy||locked;
 $('#skGenerate').innerHTML=i(busy?'loader-circle':'sparkles',16)+(busy?'正在写代码…':'生成代码');
 $('[data-sk=undo]').disabled=!s.d.undo||busy||locked;
 studioMode()
}
function previewSketch(s){
 if(studioLive!==s)return;
 const {k,d}=s,game=k==='game';
 s.player?.dispose();s.editing=false;
 $('#skEdit').innerHTML=i('code-xml',16)+'编辑代码';
 $('#skCode').hidden=true;s.canvas.hidden=false;
 const original=d.code===studioExamples[k]||!game&&d.code===studioExamples.video.replace('const loop = 8,','const loop = '+d.seconds+',');
 $('#skTitle').textContent=original?workshops[k].example:'我的'+workshops[k].name;
 $('#skPause').innerHTML=i('pause',16)+'暂停';
 $('#skPause').disabled=false;
 studioMessage(s,d.busy?'正在生成，当前预览会保留。':original?workshops[k].help:'正在预览本机草稿，点「编辑代码」可以继续修改。');
 s.player=studioPlayer(s.canvas,d.code,game?0:d.seconds,'studio-frame.html');
 playSketch(s)
}
function playSketch(s){
 s.player.play(err=>{
  studioMessage(s,err.message,true);
  if(studioLive===s)$('#skPause').innerHTML=i('refresh-cw',16)+'重试'
 },t=>{
  if(studioLive!==s)return;
  $('#skClock').textContent=Math.floor(t/60)+':'+clockPart(Math.floor(t)%60)+(s.k==='video'?' / 0:'+clockPart(s.d.seconds):'')
 })
}
function replaceSketch(s,source){
 const d=s.d;
 if(source!==d.code)d.undo=d.code;
 d.code=source;storeDraft(s.k);
 if(studioLive===s){$('#skCode').value=source;studioLock(s);previewSketch(s)}
}
async function generateSketch(s){
 const {d,k}=s;
 if(!canShare||d.busy)return;
 if(!d.prompt.trim()){$('#skPrompt').focus();return studioMessage(s,'先输入创意，或点一个灵感示例。')}
 const content={kind:k,seconds:d.seconds,prompt:d.prompt.trim(),source:d.modify?d.code:''};
 if(new TextEncoder().encode(JSON.stringify(content)).length>48000)return studioMessage(s,'代码过长，请精简或关闭「修改当前代码」。',true);
 if(/(?:sk-|ghp_|github_pat_|hf_)[A-Za-z0-9_-]{16,}/i.test(content.prompt+' '+content.source))return studioMessage(s,'检测到可能的密钥，请移除后再生成。',true);
 d.busy=true;studioLock(s);studioMessage(s,'正在让 '+studioName()+' 写代码。你可以离开工坊，稍后回来查看。');
 try{
  const result=await modelRequest('studio',content);
  const raw=result.text?.trim()||'';
  const source=raw.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/i)?.[1]||raw;
  if(!/\bfunction\s+frame\s*\(/.test(source)||source.length>60000)throw Error('未得到可用的 frame 函数，已保留原稿。请简化描述后重试。');
  d.busy=false;replaceSketch(studioLive?.k===k?studioLive:s,source);
  toast('代码已生成 · 已保留上一版')
 }catch(err){
  const msg=err.message||'生成失败，已保留原稿。';
  if(studioLive?.k===k)studioMessage(studioLive,msg,true);else toast(msg)
 }finally{d.busy=false;if(studioLive?.k===k)studioLock(studioLive)}
}
async function studioAction(s,op){
 const {k,d}=s;
 if(op==='cancel'){s.cancel=true;return}
 if(s.exporting)return;
 switch(op){
  case 'game':case 'video':case 'film':case 'cloud':switchStudio(op);break;
  case 'model':modelPanel();break;
  case 'idea0':case 'idea1':
   d.prompt=workshops[k].ideas[Number(op.at(-1))][1];$('#skPrompt').value=d.prompt;storeDraft(k);$('#skPrompt').focus();break;
  case 'generate':return generateSketch(s);
  case 'edit':
   if(s.editing){previewSketch(s);break}
   s.player?.dispose();s.editing=true;s.edited=false;
   s.canvas.hidden=true;$('#skCode').hidden=false;$('#skCode').focus();
   $('#skEdit').innerHTML=i('play',16)+'运行预览';
   $('#skPause').disabled=true;
   studioMessage(s,'代码自动保存到本机。点「运行预览」或按 ⌘ / Ctrl + 回车。');break;
  case 'undo':if(d.undo)replaceSketch(s,d.undo);break;
  case 'example':if(k==='video')d.seconds=8;
   if(k==='video')$('#skLength').value='8';
   replaceSketch(s,studioExamples[k]);break;
  case 'pause':
   if(s.player?.playing){s.player.pause();$('#skPause').innerHTML=i('play',16)+'继续'}
   else if($('#skMessage').classList.contains('skError'))previewSketch(s);
   else{$('#skPause').innerHTML=i('pause',16)+'暂停';playSketch(s)}
   break;
  case 'reset':previewSketch(s);break;
  case 'source':case 'html':case 'export':return exportSketch(s,op)
 }
}

async function saveSketchBlob(blob,id,name){
 if(desktop){
  const data=await new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result.split(',')[1]);
   reader.onerror=()=>reject(Error('不能读取导出文件。'));reader.readAsDataURL(blob)
  });
  return desktop.postMessage({op:'studioSave',id,data})
 }
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
 return true
}
async function exportSketch(s,op){
 const {k,d}=s,game=k==='game',title=$('#skTitle').textContent;
 const film=k==='film';
 if(!film&&!d.code.trim())throw Error('先输入代码再导出。');
 const wasPlaying=s.player?.playing;
 s.exporting=true;s.cancel=false;s.player?.pause();studioLock(s);
 const progress=$('#skProgress');
 let begun=false,stream,recorder,narrated=false,voiceNote='';
 const check=()=>{if(s.cancel||studioLive!==s)throw Error('已取消导出。')};
 try{
  let ok;
  if(op==='source'||op==='html'||game){
   const source=op==='source',content=source?d.code:standaloneSketch(d.code,game?0:d.seconds);
   const blob=new Blob([content],{type:(source?'text/javascript':'text/html')+';charset=utf-8'});
   ok=await saveSketchBlob(blob,source?'code':k,title+(source?'.js':'.html'))
  }else{
   const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;
   let format,done;
   if(desktop){
    if(film&&d.voice!=='silent'){
     narrated=true;progress.hidden=false;
     progress.querySelector('span').textContent='正在本机合成讲解语音…';
     progress.querySelector('progress').removeAttribute('value');
     const audio=await desktop.postMessage({op:'studioNarrate',id:d.voice,data:JSON.stringify(d.scenes.map(x=>x.script))});
     check();
     if(!audio?.durations?.length||audio.durations.length!==d.scenes.length)throw Error('本机旁白未生成，请检查语音或选择纯字幕。');
     d.duration=audio.durations;d.seconds=d.duration.reduce((a,b)=>a+b,0);
     d.timed=true;refreshFilmTiming(s);
     if(audio.voice==='system'&&d.voice!=='system')voiceNote='已使用系统语音。';
     progress.hidden=true
    }
    begun=await desktop.postMessage({op:'studioMovieBegin',id:String(d.seconds),data:narrated?'narrated':film?'film':''});
    if(!begun){studioMessage(s,'已取消导出。');return}
   }else{
    format=['video/webm;codecs=vp9','video/webm','video/mp4'].find(f=>window.MediaRecorder?.isTypeSupported(f));
    if(!format||!canvas.captureStream)throw Error('当前浏览器不支持视频录制，请保存网页，或在 Mac 端导出 MP4。');
    stream=canvas.captureStream(24);recorder=new MediaRecorder(stream,{mimeType:format,videoBitsPerSecond:5000000});
    const chunks=[];
    done=new Promise((resolve,reject)=>{
     recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
     recorder.onstop=()=>resolve(new Blob(chunks,{type:format}));
     recorder.onerror=()=>reject(Error('录制失败，请尝试其他浏览器。'))
    });
    done.catch(()=>{})
   }
   check();
   const count=d.seconds*24;
   progress.hidden=false;
   const player=s.exportPlayer=film?filmPlayer(canvas,d):studioPlayer(canvas,d.code,d.seconds,'studio-frame.html');
   let start;
   for(let j=0;j<count;j++){
    check();
    await player.step(j/24,j?1/24:0);check();
    if(desktop){
     await desktop.postMessage({op:'studioMovieFrame',id:String(j),data:canvas.toDataURL('image/jpeg',.94).split(',')[1]})
    }else{
     if(!j){recorder.start();start=performance.now()}
     if(recorder.state==='inactive')throw Error('录制提前停止。');
     await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+(j+1)*1000/24-performance.now())))
    }
    progress.querySelector('span').textContent='正在导出视频 · '+(j+1)+' / '+count+' 帧';
    progress.querySelector('progress').value=(j+1)/count
   }
   check();
   if(desktop){ok=await native('studioMovieFinish');begun=narrated=false}
   else{
    recorder.stop();const blob=await done;check();
    if(!blob.size)throw Error('录制结果为空，请重试。');
    const ext=format.includes('mp4')?'mp4':'webm';
    ok=await saveSketchBlob(blob,ext,title+'.'+ext)
   }
  }
  studioMessage(s,ok?(desktop?'文件已保存。'+voiceNote:'已开始下载。'):'已取消导出。')
 }catch(err){
  if(!s.cancel)throw err;
  studioMessage(s,'已取消导出。')
 }finally{
  if(begun||narrated)await native('studioMovieCancel').catch(()=>{});
  if(recorder?.state==='recording')recorder.stop();
  stream?.getTracks().forEach(t=>t.stop());
  s.exportPlayer?.dispose();s.exportPlayer=null;s.exporting=false;progress.hidden=true;
  if(studioLive===s){studioLock(s);if(film)seekFilm(s,0);if(wasPlaying)film?playFilm(s):playSketch(s)}
 }
}
