
'use strict';
const pickIndex={};
function recommendOne(k,query=''){
 const sorted=k==='news'?recommend(articles()):picks(k,100);
 if(!sorted.length)return answer('这栏还没有内容，可以稍后再试。','去看看 →',()=>nav(k));
 const filters=[...researchTopics().flatMap(t=>[[t.label,t.label],[t.query,t.label]]),['新番','新番'],['国创','国创'],['新游','新发售'],['热门','热门']];
 const match=filters.find(([word])=>query.toLowerCase().includes(word.toLowerCase()));
 const pool=match?sorted.filter(a=>(a.Category||'').includes(match[1])):sorted;
 if(!pool.length)return answer('这次没有找到相关条目。','查看'+tabs[k][0]+' →',()=>nav(k));
 const key=k+(match?.[1]||'');
 const idx=pickIndex[key]||0;pickIndex[key]=idx+1;
 const row=pool[idx%pool.length],a=k==='news'?row:normalized(row,k);
 answer([a.Category||srcName(a),clip(a.Title,80),clip(a.Metric||a.Summary,54)].filter(Boolean).join('\n'),'查看详情 →',()=>showArticle(a))
}
function shortReport(){
 const r=todaysReport();
 answer(reportPoints(r).map(({copy},j)=>(j+1)+' · '+copy).join('\n')||'正在汇总今天的资料。','展开今日简报 →',showDigest);
 return r
}
async function localCommand(raw){
 const q=raw.trim().replace(/[。！!？?]+$/,'').replace(/^(?:小橘[，, ]*)?(?:请帮我|请|帮我)?\s*/,'');
 const task=q.match(/^(?:添加(?:一条|一个)?待办(?:事项)?|记下|记录待办|新建待办|待办[\s:：，,]+)[，,:：\s]*(.+)/);
 if(task){
  const title=task[1].trim();
  if(!title||title.length>140)return answer('请把待办写在 140 字以内。');
  addTask(title);cheer();return answer('已记下「'+title+'」。','查看待办 →',()=>nav('todo'))
 }
 if(/论文|文献|文档|PDF/i.test(q)&&/视频|短片|讲解|导入/.test(q))return answer('可以选一篇最新论文，也可以导入自己的文档。','制作视频讲解 →',()=>openPaperFilm(null));
 if(/设置论文方向|论文设置|兴趣设置|设置兴趣/.test(q))return answer('可以自己填写检索词、选择日报栏目。','编辑偏好 →',()=>openSettings(q.includes('论文')?'#paperInterests':'#myInterests'));
 if(cloudIntent(q)&&session)return answer('点这里把描述带到云端视频。选择服务商并确认后才会提交付费任务。','打开云端视频 →',()=>openStudio(q));
 if(/创作工坊|^(?:做|生成|创作|设计|写|制作|编写|开发|画).*(?:游戏|动画|视频)/.test(q)){
  return answer('我把创意放进工坊了。你可以先改描述，再点「生成代码」预览。','进入创作工坊 →',()=>openStudio(q))
 }
 if(isFundRequest(q)||/^(?:查看|管理)?(?:我的)?(?:关注列表|跟踪列表|监控列表|我的关注)$/.test(q))return watchCommand(q);
 if(trackTopic(q))return;
 if(/^(打开|启动)/.test(q)){
  const clean=s=>s?.toLowerCase().replace(/\s+/g,'');
  const term=clean(q.replace(/^(打开|启动)/,''));
  const matches=apps().filter(a=>term&&[a.Name,a.Base].some(s=>clean(s)===term));
  if(matches.length===1){
   const a=matches[0];
   try{
    if(a.url)await openURL(a.url);
    else if(desktop)await native('launch',a.ID);
    else await control('open?id='+encodeURIComponent(a.ID));
    return answer('已请求打开 '+a.Name+'。','我的应用 →',()=>nav('apps'))
   }catch{return answer('启动失败，请在应用库里检查一下。','查看应用库 →',()=>nav('apps'))}
  }
 }
 if(/待办|任务|要做/.test(q)){
  const list=tasks.filter(t=>!t.done);
  return answer(list.length?'还有 '+list.length+' 项待办。\n'+list.slice(0,3).map(t=>'· '+clip(t.title,25)).join('\n'):'待办都清空啦。输入「待办 复现论文」就能记下一件新事。','打开待办清单 →',()=>nav('todo'))
 }
 if(autoChat()&&/怎么|为什么|帮我分析|解释|区别|请教|如何|详细说|哪篇|哪个好|你觉得|推导|对比/.test(q)&&!/^(打开|启动)/.test(q))return askBuddy(raw);
 if(/简报|重点|早报|日报|汇报/.test(q)){
  const report=shortReport();if(/听|读|播/.test(q))return readDaily(report);return
 }
 if(/求职|工作|就业|招聘|岗位|实习|校招|社招|技能|行情/.test(q)){
  const stage=['实习','校招','社招'].find(x=>q.includes(x));
  const jobs=rowsFor('jobs').filter(a=>!stage||a.Stage===stage);
  return answer(jobs.length?`${jobs.length} 份${stage||'岗位'}样本里，经常提到${skills(jobs,3).map(([skill,num])=>skill+'（'+num+' 份）').join('、')}。样本可能包含历史职位和加分项。`:'还没有对应的岗位样本。','查看技能分布 →',()=>{nav('jobs');if(stage){chosen.stage=stage;render()}})
 }
 if(/论文|文献|paper/i.test(q)||researchTopics().some(t=>q.includes(t.label)))return recommendOne('papers',q);
 if(/游戏|新游|steam/i.test(q))return recommendOne('games',q);
 if(/动漫|番剧|新番|动画|国创/.test(q))return recommendOne('anime',q);
 if(/新闻|科技|资讯/.test(q))return recommendOne('news');
 if(/暂停|继续朗读/.test(q)&&playing())return pauseVoice();
 if(/停止朗读|别读了/.test(q))return audioOp('stopSpeech');
 if(/摸摸|摸头|可爱|抱抱|辛苦|谢谢/.test(q)){
  cheer();return answer('喵～ 送你一颗小星星！今天也记得起来伸个懒腰。','看看简报 →',showDigest)
 }
 if(/^(?:嗨|你好呀?|在吗|在不在|hello|hi|测试|能听到吗|收到了吗|小橘)$/i.test(q)){cheer();return answer('收到啦，我在！可以直接问我问题，也可以说「关注 关键词」或「挑一篇论文」。','看看今日简报 →',showDigest)}
 if(/帮助|会什么|功能|^$/.test(q)){cheer();return greet()}
 if(/^(打开|启动)/.test(q))return answer('没找到唯一匹配的应用，可以到应用库确认名字。','查看应用库 →',()=>nav('apps'));
 if(/^(搜|找)/.test(q))return answer('帮你在本机资料里找找。','搜索相关条目 →',()=>{search();$('#query').value=q.replace(/^(搜索|搜一下|搜|找一下|找)/,'');searchResults($('#query').value)});
 if(autoChat())return askBuddy(raw);
 if(canShare)return answer('这句话没有匹配到本机指令。要把问题和本期公开简报发给模型吗？','发送给模型 →',()=>askBuddy(raw));
 return answer('已收到。当前设备只能处理本机指令，可以说「挑一篇论文」或「查待办」。','查看简报 →',showDigest)
}
async function askBuddy(text){
 if(!canShare||queryRunning||!text)return;
 const r=todaysReport();
 queryRunning=true;
 answer('正在思考…');
 const epoch=replyEpoch;
 const slow=setTimeout(()=>{if(queryRunning&&epoch===replyEpoch){responseText='模型还在生成回复。可以先收起小橘，稍后回来查看。';syncBuddy()}},12000);
 try{
  const result=await modelRequest('buddy',{question:text.slice(0,320),day:r.day,skills:r.skillsLine,entries:r.entries.map(({title,sub,summary})=>({title,sub,summary}))});
  if(!result.text?.trim())throw Error('模型没有返回文字，请重试。');
  if(epoch===replyEpoch)answer(result.text,'查看本期资料 →',showDigest)
 }catch(err){if(epoch===replyEpoch){
  const message=/^(?:\d+|Failed to fetch|Load failed)$/.test(err.message)?'连接中断，请重新打开个人助理。':err.message;
  answer(message||'模型暂时不可用。','重新发送 →',()=>askBuddy(text))
 }}
 finally{clearTimeout(slow);queryRunning=false;syncBuddy()}
}
async function buddyAction(action,text=''){
 try{
  switch(action){
   case 'welcome':
    if(viewType==='buddy')closeModal();
    lastPanel=true;cheer();if(!responseText)greet();else syncBuddy();break;
   case 'mainHidden':
    if(viewType==='buddy'||viewType==='digest'||viewType==='article')closeModal();break;
   case 'dismissed':if(lastPanel){lastPanel=false;cancelVoice()}break;
   case 'blur':if(!capturing())await petSet('dismiss');break;
   case 'togglePet':case 'hide':await petSet(action==='hide'||petConfig.enabled?'off':'on');break;
   case 'close':closeModal();break;
   case 'main':case 'settings':case 'details':{
    const callback=action==='main'?()=>{if(viewType==='buddy')closeModal()}:action==='settings'?voiceSettings:responseAction;
    cancelVoice();if(desktop)await native('raise');callback?.();break
   }
   case 'send':case 'ask':{
    text=text.trim();
    if(!text||capturing()||queryRunning||action==='ask'&&!canShare)return false;
    if(/(?:sk-|ghp_|github_pat_|hf_)[A-Za-z0-9_-]{16,}|(?:密码|令牌|api[_ ]?key|密钥)\s*[:：=]/i.test(text)){
     buddyQuestion='';answer('这段文字可能包含密钥或密码，已留在本机。请删除敏感信息后再问。');return true
    }
    buddyQuestion=text;
    // Acknowledge delivery separately from model completion. Commands with
    // local effects are never delegated to an LLM or retried automatically.
    const actionTask=action==='ask'&&!isFundRequest(text)?askBuddy(text):localCommand(text);
    actionTask.catch(()=>answer('没能完成这条消息，请检查本机连接后重试。'));
    return true
   }
   case 'mic':await toggleListen();break;
   case 'cancel':await cancelVoice();break;
   case 'read':buddyQuestion='';await readDaily(shortReport());break;
   case 'papers':buddyQuestion='';recommendOne('papers');break;
   case 'todo':buddyQuestion='';await localCommand('查待办');break;
   case 'pet':buddyQuestion='';cheer();answer('咕噜咕噜……谢谢你摸摸我！\n要不要一起看篇小论文？','浏览论文 →',()=>nav('papers'));break;
   case 'stop':await audioOp('stopSpeech');break;
   case 'pause':await pauseVoice();break;
   case 'replyAudio':await speakText(responseText,'小橘的回复',audioPrefs,'buddy');break
  }
 }catch{answer('刚刚没能完成这个操作，请再试一次。');return false}
}
function prepareBuddy(){
 audioPrefs=read('voice',{rate:1,voice:'',network:false});
 if(desktop){petSet('status').catch(()=>{});refreshQwenStatus()}
 modal.addEventListener('close',()=>{if(!modal.open){detachPlayer();renderPlayer()}});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&!lastPanel)cancelVoice();
  if(desktop&&viewType==='voice'&&!document.hidden)refreshQwenStatus()
 })
}
