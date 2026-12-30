'use strict';

const reportGroups = [
 ['papers','论文','book-open'],
 ['jobs','求职','briefcase-business'],
 ['news','媒体','newspaper'],
 ['games','游戏','gamepad'],
 ['anime','动漫','tv']
];

// Keep the spoken and displayed editions grounded in the same saved issue.
function reportExcerpt(text){
 const line=String(text||'').replace(/\s+/g,' ').trim();
 if(Array.from(line).length<=66)return line;
 const first=line.match(/^.{10,65}[。！？]/u);
 if(first)return first[0];
 const clause=line.match(/^(.{16,62})[，；、]/u);
 return clause?clause[1]+'。':Array.from(line).slice(0,60).join('')+'…'
}

function reportSkills(line){
 // Only condense the local, structured sample count. Preserve notes on coverage.
 const counts=line.match(/^本次 (\d+) 份岗位样本中，(.+?)。(.+)$/);
 if(!counts)return line;
 const terms=counts[2].split('、').slice(0,2).map(s=>s.replace(/^(.+) (\d+)\/\d+$/,'$2 份提到 $1'));
 return counts[1]+' 份岗位样本中，'+terms.join('，')+'。'+counts[3]
}

function reportPoints(r){
 const points=[];
 const add=(key,text)=>{
  const copy=reportExcerpt(text);
  if(copy&&points.length<3&&!points.some(p=>p.copy===copy||key&&p.key===key))
   points.push({key,copy})
 };
 if(r.fund?.result)add('fund',(r.fund.title||'本机关注')+'，'+r.fund.summary);
 const lines=(r.ai||'').replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1')
  .split(/\n+/).map(s=>s.replace(/[*#`]/g,'').replace(/^\s*(?:[-•]|\d+[.、)])\s*/,'').trim())
  .filter(s=>s.length>=7&&!/[：:]$/.test(s));
 const sections=lines.length===1?lines[0].replace(/([。！？])\s*/g,'$1\n').split('\n'):lines;
 for(const text of sections){
  if(text.length<6)continue;
  const key=/^(?:【|「)?(?:科研|论文|研究)/.test(text)?'papers':
   /^(?:【|「)?(?:求职|岗位|就业)/.test(text)?'jobs':
   /^(?:【|「)?(?:游戏|休闲|娱乐)/.test(text)?'games':
   /^(?:【|「)?(?:动漫|新番)/.test(text)?'anime':'';
  add(key,text)
 }
 const entries=r.entries;
 const paper=entries.find(a=>a.k==='papers'&&/[\u4e00-\u9fff]/.test(a.summary));
 if(paper)add('papers',paper.summary);
 else if(entries.some(a=>a.k==='papers'))add('papers',entries.find(a=>a.k==='papers').title);
 if(r.skillsLine)add('jobs',reportSkills(r.skillsLine));
 const news=entries.find(a=>a.k==='news');
 if(news)add('news',news.title);
 for(const a of entries){
  if(points.length===3)break;
  const category=a.sub?.split(' · ')[0];
  const title=['games','anime'].includes(a.k)?[category,'《'+a.title+'》',a.sub?.split(' · ')[1]].filter(Boolean).join(' '):a.title;
  add(a.k,title)
 }
 return points
}

function reportSpeechText(r){
 const points=reportPoints(r);
 if(!points.length)return '本期简报还没有可朗读的内容。';
 return (r.day===currentDay()?'今日简报。':r.day.replace(/(\d+)-(\d+)-(\d+)/,'$1年$2月$3日')+'简报。')+
  points.map(({copy})=>copy.replace(/C\+\+/gi,'C 加加').replace(/https?:\/\/[^\s]+/g,'')
   .replace(/[，。…、；\s]+$/,'').replace(/^(?:【|「)(.+?)(?:】|」)/,'$1，')+'。').join('')
}

function reportHighlights(r){
 return reportPoints(r).map(({copy},j)=>`<li><span aria-hidden="true">0${j+1}</span><p>${esc(copy)}</p></li>`).join('')
}

function reportSources(r){
 const groups=reportGroups.map(([key,label,icon])=>{
  const entries=r.entries.filter(a=>a.k===key||key==='news'&&!reportGroups.some(([k])=>a.k===k));
  if(!entries.length)return '';
  const items=entries.map(a=>{
   const date=a.date&&['news','jobs','papers'].includes(a.k)?datestr(a.date):'';
   const info=[a.sub||a.source,date].filter(Boolean).join(' · ');
   return btn('url',a.title,`<div><small>${esc(info)}</small>
    <strong>${esc(a.title)} ${i('arrow-up-right',13)}</strong>
    ${a.summary&&a.summary!==a.title?' <p>'+esc(clip(a.summary,122))+'</p>':''}</div>`,'brief',a.url)
  }).join('');
  return `<details data-group="${key}">
   <summary>${i(icon,17)}${label}<span>${entries.length} 条</span>${i('chevron-down',15)}</summary>
   ${key==='jobs'&&r.skillsLine?'<p class="briefStat">'+esc(r.skillsLine)+'</p>':''}
   ${items}</details>`
 }).join('');
 if(!groups)return empty('newspaper','正在读取各栏资料…');
 return `<div class="reportLabel">按主题查看原文</div>${groups}
  ${r.boardDates?.length?`<p class="reportDates">${esc(r.boardDates.join(' · '))}</p>`:''}`
}

// AI generation can finish while the reader is browsing a previously opened group.
function refreshCompactReport(r){
 if(viewType!=='digest'||!modal.open||displayed!==r||!modal.classList.contains('compactDigest'))return;
 const content=modal.querySelector('.modalContent');
 const sources=content.querySelector('.reportSources');
 const offset=sources.getBoundingClientRect().top;
 const scrolled=offset<content.getBoundingClientRect().top;
 const busy=modelBusy===r.day;
 const more=content.querySelector('.reportAnalysis');
 const button=content.querySelector('[data-act="analysis"]');
 if(button)button.disabled=busy;
 content.querySelector('.reportPoints').innerHTML=reportHighlights(r);
 content.querySelector('#analysisText').innerHTML=analysisMarkup(r);
 more.hidden=!(r.ai||r.error||busy);
 const status=!!(busy||r.error);
 if(status!==more.classList.contains('reportStatus')){
  if(status)more.dataset.wasOpen=String(more.open);
  more.open=status||more.dataset.wasOpen==='true';
  more.classList.toggle('reportStatus',status)
 }
 more.querySelector('summary span').textContent=r.model||'';
 if(scrolled)content.scrollTop+=sources.getBoundingClientRect().top-offset
}

function compactReport(r){
 const keep=modal.open&&viewType==='digest'&&displayed?.day===r.day;
 const expanded=keep?[...modal.querySelectorAll('details[data-group][open]')].map(el=>el.dataset.group):[];
 const scroll=keep?modal.querySelector('.modalContent').scrollTop:0;
 displayed=r;
 const same=r.day===currentDay();
 const heading=`<img class="reportKitten" src="kitten.svg" alt="">
  <span>${same?'今日简报':'每日简报'}<small>${esc(r.day)} · ${r.entries.length} 条精选 · ${fmtTime(r.time)} ${dailyFile.includes(r)?'已保存':'预览'}</small></span>`;
 const pending=same?nPending():0;
 const actions=`<div class="digestActions">
  ${btn('readReportAloud','朗读简报',i('volume-2',16)+'朗读','subtle')}
  ${same?btn('rebuild','更新本期',i('refresh-cw',15)+'更新本期','subtle'):''}
  ${btn('nav','简报存档',i('clock-3',15)+'存档','subtle','history')}
  ${canShare?btn('analysis','AI 速读',i('sparkles',15)+'AI 速读','primary','daily'):''}
 </div>`;
 const todo=pending?`<details data-group="todo">
  <summary>${i('circle-check-big',17)}待办提醒<span>${pending} 项</span>${i('chevron-down',15)}</summary>
  ${tasks.filter(a=>!a.done).slice(0,3).map(taskRow).join('')}
  ${btn('nav','所有待办','所有待办'+i('chevron-right',14),'moreLink','todo')}
 </details>`:'';
 show('digest',heading,`${actions}
 <ol class="reportPoints" aria-label="本期重点" aria-live="polite"></ol>
 ${fundCard(r.fund)}
 <details class="reportAnalysis" data-group="ai" hidden>
  <summary>${i('sparkles',17)}完整速读<span></span>${i('chevron-down',15)}</summary>
  <div id="analysisText" role="status"></div>
 </details>
 <div class="reportSources">${todo}${reportSources(r)}</div>`,true);
 modal.classList.add('compactDigest');
 for(const el of modal.querySelectorAll('details[data-group]'))el.open=expanded.includes(el.dataset.group);
 refreshCompactReport(r);
 modal.querySelector('.modalContent').scrollTop=scroll
}
