'use strict';
// The plan is a reading guide. Actual runtime always follows the reviewed script.
const filmDepths={auto:'自适应',brief:'速览',deep:'深入讲解'};
const filmMaxScenes=60;
const filmTime=t=>Math.floor(t/60)+':'+String(Math.floor(t)%60).padStart(2,'0');
const filmTopics=[
 ['局限',/局限|限制|不足|尚未|未能|未来工作|适用范围|只适用|不能|limitation|future work|caveat|cannot|failure case/i],
 ['结果',/结果|提高|降低|下降|提升|相比|优于|减少|达到|增加|实验表明|结果显示|改善|result|outperform|improv|reduc|compared|achiev|accuracy/i],
 ['实验',/实验|数据集|对照|测试|测量|基准|评估|样本|消融|experiment|ablation|benchmark|evaluat|dataset|sample size/i],
 ['方法',/方法|设计|采用|引入|提出|训练|推理|实现|机制|通过|模型|算法|架构|method|propose|train|algorithm|architect|approach|using /i],
 ['问题',/挑战|现有|问题|困难|以往|背景|难以|研究目的|problem|existing|challenge|motivation|background|introduction/i],
 ['结论',/结论|总结|综上|表明|意味着|conclu|suggest|indicate/i]
];
function filmSentences(raw){
 const unique=new Set(),out=[];
 const text=String(raw).replace(/https?:\/\/[^\s。]+/g,' ').replace(/[#*_`]/g,'')
  .replace(/\r/g,'').replace(/([a-zA-Z,])\n([a-z])/g,'$1 $2')
  .replace(/([。！？!?])|([.])(?=\s|$)/g,'$&\n');
 for(let line of text.split(/\n+/)){
  line=line.replace(/\s+/g,' ').trim();
  const key=line.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  if(!key||unique.has(key))continue;
  unique.add(key);out.push(line)
 }
 return out
}
function filmLoad(str){
 const latin=str.match(/[a-z]+(?:[-'][a-z]+)*/gi)||[];
 const digits=str.match(/\d+(?:[.,]\d+)*%?/g)||[];
 const other=str.replace(/[a-z0-9]/gi,'').match(/[\p{L}\p{N}]/gu)||[];
 const pauses=str.match(/[，。！？、：；,.!?:;]/g)||[];
 return other.length+latin.reduce((a,v)=>a+Math.max(1.45,Math.min(4,v.length*.37)),0)
  +digits.reduce((a,v)=>a+Math.min(10,v.length+1),0)+pauses.length*.85
}
function planFilm(d){
 const depth=d.depth||'auto';
 const sources=d.sources.map(x=>{
  const lines=filmSentences(x.text);
  const text=lines.join(' ');
  const units=filmLoad(text);
  const topics=filmTopics.filter(([,re])=>re.test(text)).map(([label])=>label);
  const evidence=new Set(text.match(/\d+(?:[.,]\d+)?(?:%|倍|x|ms|秒|天|项|个|人|组|GB|MB|KB|Hz)/gi)||[]).size;
  // Diminishing returns for long texts. Reward distinct aspects and quantitative evidence.
  let base=units?Math.round(Math.sqrt(units/5.2)+topics.length*.77+Math.min(evidence,6)*.55):0;
  const weight=({brief:.46,auto:1,deep:1.48})[depth];
  const count=units?Math.max(1,Math.min(Math.ceil(units/17),Math.round(base*weight))):0;
  return {lines,topics,units,count}
 });
 const total=sources.reduce((a,b)=>a+b.count,0);
 // Leave space for the model to expand unusually dense passages.
 const cap=depth==='brief'?18:depth==='deep'?50:42;
 if(total>cap){
  const free=cap-sources.filter(x=>x.count).length;
  for(const x of sources)if(x.count)x.count=1+Math.floor(free*x.count/total)
 }
 const count=sources.reduce((a,b)=>a+b.count,0);
 const range=sources.map(x=>x.count*Math.min(12,Math.max(3,x.units/4.6))).reduce((a,b)=>a+b,0);
 return {sources,count,low:Math.max(0,Math.floor(.78*range)),high:Math.ceil(1.28*range),
  topics:[...new Set(sources.flatMap(x=>x.topics))]}
}
function estimateFilm(d){
 d.timed=false;
 d.duration=d.scenes.map(x=>Math.max(2,Math.ceil(filmLoad(x.script)/4.7+.35)));
 d.seconds=d.duration.reduce((a,b)=>a+b,0)
}
function filmPieces(line,max=78){
 const parts=[];
 let rest=Array.from(line.trim());
 while(rest.length>max){
  const limit=rest.slice(0,max);
  let cut=limit.findLastIndex(ch=>/[，、：；,;:。\s]/.test(ch))+1;
  if(cut<max*.45)cut=max;
  const piece=rest.splice(0,cut).join('').trim();
  if(piece)parts.push(piece)
 }
 if(rest.length&&rest.join('').trim())parts.push(rest.join('').trim());
 return parts
}
function localScenes(d){
 const plan=planFilm(d),scenes=[];
 for(const [i,item] of plan.sources.entries()){
  const chunks=[];
  for(const line of item.lines){
   const label=filmTopics.find(([,re])=>re.test(line))?.[0]||'摘录';
   const pieces=filmPieces(line);
   chunks.push({label,pieces,score:(label==='摘录'?0:3)+(/\d+(?:\.\d+)?(?:%|倍|x|ms|个|位|项|人|次|组)/.test(line)?2:0)+(line.length>15?1:-1)})
  }
  if(!chunks.length)continue;
  // Select complete passages across the source rather than reading only the abstract.
  const next=new Set(),budget=Math.max(1,item.count);
  let used=0;
  function take(n){
   if(n<0||next.has(n))return;
   const size=chunks[n].pieces.length;
   if(used+size>budget)return;
   used+=size;next.add(n)
  }
  const ranked=chunks.map((x,n)=>({...x,n})).sort((a,b)=>b.score-a.score||a.n-b.n);
  if(budget>2)take(0);
  for(const key of ['结果','方法','局限','实验','问题','结论']){
   if(!Array.from(next).some(j=>chunks[j].label===key))take(ranked.find(x=>x.label===key&&x.pieces.length<=budget-used)?.n??-1)
  }
  if(budget>1)take(chunks.length-1);
  for(let n=1;n<budget&&used<budget;n++)take(Math.floor(n*chunks.length/budget));
  for(const x of ranked)take(x.n);
  if(!next.size){
   const pieces=chunks[0].pieces;
   chunks[0].pieces=pieces.slice(0,budget);
   if(pieces.length>budget)chunks[0].pieces[budget-1]=shortText(chunks[0].pieces[budget-1],76)+'…';
   next.add(0)
  }
  for(const j of Array.from(next).sort((a,b)=>a-b)){
   const {label,pieces}=chunks[j];
   const heading=clip(pieces[0].split(/[，。！？,!?：:]/)[0]||pieces[0],22);
   for(const [k,script] of pieces.entries()){
    scenes.push({source:i+1,label:k?'接上段':label,heading,script})
   }
  }
 }
 return scenes
}

// For long files sample the entire locally read range before review. Keep
// contiguous passages and mark omissions, so results near the end can survive.
function filmExcerpt(raw){
 const text=Array.from(raw.slice(0,240000)).slice(0,120000);
 if(text.length<=12000)return text.join('');
 const size=Math.ceil(text.length/12);
 const out=[];
 for(let k=0;k<12;k++){
  const part=text.slice(k*size,(k+1)*size);
  const groups=part.join('').replace(/([。！？])|([.!?])\s+/g,'$&\n\n').split(/\n\s*\n/u);
  const index=k===0?0:groups.findIndex(g=>filmTopics.slice(0,4).some(([,re])=>re.test(g)));
  let chunk=Array.from(groups.slice(Math.max(0,index)).join(' ').trim());
  if(k===11||(k>0&&chunk.length<420&&part.length>chunk.length))chunk=part.slice(-990);
  if(chunk.length>990){
   chunk=k===11?chunk.slice(-990):chunk.slice(0,990);
   if(k!==11){
    const end=chunk.findLastIndex(ch=>/[。！？.!?]/.test(ch));
    if(end>600)chunk.length=end+1
   }
  }
  if(chunk.length)out.push(chunk.join('').trim())
 }
 return out.join('\n[…]\n')
}
