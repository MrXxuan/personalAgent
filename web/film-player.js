'use strict';
// Narration and document contents are plain text; never run model output as code.
function filmLines(c,text,width,limit=Infinity){
 text=String(text||'').trim().replace(/\s+/g,' ');
 const lines=[];
 let line='';
 for(const token of (text.match(/[a-zA-Z0-9_.,/'+-]+|./gu)||[])){
  const v=line+token;
  if(c.measureText(v).width<=width){line=v;continue}
  if(line.trim())lines.push(line.trim());
  line=token.trimStart();
  if(c.measureText(line).width>width){
   line='';
   for(const ch of token){
    if(line&&c.measureText(line+ch).width>width){lines.push(line);line=''}
    line+=ch
   }
  }
 }
 if(line.trim())lines.push(line.trim());
 if(lines.length===2&&/^[^a-zA-Z]+$/.test(text)&&c.measureText(lines[1]).width<.7*width){
  const chars=Array.from(text);
  const middle=Math.ceil(chars.length/2);
  const breaks=chars.flatMap((x,j)=>/[，。？！、；]/.test(x)?[j+1]:[]);
  const index=[...breaks,middle,middle-1].find(j=>j>chars.length*.3&&j<chars.length*.7&&
   !/[，。？！、；]/.test(chars[j])&&[chars.slice(0,j),chars.slice(j)].every(v=>c.measureText(v.join('')).width<=width));
  if(index)lines.splice(0,2,chars.slice(0,index).join(''),chars.slice(index).join(''))
 }
 if(lines.length>limit){
  lines.length=limit;
  let tail=lines[limit-1];
  while(tail&&c.measureText(tail+'…').width>width)tail=Array.from(tail).slice(0,-1).join('');
  lines[limit-1]=tail+'…'
 }
 return lines
}
// Captions are never ellipsized. Prefer a natural pause near the middle,
// then distribute screen time according to how much text each page contains.
const filmCaptionCache=new WeakMap();
function filmCaptions(c,scene){
 const cached=filmCaptionCache.get(scene);
 if(cached?.script===scene.script&&cached?.font===c.font)return cached.pages;
 const pages=[];
 function split(text){
  const lines=filmLines(c,text,818),chars=Array.from(text);
  if(lines.length<=2){pages.push({lines,length:chars.length});return}
  const mid=chars.length/2;
  let cut=Math.ceil(mid),best=Infinity;
  for(let j=Math.ceil(mid*.73);j<=mid*1.27;j++){
   const cost=Math.abs(j-mid)+(/[。！？!?；;]/.test(chars[j-1])?0:/[\s，、,:]/.test(chars[j-1])?3:14);
   if(cost<best){cut=j;best=cost}
  }
  split(chars.slice(0,cut).join('').trim());
  split(chars.slice(cut).join('').trim())
 }
 split(String(scene.script||'').trim().replace(/\s+/g,' '));
 const total=pages.reduce((n,p)=>n+p.length,0)||1;
 let count=0;
 for(const page of pages)page.end=(count+=page.length)/total;
 filmCaptionCache.set(scene,{script:scene.script,font:c.font,pages});
 return pages
}
function filmFrame(c,d,time){
 if(!d.scenes.length)return -1;
 const full=d.seconds||1,elapsed=Math.max(0,Math.min(time,full));
 let n=0,start=0;
 while(n<d.scenes.length-1&&elapsed+1e-7>=start+d.duration[n])start+=d.duration[n++];
 const t=Math.max(0,elapsed-start);
 const scene=d.scenes[n],src=d.sources[scene.source-1]||d.sources[0]||{};
 const ratio=Math.min(1,t/d.duration[n]),lift=1-(1-Math.min(1,t/.52))**3;
 const palette=[['#78E9D2','#235B72','#142b4f'],['#F7C56E','#775075','#332755'],['#A6B1FF','#434C97','#1d2e64'],['#FFAD99','#814B6F','#442b52'],['#98DBFF','#256489','#192f56'],['#C8E998','#386462','#16384b']][n%6];
 const [accent,mid,dark]=palette,pi=Math.PI;
 const font=(size,weight=500)=>{c.font=weight+' '+size+'px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif'};
 function box(x,y,w,h,r,color){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
 }
 const text=(v,x,y,color='white')=>{c.fillStyle=color;c.fillText(v,x,y)};
 function line(x,y,a,b,w,color){
  c.strokeStyle=color;c.lineWidth=w;c.lineCap='round';c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke()
 }
 function dot(x,y,r,color){c.beginPath();c.arc(x,y,r,0,2*pi);c.fillStyle=color;c.fill()}
 c.save();
 const bg=c.createLinearGradient(0,40,930,410);
 bg.addColorStop(0,'#101c36');bg.addColorStop(.6,dark);bg.addColorStop(1,mid);
 c.fillStyle=bg;c.fillRect(0,0,960,540);
 for(let y=18;y<434;y+=24)for(let x=513;x<960;x+=24)dot(x,y,1.05,'#ffffff19');
 c.translate(754,215+Math.sin(t*1.4)*4);
 for(let j=1;j<=3;j++){
  c.strokeStyle='#ffffff22';c.lineWidth=1;c.beginPath();c.arc(0,0,70+j*31+4*Math.sin(t+j),0,2*pi);c.stroke();
  const pos=(j%2?-1:1)*(t*.31+j*1.8);
  dot((70+j*31)*Math.cos(pos),(70+j*31)*Math.sin(pos),j===2?5:3,accent)
 }
 const terms=Array.isArray(scene.points)?scene.points.filter(v=>typeof v==='string'&&v.trim()).slice(0,3):[];
 const motif=n%5;
 if(terms.length>=2){
  // Equal-weight cards intentionally show no direction or inferred relationship.
  terms.forEach((value,j)=>{
   const phase=j*2.1+n*.8+t*.9;
   const slide=Math.pow(1-Math.min(1,Math.max(0,t-j*.07)/.48),3);
   c.save();
   c.translate(5*Math.sin(phase)+10*slide,(j-(terms.length-1)/2)*85+3*Math.cos(phase)+8*slide);
   box(-141,-29,286,68,17,'#050e233d');
   box(-143,-34,286,68,17,'#f7fbff');
   box(-131,-23,46,46,14,mid);
   c.save();c.translate(-108,0);c.rotate(.25*Math.sin(phase));
   if(j===0){
    dot(0,0,13,accent);dot(0,0,8,mid);dot(0,0,4,'white')
   }else if(j===1){
    c.rotate(pi/4);box(-11,-11,22,22,4,accent);box(-5,-5,10,10,2,mid)
   }else{
    dot(0,-7,7,'white');dot(-7,5,7,accent);dot(7,5,7,accent)
   }
   c.restore();
   font(24,670);c.fillStyle=dark;c.textBaseline='middle';
   c.fillText(value.trim(),-68,1,197);
   c.restore()
  })
 }else{
 c.scale(.82+.18*lift,.82+.18*lift);
 c.rotate(-.105+.06*Math.sin(t*.64));
 if(motif===4){
  // Offset sheets are decorative, without invented numbers or chart data.
  for(let j=2;j>=0;j--){
   c.save();c.translate(8*j,-21*j+6*Math.sin(t*1.2+j));
   c.rotate((j-1)*.12);
   box(-101,-58,193,146,13,j===0?'#f7fbff':j===1?accent:mid);
   if(!j){
    box(-78,-34,40,9,4,mid);
    for(let i=0;i<4;i++)box(-78,-8+i*17,i===3?89:144,6,3,'#b6cbe2');
    box(-81,-12+Math.round((1-Math.cos(t*1.3))*1.5)*17,151,14,4,accent+'a8');
    box(50,-58,19,32,3,mid)
   }
   c.restore()
  }
 }else if(motif===3){
  // An open notebook with a moving reading guide.
  for(const side of [-1,1]){
   c.save();c.scale(side,1);c.transform(1,-.16,0,1,0,0);
   box(-2,-72,113,165,10,accent);box(-1,-81,106,161,8,'#d6e0f5');
   box(0,-85,102,159,6,'#fafbff');
   for(let j=0;j<7;j++){
    const y=-61+16*j;
    if((j+1)%7===Math.floor((t*.85+side+2)%7))box(12,y-4,78,13,3,accent);
    box(15,y,j===0?42:70-(j%3)*6,5,2,j===0?mid:'#acbdd3')
   }
   c.restore()
  }
  line(0,-80,0,74,2,'#becce1');box(48,-114,17,56,3,accent)
 }else if(motif===1){
  const points=Array.from({length:6},(_,j)=>{const angle=j*pi/3+.17*Math.cos(t*.6);return [Math.cos(angle)*109,Math.sin(angle)*103]});
  points.forEach(([x,y],j)=>{
   const [px,py]=points[(j+1)%6];line(x,y,px,py,2,'#e7f7ff70');line(x,y,0,0,3,'#edfaffab');
   const f=(t*.42+j*.23)%1;dot(x*f,y*f,4,'white')
  });
  points.forEach(([x,y],j)=>{dot(x,y,17+3*Math.sin(t*2+j),j%2?accent:'#eaf5ff');dot(x,y,6,mid)});
  dot(0,0,53,'#ffffff2b');dot(0,0,39,'#eff6ff');dot(0,0,23,accent);dot(0,0,10,dark)
 }else{
  c.save();c.rotate(.29);box(-69,-92,151,193,15,accent);c.restore();
  box(-88,-105,153,198,14,'#f7fbff');
  box(-66,-79,42,9,4,mid);box(-66,-53,112,5,2,'#a5bbd4');
  box(-66,-37,91,5,2,'#a5bbd4');box(-66,-21,101,5,2,'#a5bbd4');
  for(let j=0;j<3;j++)box(-66,23+j*16,75+j*6,5,2,'#c2d3e6');
  c.translate(45+10*Math.sin(t),23+9*Math.cos(t*.8));
  if(motif===2){
   dot(0,0,65,mid);dot(0,0,52,accent);
   line(-23,1,-6,18,9,dark);line(-6,18,25,-16,9,dark)
  }else{
   line(31,36,77,86,19,dark);line(46,53,77,86,11,accent);
   dot(0,0,61,dark);dot(0,0,52,accent);dot(0,0,44,mid);
   for(let j=0;j<4;j++)line(-22,-14+j*10,22-j*2,-14+j*10,4,j===1?'white':accent)
  }
 }
 }
 c.restore();c.save();
 font(16,680);text('小橘   /   RESEARCH NOTES',44,45,accent);
 font(15);c.textAlign='right';text(filmLines(c,d.scope,295,1)[0]||'',814,45,'#e0eafa');c.textAlign='left';
 font(17,620);text(String(n+1).padStart(2,'0')+'   /   '+String(d.scenes.length).padStart(2,'0'),850,45);
 font(18,660);
 const label=filmLines(c,scene.label,460,1)[0]||'';
 box(44,84,30+c.measureText(label).width,34,10,accent);
 text(label,58,108,'#122641');
 c.save();c.translate(0,12*(1-lift));
 font(43,740);let headline=filmLines(c,scene.heading,543,3);
 if(headline.length>2){font(36,710);headline=filmLines(c,scene.heading,549,3)}
 headline.forEach((v,j)=>text(v,43,178+j*53));
 c.restore();
 const ref=src.ref||'本机材料';
 font(15,550);text(filmLines(c,ref,510,1)[0]||'',45,325,accent);
 font(16);filmLines(c,src.kind==='file'?'已导入的文档':(src.title||''),547,2).forEach((v,j)=>text(v,45,351+j*21,'#c7d8eb'));
 box(24,394,912,119,19,'#071123b8');
 box(44,419,4,67,2,accent);
 font(28,560);
 const pages=filmCaptions(c,scene);
 const page=pages.find(p=>ratio<p.end)||pages.at(-1);
 page.lines.forEach((v,j)=>text(v,65,463-(page.lines.length-1)*19+j*38));
 if(pages.length>1)pages.forEach((p,j)=>dot(909,453+12*(j-(pages.length-1)/2),3,p===page?accent:'#ffffff50'));
 // A continuous elapsed-time track also works when scene lengths differ.
 box(25,526,910,5,2.5,'#ffffff38');
 if(elapsed>0)box(25,526,910*elapsed/full,5,2.5,accent);
 let mark=0;
 for(let j=0;j<d.duration.length-1;j++){
  mark+=d.duration[j];
  box(24+910*mark/full,526,2,5,0,'#101c36')
 }
 c.restore();
 return n
}
function filmPlayer(canvas,d){
 const ctx=canvas.getContext('2d',{alpha:false});
 let elapsed=0,raf,last=null,playing=false;
 const step=t=>filmFrame(ctx,d,t);
 function pause(){playing=false;cancelAnimationFrame(raf);last=null}
 return {step,pause,dispose:pause,get playing(){return playing},
  seek(t){elapsed=Math.max(0,Math.min(t,d.seconds));last=null;return step(elapsed)},
  play(onError,onTime){
   if(playing||!d.scenes.length)return;
   if(elapsed>=d.seconds)elapsed=0;
   playing=true;
   function tick(now){
    elapsed=Math.min(d.seconds,elapsed+(last===null?0:Math.max(0,now-last)/1000));
    last=now;
    if(elapsed>=d.seconds)pause();
    try{const n=step(elapsed);onTime(elapsed,n)}
    catch(e){pause();onError(e);return}
    if(playing)raf=requestAnimationFrame(tick)
   }
   raf=requestAnimationFrame(tick)
  }
 }
}
