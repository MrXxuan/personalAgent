'use strict';
// Interest data belongs to the current device. A new installation starts
// without ranking preferences, saved searches, or publisher-specific boosts.
const sectionNames={news:'资讯',papers:'论文',jobs:'求职',games:'游戏',anime:'动漫'};
const splitTerms=text=>unique(String(text||'').split(/[,，、\n]/).map(x=>x.trim()).filter(Boolean));
const inBrief=k=>!prefs.digestSections||prefs.digestSections.includes(k);
const researchTopics=()=>Array.isArray(prefs.research)?prefs.research:[];
const topicKey=()=>JSON.stringify(researchTopics());
function prepareInterests(){
 if(Array.isArray(prefs.research))return;
 const device=window.deviceInterests;
 const next={...prefs,research:[],jobTerms:[]};
 if(device&&Array.isArray(device.research)){
  next.research=device.research.filter(t=>t?.label&&t.query&&validQuery(t.query)).slice(0,6)
   .map(t=>({label:String(t.label).slice(0,40),query:t.query}));
  next.jobTerms=splitTerms(device.jobTerms);
  if(Array.isArray(device.follows)&&!localStorage.getItem('zy.prefs'))next.follows=device.follows.filter(t=>topics[t]);
 }
 if(next.job)next.jobTerms.unshift(next.job);
 if(next.paper)next.research.sort((a,b)=>Number(b.label===next.paper)-Number(a.label===next.paper));
 delete next.paper;delete next.job;
 prefs=next;save('prefs',prefs)
}
function allowedTopics(d){
 const selected=d.getAll('digestSection').filter(k=>Object.hasOwn(sectionNames,k));
 if(!selected.length)throw Error('请至少选择一个日报栏目。');
 return selected
}
function validQuery(term){
 return typeof term==='string'&&term.length<=100&&/^(?:cat:)?[A-Za-z0-9 .#+&()'/_-]+$/.test(term)&&/[A-Za-z0-9]/.test(term)
}
function paperRow(t={}){
 return `<div class="researchRow">
  <input aria-label="方向名称" name="researchLabel" maxlength="40" placeholder="方向名（可选）" value="${esc(t.label)}">
  <input aria-label="英文检索词或 arXiv 分类" name="researchQuery" maxlength="100" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="英文词组或分类号" value="${esc(t.query)}">
  <button type="button" data-research="remove" aria-label="删除方向" title="删除方向">${i('x',16)}</button></div>`
}
function interestsPanel(){
 return `<section class="interestPanel" id="myInterests">
  <h3>${i('heart',16)}兴趣与日报</h3><p class="hint">勾选每天想看的栏目。未选的栏目仍可单独浏览。</p>
  <div class="choices">${Object.entries(sectionNames).map(([k,v])=>`<label style="--tone:var(--blue)"><input type="checkbox" name="digestSection" value="${k}" ${inBrief(k)?'checked':''}><span>${v}</span></label>`).join('')}</div>
  <label>优先话题</label>
  <div class="choices">${Object.entries(topics).filter(([k])=>!sections[k]).map(([k,[name,color]])=>`<label style="--tone:${color}"><input type="checkbox" name="follow" value="${k}" ${prefs.follows.includes(k)?'checked':''}><span>${name}</span></label>`).join('')}</div>
  <label>兴趣关键词<input name="keywords" value="${esc(prefs.keywords.join('、'))}" maxlength="360" placeholder="可自由填写，多个词用逗号分隔"></label>
  <p class="hint">匹配标题、摘要和标签，优先推荐。留空时不偏向特定话题。</p>
 </section>
 <section class="interestPanel" id="paperInterests">
  <h3>${i('book-open',16)}论文方向<small>最多 6 个</small></h3>
  <p class="hint">用英文检索词或 arXiv 分类号查找论文，例如 solar energy 或 cs.SE。方向名可以用中文。留空浏览综合热门。</p>
  <div id="researchList">${researchTopics().map(paperRow).join('')||paperRow()}</div>
  <button class="moreLink" data-research="add" type="button">${i('plus',15)}添加方向</button>
  <p class="hint">检索词会通过本机服务发送到 arXiv。请勿填写私人信息。</p>
 </section>
 <section class="interestPanel" id="jobInterests">
  <h3>${i('briefcase-business',16)}求职偏好</h3>
  <label>岗位或技能关键词<input name="jobTerms" maxlength="180" value="${esc((prefs.jobTerms||[]).join('、'))}" placeholder="按岗位名称、技能或行业匹配"></label>
  <div class="prefGrid"><label>求职阶段<select name="stage">${options(['实习','校招','社招'],prefs.stage,'全部阶段')}</select></label>
  <label>意向城市<input name="city" value="${esc(prefs.city)}" maxlength="18" placeholder="不限"></label></div>
  <p class="hint">优先推荐匹配的岗位。统计以公开来源实际覆盖的样本为准。</p>
 </section>`
}
function readResearch(form){
 const seen=new Set(),out=[];
 for(const row of form.querySelectorAll('.researchRow')){
  const label=row.querySelector('[name=researchLabel]').value.trim(),query=row.querySelector('[name=researchQuery]').value.trim();
  if(!label&&!query)continue;
  if(!validQuery(query)||/[<>]/.test(label)){
   row.querySelector('input[name=researchQuery]').focus();
   throw Error('请为每个论文方向填写英文单词、词组或 arXiv 分类号，名称不能含尖括号。')
  }
  const name=label||query.slice(0,40);
  if(seen.has(name.toLowerCase())||out.some(t=>t.query.toLowerCase()===query.toLowerCase()))throw Error('请合并重复的方向名称或检索词。');
  seen.add(name.toLowerCase());out.push({label:name,query})
 }
 return out
}
function initInterests(f,focus){
 const list=f.querySelector('#researchList'),button=f.querySelector('[data-research=add]');
 function update(){button.disabled=list.children.length>=6}
 update();
 list.onclick=e=>{
  const del=e.target.closest('[data-research="remove"]');
  if(!del)return;
  del.closest('.researchRow').remove();update()
 };
 button.onclick=()=>{
  if(list.children.length>=6)return;
  list.insertAdjacentHTML('beforeend',paperRow());update();
  list.lastElementChild.querySelector('input').focus()
 };
 if(focus)f.querySelector(focus)?.scrollIntoView({block:'start'})
}
function matchJob(a){
 const text=[a.Title,a.Category,a.Summary,...a.Tags||[]].join(' ').toLowerCase();
 return (!prefs.jobTerms?.length||prefs.jobTerms.some(t=>text.includes(t.toLowerCase())))&&
  (!prefs.stage||a.Stage===prefs.stage)&&(!prefs.city||a.City?.includes(prefs.city))
}
function paperOptions(){
 let id=read('researchClient','');
 if(!/^[a-f0-9]{32}$/.test(id)){
  id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  save('researchClient',id)
 }
 return {method:'POST',headers:{'Content-Type':'application/json','X-Paper-Client':id},body:JSON.stringify({topics:researchTopics()})}
}
function rankingKey(p){
 return JSON.stringify([p.research,p.keywords,p.follows,p.digestSections,p.jobTerms,p.stage,p.city])
}
