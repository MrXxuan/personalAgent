'use strict';
// Narration and document contents are plain text; never run model output as code.
function filmLines(c,text,width,limit){
 const lines=[];
 let line='';
 for(const token of (text.match(/[a-zA-Z0-9_.,/'+-]+(?:\s+|$)|./gu)||[])){
  const v=line+token;
  if(c.measureText(v).width<=width){line=v;continue}
  if(line)lines.push(line.trim());
  line=token.trimStart();
  if(c.measureText(line).width>width){
   for(const ch of line){if(!lines.length||c.measureText(lines.at(-1)+ch).width>width)lines.push(ch);else lines[lines.length-1]+=ch}
   line=lines.pop()||''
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
function filmFrame(c,d,time){
 const full=d.seconds||1;
 let n=0,t=Math.max(0,Math.min(time,full-.001));
 while(n<d.scenes.length-1&&t>=d.duration[n])t-=d.duration[n++];
 const scene=d.scenes[n],src=d.sources[scene.source-1]||d.sources[0]||{};
 const ratio=t/d.duration[n],lift=1-(1-Math.min(1,t/.52))**3;
 const palette=[['#78E9D2','#235B72','#142b4f'],['#F7C56E','#775075','#332755'],['#A6B1FF','#434C97','#1d2e64'],['#FFAD99','#814B6F','#442b52']][n%4];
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
 c.translate(754,201+Math.sin(t*1.4)*5);
 for(let j=1;j<=3;j++){
  c.strokeStyle='#ffffff22';c.lineWidth=1;c.beginPath();c.arc(0,0,70+j*31+4*Math.sin(t+j),0,2*pi);c.stroke();
  const pos=(j%2?-1:1)*(t*.31+j*1.8);
  dot((70+j*31)*Math.cos(pos),(70+j*31)*Math.sin(pos),j===2?5:3,accent)
 }
 c.scale(.82+.18*lift,.82+.18*lift);
 c.rotate(-.105+.06*Math.sin(t*.64));
 // Three distinct motifs mark source reading, relationships and evidence.
 if(n===3){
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
 }else if(n%3===1){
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
  if(n%3===2){
   dot(0,0,65,mid);dot(0,0,52,accent);
   line(-23,1,-6,18,9,dark);line(-6,18,25,-16,9,dark)
  }else{
   line(31,36,77,86,19,dark);line(46,53,77,86,11,accent);
   dot(0,0,61,dark);dot(0,0,52,accent);dot(0,0,44,mid);
   for(let j=0;j<4;j++)line(-22,-14+j*10,22-j*2,-14+j*10,4,j===1?'white':accent)
  }
 }
 c.restore();c.save();
 font(16,680);text('小橘   /   RESEARCH NOTES',44,45,accent);
 font(15);text(d.scope,728,45,'#e0eafa');
 font(17,620);text(String(n+1).padStart(2,'0')+'   /   '+String(d.scenes.length).padStart(2,'0'),850,45);
 box(44,84,Math.min(205,30+Array.from(scene.label).length*20),34,10,accent);
 font(18,660);text(scene.label,58,108,'#122641');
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
 font(25,550);let script=filmLines(c,scene.script,840,4);
 if(script.length>3){font(21,500);script=filmLines(c,scene.script,840,3)}
 script.forEach((v,j)=>text(v,65,462-(script.length-1)*16+j*32));
 const unit=910/d.scenes.length;
 d.scenes.forEach((_,j)=>{
  box(25+j*unit,527,unit-6,4,2,'#ffffff38');
  if(j<=n)box(25+j*unit,527,Math.max(1,(unit-6)*(j===n?ratio:1)),4,2,accent)
 });
 c.restore();
 return n
}
function filmPlayer(canvas,d){
 const ctx=canvas.getContext('2d',{alpha:false});
 let elapsed=0,raf,last,playing=false;
 const step=t=>filmFrame(ctx,d,t);
 function pause(){playing=false;cancelAnimationFrame(raf);last=0}
 return {step,pause,dispose:pause,get playing(){return playing},
  seek(t){elapsed=t;last=0;return step(t)},
  play(onError,onTime){
   if(playing)return;playing=true;
   function tick(now){
    elapsed=(elapsed+(last?Math.min(100,now-last):0)/1000)%d.seconds;
    last=now;
    try{const n=step(elapsed);onTime(elapsed,n)}
    catch(e){pause();onError(e);return}
    if(playing)raf=requestAnimationFrame(tick)
   }
   raf=requestAnimationFrame(tick)
  }
 }
}
