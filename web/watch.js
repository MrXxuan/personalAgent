'use strict';
// Keep the existing report field and helper names so archived editions remain readable.
let fundState=null,fundRevision=0,watchAvailable;
function watchSummary(s){
 if(!s?.Enabled)return '已暂停跟踪。';
 const n=s.Result;
 if(n?.People?.length)return '本机已核对 '+n.People.length+' 人，'+n.People.slice(0,3).map(p=>p.Name).join('、')+(n.People.length>3?' 等。':'。');
 if(n)return n.Summary||n.Title||'已找到更新，详情见原文。';
 if(s.Warning)return s.Warning;
 if(!s.Remote)return '等待本机导入已核对的记录。';
 if(!s.Checked)return '已开启，等待首次检查。';
 return '上次检查 '+s.Checked.slice(5,10)+' '+s.Checked.slice(11,16)+'，暂无匹配内容。'
}
function fundEdition(day){
 const s=fundState;
 if(!s?.Enabled)return null;
 const result=s.Result,title=s.Title||result?.Title||'本机关注';
 if(!result)return {title,summary:watchSummary(s),url:s.Source};
 if(day<=result.Published)return {title,summary:'已发现更新，次日简报会收录。',url:result.URL};
 // A later verified record can add details without rewriting an earlier edition.
 const key=n=>JSON.stringify([n.URL,n.Published,n.People,n.Summary]);
 const done=dailyFile.some(r=>r.day<day&&r.fund?.result&&key(r.fund.result)===key(result));
 return done?null:{title,summary:watchSummary(s),url:result.URL,result}
}
function fundCard(f){
 if(!f)return '';
 const people=f.result?.People||[];
 const table=people.length?`<details data-group="fund"><summary>查看详情 · ${people.length} 人 ${i('chevron-down',15)}</summary><ol>${people.map(p=>`<li><strong>${esc(p.Name)}</strong> ${esc(p.Institution)}${p.Project?'<br>'+esc(p.Project):''}</li>`).join('')}</ol></details>`:'';
 const link=/^https:\/\//i.test(f.url||'')?btn('url','查看原文','原文 '+i('arrow-up-right',14),'moreLink',f.url):'';
 return `<section class="fundCard"><div><strong>${esc(f.title||f.result?.Title||'本机关注')}</strong>${link}</div><p>${esc(f.summary)}</p>${table}</section>`
}
function topicSummary(){
 const keys=prefs.keywords;
 return keys.length?'已关注 '+keys.length+' 个关键词，'+keys.slice(0,5).join('、')+(keys.length>5?' 等。':'。'):'还没有关注关键词。'
}
function showWatch(){
 const s=fundState;
 const matches=prefs.keywords.length?articles().filter(a=>prefs.keywords.some(k=>[a.Title,a.Summary].join(' ').toLowerCase().includes(k.toLowerCase()))).slice(0,5):[];
 const topics=`<p>${esc(topicSummary())}</p><p class="hint">对小橘说「关注 关键词」或「取消关注 关键词」，仅在已订阅的来源中优先推荐相关内容。</p>`+
  matches.map(a=>btn('article','查看详情',esc(clip(a.Title,60))+i('chevron-right',15),'settingRow',a.URL)).join('')+
  '<div class="actions">'+btn('settings','编辑关键词','编辑关键词','subtle')+btn('sources','管理订阅源','管理订阅源','subtle')+'</div>';
 let detail='';
 if(s?.Configured){
  detail=fundCard({title:s.Title,summary:watchSummary(s),url:s.Result?.URL||s.Source,result:s.Result})+
   '<p class="hint">'+(s.Remote?'按本机规则检查指定来源。':'只检查本机导入的记录。')+'更新在发布次日 '+reportTime()+' 收入简报，错过后会在下一期补入。</p>'+
   '<div class="actions">'+(s.Enabled?btn('watchOp','立即检查','立即检查','primary','check')+btn('watchOp','暂停跟踪','暂停跟踪','subtle','off'):btn('watchOp','开启跟踪','开启跟踪','primary','on'))+'</div>'
 }
 show('watch',i('book-open')+'我的关注',detail+topics)
}
async function refreshFund(op='status'){
 if(!session||watchAvailable===false&&op==='status')return;
 const revision=++fundRevision;
 const next=await control('watch/'+op);
 if(next.error||typeof next.Enabled!=='boolean')throw Error(next.error||'无法读取跟踪状态');
 if(revision!==fundRevision)return;
 fundState=next;
 watchAvailable=next.Configured;
 const r=dailyFile.find(a=>a.day===currentDay());
 if(r){
  const f=fundEdition(r.day);
  if(f&&JSON.stringify(r.fund)!==JSON.stringify(f)){
   r.fund=f;storeReport(r);
   if(viewType==='digest'&&displayed===r)showReport(r)
  }
 }
 if(viewType==='watch')showWatch();
 return next
}
async function refreshSubscriptions(configured){
 if(typeof configured==='boolean')watchAvailable=configured;
 if(configured===false){fundState=null;fundRevision++}
 if(!session||watchAvailable===false)return;
 try{
  const s=await refreshFund();
  if(s?.Enabled&&s.Remote&&!s.Result&&(!s.Checked||Date.now()-Date.parse(s.Checked)>3600000))await refreshFund('check')
 }catch{if(fundState?.Enabled)fundState.Warning='无法连接跟踪服务，请稍后重试。'}
}
async function editWatch(op){
 try{
  const s=await refreshFund(op);
  if(op==='on'&&s?.Enabled&&s.Remote&&!s.Result)await refreshFund('check')
 }catch{toast('跟踪服务暂不可用，请检查本机配置。')}
}
function isFundRequest(q){
 const s=fundState;
 if(!s?.Configured)return false;
 const normalize=text=>text.toLowerCase().replace(/\s/g,'');
 const message=normalize(q);
 return [s.Title,...s.Aliases||[]].some(name=>name&&message.includes(normalize(name)))
}
async function watchCommand(q){
 if(!isFundRequest(q))return answer(topicSummary()+(fundState?.Configured?'\n'+fundState.Title+' · '+watchSummary(fundState):''),'管理关注 →',showWatch);
 if(!canShare||!session)return answer('请在电脑端管理本机跟踪。','查看关注 →',showWatch);
 const stop=/^(?:取消|停止|暂停|别再|不再|关闭|不要)|(?:取消|停止|暂停|关闭)(?:追踪|跟踪|关注|监测|监控|订阅|提醒)/.test(q);
 const start=/追踪|跟踪|关注|监测|监控|订阅|留意|盯|提醒|帮我看着|通知我|加入.*(?:日报|简报)|整理.*(?:日报|简报)/.test(q);
 answer('正在读取本机关注列表…');
 const epoch=replyEpoch;
 try{
  const s=await refreshFund(stop?'off':start?'on':'status');
  if(epoch!==replyEpoch)return;
  if(!s?.Configured)return answer('请打开关注列表核对当前设置。','查看关注 →',showWatch);
  if(stop)return answer('已暂停跟踪「'+s.Title+'」。已保存的简报会保留。','管理关注 →',showWatch);
  if(!s.Enabled)return answer('暂未开启「'+s.Title+'」。','开启跟踪 →',showWatch);
  const reply=value=>answer((start?'已关注 · ':'')+s.Title+'\n'+watchSummary(value)+(value.Result?'':'\n更新在发布次日 '+reportTime()+' 收进简报。'),'查看关注 →',showWatch);
  reply(s);
  if(s.Remote&&!s.Result){
   const pending=replyEpoch;
   const checked=await refreshFund('check');
   if(checked&&pending===replyEpoch)reply(checked)
  }
 }catch{if(epoch===replyEpoch)answer('关注状态未确认，请检查本机配置。','管理关注 →',showWatch)}
}
// Keyword requests rank already subscribed sources. A URL in chat is never
// treated as a new source or a request to make a network connection.
function trackTopic(q){
 const m=q.match(/^(取消关注|停止关注|停止跟踪|取消跟踪|取消订阅|停止监控|停止监测|关注|跟踪|追踪|订阅|监控|监测)(?:一下|下)?[：:，,\s]*(.*)/);
 if(!m)return false;
 const term=m[2].split(/[，,。！]/)[0].replace(/(?:的)?(?:最新)?(?:相关)?(?:动态|消息|新闻|更新|资讯)$/,'').trim();
 if(!term||term.length>40||/https?:|:\/\//i.test(term)){answer('请说一个不超过 40 个字符的关键词。跟踪仅匹配已订阅的来源。');return true}
 const stop=/^(取消|停止)/.test(m[1]);
 const keys=prefs.keywords.filter(x=>x.toLowerCase()!==term.toLowerCase());
 if(!stop)keys.unshift(term);
 if(JSON.stringify(keys)!==JSON.stringify(prefs.keywords)){
  prefs.keywords=keys;prefs.revision=(prefs.revision||0)+1;save('prefs',prefs)
 }
 answer((stop?'已取消关注':'已关注')+'「'+term+'」。'+(stop?'':'会在已订阅来源中优先推荐匹配的内容。'),'管理关注 →',showWatch);
 return true
}
