'use strict';
// Build a topical report from the selected device's current results. Exports
// are user choices, so no individual's previous report ships with the app.
function showIssue(k){
 const board=boards[k], name=sections[k][0];
 const list=(active===k?filtered(k):rowsFor(k)).slice().sort((a,b)=>preferenceScore(b)-preferenceScore(a));
 const stamp=board?.AsOf?datestr(board.AsOf):'等待更新';
 const intro=k==='jobs'&&list.length?`<h4>样本中常见的技能</h4><p>${esc(skillText(list,6)||'暂无技能词统计。')}</p>`:'';
 const breakdown=unique(list.map(x=>x.Category)).map(category=>{
  const rows=list.filter(x=>x.Category===category);
  return `<h3>${esc(category)} · ${rows.length}</h3>${rows.map(a=>`<section>
   <button type="button" data-act="url" data-id="${esc(a.URL)}">${esc(a.Title)} ${i('arrow-up-right',14)}</button>
   <small>${detailMeta(normalized(a,k))}</small>
   ${a.Summary?'<p>'+esc(a.Summary)+'</p>':''}${k==='jobs'?tags(a):''}
  </section>`).join('')}`
 }).join('');
 show('issue',i('file-text')+name+' · 专题报告',`<div class="issue">
  <p>${stamp} · ${list.length} ${sections[k][3]}${board?.Stale?' · 使用缓存':''}</p>
  <p class="hint">${esc(board?.Note||'')}</p>${intro}${breakdown||'<p>当前暂无匹配内容。可以刷新栏目或调整筛选条件。</p>'}</div>`,true);
 modal.classList.add('issueDialog')
}
