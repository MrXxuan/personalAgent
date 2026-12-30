'use strict';
const videoServices={
 seedance:{label:'Seedance',platform:'火山方舟',model:'doubao-seedance-2-6-261215',resolution:'720p',docs:'https://docs.volcengine.com/docs/ark/video-generation-tutorial?lang=zh'},
 minimax:{label:'MiniMax',platform:'MiniMax 国内站',model:'MiniMax-Hailuo-2.3',resolution:'768P',docs:'https://platform.minimax.cn/docs/api-reference/video-generation-t2v'}
};
const cloudIntent=q=>/云端视频|文生视频/i.test(q)||(/seedance|seedence|minimax|海螺/i.test(q)&&/视频|动画|短片|电影|镜头/.test(q));
const videoKeys=new Map(),videoLinks=new Map();
let videoSending=false;
function cloudState(){
 const data=read('studio.cloud',{});
 return {provider:data.provider==='minimax'?'minimax':'seedance',models:data.models||{},stored:data.stored||{},seconds:data.seconds===10?10:6,
  prompt:typeof data.prompt==='string'?data.prompt:'',jobs:Array.isArray(data.jobs)?data.jobs.slice(0,24):[]}
}
function mountCloud(){
 const d=cloudState(),s=studioLive={k:'cloud',d,cancel:false};
 if(studioSeed){
  d.prompt=studioSeed.slice(0,1500);studioSeed='';
  if(/minimax|海螺/i.test(d.prompt))d.provider='minimax';
  else if(/seedance|seedence/i.test(d.prompt))d.provider='seedance';
  save('studio.cloud',d)
 }
 $('#page').innerHTML=`<section id="studio">${studioHeader('cloud')}
 <div class="skGrid">
  <div class="skCloud card">
   <h2>${i('cloud-sun')}描述你想看的画面</h2>
   <p>文生视频 · 通过服务商 API 生成，按账户套餐或用量计费。</p>
   <textarea id="vcPrompt" maxlength="1500" aria-label="视频描述" placeholder="暮色下的港口，镜头低空掠过海面，远处一座灯塔亮起，暖光扫过薄雾。"></textarea>
   <div class="skIdeas"><button id="vcIdea">试试灯塔夜景</button><button id="vcUse">带入短动画描述</button></div>
   <div class="skBar vcReview"><span id="vcSpec"></span><button class="primary" id="vcReview">检查并提交</button></div>
   <div id="vcConfirm" hidden><strong>确认提交付费任务</strong><p></p><div class="skBar"><button id="vcBack">返回修改</button><button id="vcSend" class="primary">确认生成 · 可能收费</button></div></div>
   <p role="status" id="vcMsg"></p>
   <div class="vcHeading"><h2>最近任务</h2><small>本机保留 24 条</small></div>
   <div id="vcJobs"></div>
   <details><summary>用任务 ID 继续查询</summary>
    <p>选择对应的服务商，使用提交时的账户。查询不会新建任务。</p>
    <input id="vcID" aria-label="任务 ID" placeholder="任务 ID" maxlength="160"><button class="subtle" id="vcRecover">查询并添加</button>
   </details>
  </div>
  <aside class="skCloud card">
   <h2>${i('settings-2')}视频服务</h2>
   <label class="inline">国内接口<select id="vcProvider"><option value="seedance">Seedance</option><option value="minimax">MiniMax</option></select></label>
   <label class="inline">时长<select id="vcSecs"><option value="6">6 秒</option><option value="10">10 秒</option></select></label>
   <div id="vcConfig"></div>
   <p>只发送描述与视频参数。提交后可离开工坊，回来点「查询」查看进度。生成的链接会过期，请及时保存。</p>
  </aside>
 </div></section>`;
 const prompt=$('#vcPrompt'),provider=$('#vcProvider'),seconds=$('#vcSecs');
 prompt.value=d.prompt;provider.value=d.provider;seconds.value=d.seconds;
 const message=(msg,bad=false)=>{if(s===studioLive){$('#vcMsg').textContent=msg;$('#vcMsg').classList.toggle('skError',bad)}};
 function update(){
  d.prompt=prompt.value;d.provider=provider.value;d.seconds=Number(seconds.value);
  const spec=videoServices[d.provider];
  d.models[d.provider]=$('#vcModel').value.trim()||spec.model;
  $('#vcSpec').textContent=spec.label+' · '+d.seconds+' 秒 · '+spec.resolution;
  $('#vcConfirm').hidden=true;$('#vcReview').disabled=videoSending;
  save('studio.cloud',d)
 }
 function configure(){
  clearTimeout(s.poll);d.provider=provider.value;
  const p=d.provider,spec=videoServices[p],stored=desktop&&d.stored[p];
  const available=stored||videoKeys.has(p);
  $('#vcConfig').innerHTML=`<label>模型 ID${p==='minimax'?'<select id="vcModel"><option>MiniMax-Hailuo-2.3</option><option>MiniMax-Hailuo-02</option></select>':'<input id="vcModel" maxlength="100" placeholder="'+spec.model+'">'}</label>
   <p>${p==='seedance'?'可改填开通的 Seedance 模型或 ep- 接入点 ID。':''}${btn('url','查看官方文档',spec.platform+' 文档 ↗','moreLink',spec.docs)}</p>
   <label>API Key<input type="password" id="vcKey" autocomplete="off" placeholder="${available?'已有密钥，留空沿用':'填写'+spec.platform+'密钥'}"></label>
   <p>${desktop?'点「保存密钥」后存入 Mac 钥匙串。':'只在当前窗口暂存密钥。'} 与对话模型分开管理。</p>
   <div class="skBar"><button class="subtle" id="vcSave">${desktop?'保存密钥':'暂存密钥'}</button>${available?'<button class="moreLink" id="vcForget">移除密钥</button>':''}</div>`;
  $('#vcModel').value=d.models[p]||spec.model;
  $('#vcModel').oninput=update;
  $('#vcKey').oninput=update;
  $('#vcSave').onclick=async()=>{
   const key=$('#vcKey').value.trim();
   if(!key)return message('请输入 API Key。',true);
   try{
    if(desktop){await desktop.postMessage({op:'writeKey',id:'video|'+p,secret:key});videoKeys.delete(p);d.stored[p]=true}
    else videoKeys.set(p,key);
    if(studioLive===s){configure();message('已保存 '+spec.label+' 的密钥。')}
   }catch{message('保存失败，请检查钥匙串权限。',true)}
  };
  if(available)$('#vcForget').onclick=async()=>{
   try{
    if(stored)await native('deleteKey','video|'+p);
    videoKeys.delete(p);delete d.stored[p];
    if(studioLive===s){configure();message('已移除 '+spec.label+' 的密钥。')}
   }catch{message('移除失败，请检查钥匙串权限。',true)}
  };
  update();renderJobs()
 }
 function renderJobs(){
  if(studioLive!==s)return;
  const states={queued:'排队中',running:'生成中',succeeded:'已完成',failed:'未完成'};
  $('#vcJobs').innerHTML=d.jobs.map((j,n)=>{
   const ready=videoLinks.has(j.provider+j.id);
   return `<div class="vcJob"><div><strong>${esc(j.title)}</strong><small>${esc(videoServices[j.provider]?.label)} · ${states[j.status]||'等待查询'} · ${esc(j.id)}</small></div>
   <button class="subtle" data-query="${n}">查询</button>${ready?' <button class="primary" data-result="'+n+'">打开成片 ↗</button>':''}</div>`
  }).join('')||'<p class="vcEmpty">提交后，这里会显示进度和成片链接。</p>'
 }
 const onSwitch=e=>{const k=e.target.closest('[data-sk]')?.dataset.sk;if(k)switchStudio(k)};
 $('#studio').addEventListener('click',onSwitch);
 provider.onchange=()=>{configure();message('')};
 prompt.oninput=seconds.onchange=update;
 $('#vcIdea').onclick=()=>{prompt.value=prompt.placeholder;update()};
 $('#vcUse').onclick=()=>{const v=studioDraft('video').prompt;if(!v)return message('短动画里还没有填写描述。');prompt.value=v;update()};
 $('#vcBack').onclick=update;
 $('#vcReview').onclick=()=>{
  const p=d.provider,service=videoServices[p];
  if(!d.prompt.trim()){prompt.focus();return message('请先描述画面。',true)}
  if(/(?:sk-|ghp_|github_pat_|hf_)[A-Za-z0-9_-]{16,}/i.test(d.prompt))return message('请先移除描述中可能的密钥。',true);
  if(p==='seedance'&&!/^(doubao-seedance|ep)(-[a-zA-Z0-9]+)+$/.test(d.models[p]))return message('请检查 Seedance 模型或接入点 ID。',true);
  if(!$('#vcKey').value.trim()&&!videoKeys.has(p)&&!(desktop&&d.stored[p]))return message('请填写 '+service.platform+' 的 API Key。',true);
  clearTimeout(s.poll);message('');$('#vcReview').disabled=true;$('#vcConfirm').hidden=false;
  $('#vcConfirm p').textContent=service.platform+' · '+d.models[p]+' · '+d.seconds+' 秒 · '+service.resolution+'。确认后会将上方描述发送给服务商并消耗额度，价格以该账户为准。'
 };
 async function run(job,auto=false){
  if(s.cancel||s.busy||(!job&&(videoSending||$('#vcConfirm').hidden)))return;
  clearTimeout(s.poll);s.busy=true;if(!job)videoSending=true;
  const p=d.provider,query=!!job;
  const request={action:query?'query':'create',id:job?.id||'',provider:p,model:d.models[p],seconds:d.seconds,prompt:query?'':d.prompt.trim(),confirmed:!query};
  const keyInput=$('#vcKey').value.trim();
  $('#vcConfirm').hidden=true;
  const controls=[...document.querySelectorAll('#studio .skGrid button,#studio input,#studio select,#studio textarea')];
  controls.forEach(el=>el.disabled=true);
  message(query?'正在查询任务…':'正在提交，请勿重复操作。');
  try{
   let key=keyInput||videoKeys.get(p);
   if(!key&&desktop&&d.stored[p])key=await native('readKey','video|'+p);
   if(!key)throw Error('请填写该服务商的 API Key 后再操作。');
   if(s.cancel)return;
   const result=await api('control/video',{method:'POST',headers:{'Content-Type':'application/json','X-Zhiyu':session},body:JSON.stringify({...request,key})});
   if(result.error&&(!result.id||result.status!=='failed'))throw Error(result.error);
   if(!result.id)throw Error(result.error||'没有返回任务 ID，请检查服务商后台，避免重复提交。');
   const item={id:result.id,provider:p,title:job?.title||request.prompt.slice(0,48),status:result.status};
   const keyID=p+item.id;
   if(result.url&&/^https:\/\//i.test(result.url))videoLinks.set(keyID,result.url);
   if(!job&&keyInput&&!desktop)videoKeys.set(p,keyInput);
   const latest=cloudState();
   latest.jobs=[item,...latest.jobs.filter(x=>x.provider!==p||x.id!==item.id)].slice(0,24);
   save('studio.cloud',latest);
   if(studioLive?.k==='cloud')studioLive.refreshCloud();
   if(s.cancel){if(!query)toast('视频任务已创建，可在云端视频中查询。');return}
   if(result.error){message(result.error,true);return}
   if(['queued','running'].includes(item.status)){
    if(!auto)s.until=Date.now()+1200000;
    if(Date.now()<s.until){
     message('已保存任务，每 15 秒查询进度。离开页面后暂停查询。');
     s.poll=setTimeout(()=>run(item,true),15000)
    }else message('任务仍在处理中，请稍后点「查询」。')
   }else message(item.status==='succeeded'?'视频已生成。请打开成片，在浏览器中保存。':'任务未完成，请在服务商后台查看。',item.status!=='succeeded')
  }catch(err){
   const msg=err.message&& !/^(\d+|Failed to fetch|Load failed)$/.test(err.message)?err.message:query?'查询未完成，请稍后再试。':'提交结果不确定，请先到服务商后台检查，避免重复计费。';
   if(!s.cancel)message(msg,true);else if(!query)toast(msg)
  }finally{
   s.busy=false;if(!job)videoSending=false;
   controls.forEach(el=>el.disabled=false);
   if(studioLive?.k==='cloud')$('#vcReview').disabled=videoSending
  }
 }
 s.refreshCloud=()=>{d.jobs=cloudState().jobs;renderJobs()};
 $('#vcSend').onclick=()=>run(null);
 $('#vcRecover').onclick=()=>{
  const id=$('#vcID').value.trim();
  if(!id)return message('请填写任务 ID。',true);
  run(d.jobs.find(j=>j.id===id&&j.provider===d.provider)||{id,title:'手动查询的任务'})
 };
 $('#vcJobs').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  const item=d.jobs[b.dataset.result??b.dataset.query];if(!item)return;
  if(b.dataset.result!==undefined)return openURL(videoLinks.get(item.provider+item.id));
  if(provider.value!==item.provider){provider.value=item.provider;configure()}
  run(item)
 };
 configure()
}
