'use strict';

const studioExamples = {
  game: String.raw`// 小橘摘星记 · 修改这三项就能调整难度
const target = 12, lives = 3, speed = 190;
const tau = Math.PI * 2;
function rnd(i) {
  const n = Math.sin(i * 73.137) * 5743;
  return n - Math.floor(n);
}
function frame(ctx, t, dt, input, state) {
  const s = state, k = input.keys || {};
  const start = input.pressed || k.Space || k[' '] || k.Enter;
  const step = Math.min(dt, 0.06);
  if (!s.mode) s.mode = 'ready';
  if (s.mode !== 'play' && start && !s.held) {
    Object.assign(s, { mode:'play', x:480, tilt:0, total:0, life:lives,
      age:0, next:0, seq:0, guard:0, drops:[], sparks:[] });
  }
  s.held = !!start;
  const playing = s.mode === 'play';
  const phase = playing ? t : 0;

  // 基本图形
  function dot(x,y,r,color,ry=r) {
    ctx.fillStyle=color;
    ctx.beginPath(); ctx.ellipse(x,y,r,ry,0,0,tau); ctx.fill();
  }
  function pill(x,y,w,h,r,color) {
    ctx.fillStyle=color;
    ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fill();
  }
  function text(str,x,y,size,color,edge=0) {
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.font='900 '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif';
    if (edge) {
      ctx.strokeStyle='#28346e'; ctx.lineWidth=edge; ctx.lineJoin='round';
      ctx.strokeText(str,x,y+3);
    }
    ctx.fillStyle=color; ctx.fillText(str,x,y);
  }
  function star(x,y,r,a=0) {
    ctx.save(); ctx.translate(x,y); ctx.rotate(a);
    ctx.beginPath();
    for (let i=0;i<10;i++) {
      const d=i%2 ? r*0.51:r, b=i*tau/10;
      ctx.lineTo(Math.sin(b)*d,-Math.cos(b)*d);
    }
    ctx.closePath(); ctx.lineJoin='round'; ctx.lineWidth=r*0.21;
    ctx.strokeStyle='#ef9039'; ctx.stroke();
    ctx.fillStyle='#ffe25f'; ctx.fill();
    dot(-r*0.15,-r*0.21,r*0.14,'#fffad4');
    ctx.restore();
  }
  function rock(x,y,r,a) {
    ctx.save(); ctx.translate(x,y); ctx.rotate(a);
    dot(0,0,r,'#423d76'); dot(-1,-2,r-3,'#ab9cc8');
    dot(2,2,r-5,'#8476a9');
    dot(-6,-5,6,'#5e528a'); dot(7,4,4,'#564c7d');
    ctx.restore();
  }

  // 晚霞、远星与行星环
  const sky=ctx.createLinearGradient(0,0,0,540);
  sky.addColorStop(0,'#1c2362'); sky.addColorStop(0.48,'#594ca2');
  sky.addColorStop(0.82,'#ac79c4'); sky.addColorStop(1,'#ffc6ac');
  ctx.fillStyle=sky; ctx.fillRect(0,0,960,540);
  for (let i=1;i<125;i++) {
    const x=rnd(i)*960, y=(rnd(i+200)*540+phase*(5+i%7))%540;
    const r=0.7+1.4*rnd(i+461)+0.4*Math.sin(i+phase*3);
    dot(x,y,r,i%3?'#fffaffab':'#f6dbff72');
    if (i%11===0) {
      dot(x,y,1,'#fffaed',r*4); dot(x,y,r*3,'#fffaed',1);
    }
  }
  function planet(x,y,r,top,bottom) {
    ctx.save(); ctx.translate(x,y); ctx.rotate(-0.38); ctx.scale(r,r);
    const g=ctx.createLinearGradient(0,-1,0,1);
    g.addColorStop(0,top); g.addColorStop(1,bottom);
    dot(0,0,1,g);
    ctx.save(); ctx.clip();
    dot(-0.13,-0.48,1.05,'#ffffff25',0.14);
    dot(0.35,0.52,0.98,'#40319233',0.095);
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(0,0,1.55,0.26,0,-1,Math.PI+1);
    ctx.strokeStyle='#ffede791'; ctx.lineWidth=0.1; ctx.stroke();
    ctx.restore();
  }
  planet(104,123,76,'#ffca90','#dc4f97');
  planet(868,406,103,'#8ae8f4','#5653ca');
  planet(746,90,19,'#e2cbff','#9863cf');
  for (let i=0;i<18;i++) {
    const x=i*62-44, y=527+Math.sin(i*0.7)*15;
    dot(x,y,68,'#ffdbe6',32+25*rnd(i+4));
    dot(x+18,y+24,73,'#fff0e0',31+20*rnd(i));
  }

  // 泡泡飞船和橘猫
  function ship(x,y,scale,angle) {
    ctx.save(); ctx.translate(x,y); ctx.scale(scale,scale); ctx.rotate(angle);
    dot(0,27,17,'#adf7ff70',15+4*Math.sin(phase*23));
    dot(0,26,10,'#fffbd9',11+2*Math.sin(phase*24));
    dot(0,-7,42,'#edffff');
    dot(0,-7,39,'#86d9f2');
    dot(0,-4,37,'#bdebff');
    ctx.save(); ctx.translate(0,-4);
    for (let d of [-1,1]) {
      ctx.save(); ctx.scale(d,1);
      ctx.beginPath(); ctx.moveTo(7,-23); ctx.lineTo(25,-34);
      ctx.lineTo(27,-8); ctx.fillStyle='#ec812a'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(15,-22); ctx.lineTo(23,-29);
      ctx.lineTo(24,-14); ctx.fillStyle='#ffbd96'; ctx.fill();
      ctx.restore();
    }
    dot(0,-6,29,'#ffac42',23);
    for (let i=-1;i<=1;i++) dot(i*7,-24,2.2,'#e67921',4.7-Math.abs(i));
    dot(0,3,24,'#fff2d7',12);
    for (let d of [-1,1]) {
      dot(11*d,-7,3.5,'#442a39',4.6); dot(11*d-1,-9,1.4,'white');
      dot(19*d,-1,4,'#ff9282',2.5);
      ctx.beginPath(); ctx.moveTo(0,0); ctx.quadraticCurveTo(d*2,4,d*5,1);
      ctx.strokeStyle='#57343b'; ctx.lineWidth=1.25; ctx.stroke();
    }
    dot(0,-2,2.6,'#8b4841',1.8); ctx.restore();
    dot(0,15,52,'#343877',16); dot(0,13,51,'#4384e2',14);
    dot(0,10,52,'#f6fdff',10); dot(0,8,43,'#9deeff',6);
    for (let d of [-1,1]) dot(d*14,7,6,'#fff1cf',5);
    for (let j=-2;j<=2;j++) dot(17*j,23-j*j,2.5,'#fff6a0');
    ctx.restore();
  }
  if (!playing) {
    const home=s.mode==='ready', won=s.mode==='won';
    ship(480,150,2.15,-0.09);
    star(315,145,27,-0.2); star(632,114,35,0.25); star(603,182,13,-0.21);
    rock(186,324,29,0.2); rock(788,220,20,-0.54);
    text(home?'小橘摘星记':won?'满载而归！':'返航修理中',480,287,67,'#fff3c1',11);
    text(home?'接住 '+target+' 颗星星，躲开陨石': '本次收集了 '+s.total+' 颗星星',480,351,24,'white',5);
    pill(332,392,296,61,31,'#733e82'); pill(332,386,296,61,31,'#ffac36');
    pill(332,383,296,57,31,'#ffe786');
    text(home?'点击或按空格出发':'点击或按空格重玩',480,412,24,'#582f4b');
    text('拖动飞船  /  方向键左右移动',480,474,18,'#fff',4);
    return;
  }

  // 航行、碰撞和得分
  s.age+=step;
  const dir=Number(!!k.ArrowRight)-Number(!!k.ArrowLeft);
  const delta=dir ? dir*step*580 : input.down ? (input.x-s.x)*(1-Math.exp(-step*16)) : 0;
  s.x=Math.min(910,Math.max(50,s.x+delta));
  s.tilt+=((dir || Math.tanh(delta*0.2))*0.1-s.tilt)*(1-Math.exp(-step*10));
  if (s.age>=s.next) {
    const n=s.seq++;
    s.drops.push({x:n?60+840*rnd(n+70):480,y:-24,bad:n%3===2,id:n});
    s.next=s.age+Math.max(0.46,0.75-s.total*0.02);
  }
  s.drops=s.drops.filter(p=>{
    p.y+=(speed+s.total*7)*step;
    if (Math.abs(p.x-s.x)<53 && Math.abs(p.y-434)<37) {
      if (!p.bad || s.age>=s.guard) {
        if (p.bad) {s.life--; s.guard=s.age+1.3}
        else s.total++;
        for (let j=0;j<10;j++) s.sparks.push({x:p.x,y:p.y,a:j*tau/10,age:0,bad:p.bad});
      }
      return false;
    }
    if (p.bad) rock(p.x,p.y,23,t*2);
    else star(p.x,p.y,22,0.33*Math.sin(t*5+p.id));
    return p.y<570;
  });
  s.sparks=s.sparks.filter(p=>{
    const f=(p.age+=step)*2.5;
    if (f>=1) return false;
    dot(p.x+Math.cos(p.a)*60*f,p.y+Math.sin(p.a)*60*f+30*f*f,5*(1-f),p.bad?'#ff9cb5':'#fff39a');
    return true;
  });
  if (s.age<s.guard && Math.sin(t*28)>0) ctx.globalAlpha=0.48;
  ship(s.x,439,1,s.tilt); ctx.globalAlpha=1;
  pill(22,19,151,49,24,'#1b205fc9'); star(52,44,15);
  text(s.total+' / '+target,119,45,24,'white');
  pill(794,19,144,49,24,'#1b205fc9');
  text('护盾 × '+s.life,866,45,22,'#ffccd4');
  if (s.total>=target || !s.life) s.mode=s.life?'won':'lost';
}`,
  video: String.raw`// 极光之湖 · 每层景物随镜头以不同速度移动
const loop = 8, water = 347;
const tau = 2*Math.PI;
const {sin,cos,exp,abs} = Math;
function noise(i) {
  const n = sin(i*194.39+131)*153.61;
  return n-Math.floor(n);
}
function frame(ctx,t,dt,input,state) {
  const cycle = (t%loop)/loop, a = tau*cycle, pan = sin(a);
  function fade(top,bottom,...colors) {
    const g=ctx.createLinearGradient(0,top,0,bottom);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  }
  function disk(x,y,r,color) {
    ctx.beginPath(); ctx.arc(x,y,r,0,tau);
    ctx.fillStyle=color; ctx.fill();
  }
  function glow(x,y,r,c) {
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,c); g.addColorStop(1,'#00000000');
    ctx.fillStyle=g; ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  function poly(color,...p) {
    ctx.fillStyle=color; ctx.beginPath();
    for (let i=0;i<p.length;i+=2) ctx.lineTo(p[i],p[i+1]);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(480,270); ctx.scale(1.04-0.035*cos(a),1.04-0.035*cos(a));
  ctx.translate(-480,-270);
  ctx.fillStyle=fade(0,water,'#070b2b','#12326c','#3783a1','#d3efe9');
  ctx.fillRect(0,0,960,water+1);
  for (let j=0;j<224;j++) {
    const r=0.5+noise(j+20)*1.25;
    ctx.globalAlpha=0.53+0.36*sin(a*2+j);
    ctx.fillStyle=j%6?'#c0efff':'#fff4c7';
    ctx.fillRect(960*noise(j),285*noise(j+360),r,r);
  }
  ctx.globalAlpha=1;

  // 极光幕。用带透明度的光柱叠出颜色和褶皱。
  ctx.globalCompositeOperation='lighter';
  for (let j=0;j<199;j++) {
    const x=j*5-30;
    const fold=x/61+0.55*sin(a+x/119);
    const y=98+53*sin(x/134+0.5*sin(a))+22*sin(fold)+9*sin(3*fold+cos(a));
    const h=172+31*cos(fold+a);
    const g=fade(y-h,y+23,'#705aff00','#754cdc34','#227acb62','#29ffbebd','#06cae000');
    ctx.globalAlpha=(0.73+0.27*sin(2*fold+a))*(0.69+0.31*noise(j))*(1-0.63*x/960);
    ctx.fillStyle=g;
    ctx.fillRect(x,y-h,5,h+30);
  }
  ctx.globalAlpha=1;
  const moon=714-3*pan;
  glow(moon,108,165,'#82cbff7a'); glow(moon,108,67,'#b9fcffc2');
  disk(moon,108,27,'#fffbe1');
  for (let i=0;i<3;i++) {
    const u=(cycle+i/3+0.08)%1;
    if (u>0.21) continue;
    const x=477+160*i-288*u/0.21, y=14+150*u/0.21;
    const trail=ctx.createLinearGradient(x,y,x+95,y-50);
    trail.addColorStop(0,'#ecffff'); trail.addColorStop(1,'#abecff00');
    ctx.globalAlpha=sin(Math.PI*u/0.21);
    poly(trail,x,y-1.5,x+104,y-54,x,y+1);
    glow(x,y,9,'#91faffdc');
  }
  ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';

  // 山脊由两组相接的岩面和薄雪组成。
  function peak(x,y,w,skew) {
    const h=water-y;
    for (const side of [-1,1]) {
      const ridge=[x,y], snow=[x,y];
      const rock=side<0?'#162851':'#365e94';
      const ice=side<0?'#5487b8':'#badfde';
      const crease=x+skew*w, span=w*(1-side*skew);
      // 岩石和雪线共用轮廓，积雪沿山脊呈不规则锯齿。
      for (let j=1;j<=14;j++) {
        const u=j/14, d=noise(w+j*side), z=noise(w+j*side*3);
        const v=u+0.11*(d-0.5)*sin(u*Math.PI);
        ridge.push(x+side*w*u, y+h*v);
        const f=0.18+0.33*z+u*u*0.45;
        snow.push(x+(skew*w+side*u*span)*f,y+h*f);
      }
      poly(rock,...ridge,crease,water);
      poly(ice,...snow);
      for (let j=4;j<snow.length;j+=4) {
        const m=snow[j],n=snow[j+1];
        poly(side<0?'#2f5086':'#689ac7',x+(m-x)*0.12,y+0.12*(n-y),m,n,snow[j-2],snow[j-1]);
        poly('#0919385c',m,n,snow[j-2],snow[j-1],crease+side*span*j/30,water);
      }
      poly('#8cb1cb69',...ridge.slice(0,16),x+w*side*0.19,y+0.36*h);
    }
  }
  for (let i=0;i<2;i++) {
    const ridge=[];
    for (let j=0;j<162;j++) {
      const y=225+i*34+30*sin(j*0.21+i)+7*cos(j*0.63)+14*noise(j);
      ridge.push(j*7-34-(i+1)*4*pan,y);
    }
    poly(i?'#34608a':'#5a91b2',...ridge,1030,water,-80,water);
  }
  for (const [x,y,w,skew] of [[-28,162,250,0.21],[143,210,211,0.08],[294,132,254,-0.24],[443,237,169,0.34],[823,187,246,-0.2],[966,144,225,-0.09]]) {
    peak(x-10*pan,y,w,skew);
  }
  ctx.fillStyle=fade(260,water,'#4ec8f800','#72dfff61');
  ctx.fillRect(0,260,960,water-260);

  // 风吹过湖面，反光随波纹起伏
  ctx.fillStyle=fade(water,540,'#4997b4','#204e7c','#0d2144');
  ctx.fillRect(0,water,960,540-water);
  ctx.save(); ctx.translate(0,water); ctx.scale(1,0.48);
  glow(325,228,227,'#28f3b64f'); glow(moon,96,160,'#b5f5ff88');
  ctx.restore();
  for (let i=0;i<224;i++) {
    const y=190*noise(i+206), lit=i<99;
    const x=(lit ? moon+(noise(i)-0.5)*(42+0.62*y) : 960*noise(i))+7*sin(a*2+i*0.18);
    const width=(1+sin(a*3+i*3.61)*0.8)*(3+noise(i+143)*19);
    ctx.fillStyle=lit?'#fff7bb8c':i%2?'#5db5d36b':'#071d494f';
    ctx.fillRect(x-width/2,water+y,width,0.6+y/148);
  }
  function pine(x,y,h,snow) {
    const w=h*0.19;
    ctx.fillStyle='#081b34'; ctx.fillRect(x-0.08*w,y-h*0.7,w*0.16,h*0.7);
    for (let j=0;j<4;j++) {
      const u=y-h*(1-j*0.18), r=w*(0.39+j*0.21);
      poly('#0c2545',x,u,x-r,u+h*0.36,x,u+h*0.3,x+r,u+h*0.36);
      if (snow) poly('#48759c',x,u,x-r*0.83,u+h*0.29,x-r*0.21,u+h*0.19,x+r*0.7,u+h*0.24);
    }
  }
  const forest=[];
  for (let i=0;i<145;i++) {
    const x=i*7-25-16*pan, h=6+noise(i)*15+abs(x-580)*0.081;
    forest.push(x,water-h*0.57,x+3,water-h,x+6,water-0.61*h);
  }
  poly('#163151',...forest,1000,water,-40,water);
  poly('#0c2545',-20,water,980,water,980,water+7,0,water+3);

  // 岸边的木屋
  ctx.save(); ctx.translate(-28*pan,0);
  poly('#11233f',-50,295,125,336,230,352,448,406,217,449,-50,485);
  poly('#6099b6',-50,351,158,342,449,406,250,391,-50,433);
  for (let i=0;i<11;i++) pine(i*34-42,347+i*3,42+noise(i+17)*90,true);
  ctx.fillStyle='#392433'; ctx.fillRect(196,333,117,43);
  poly('#682f35',187,338,226,299,266,337,266,376,187,376);
  poly('#100f28',227,294,297,294,334,337,257,337);
  poly('#97c6d9',180,337,224,288,298,288,337,331,261,331,225,301,191,337);
  for (const x of [207,239,280,301]) {
    glow(x,353,43,'#ff950089');
    ctx.fillStyle='#ffdd8c'; ctx.fillRect(x-6,345,12,16);
    ctx.fillStyle='#ad581e'; ctx.fillRect(x-1,345,2,16);
  }
  disk(225,326,6,'#ffd28f'); glow(225,326,26,'#f8a444a0');
  pine(159,389,143,true); pine(336,395,82,true);
  ctx.restore();
  ctx.save(); ctx.translate(-50*pan,0);
  poly('#08152d',-80,384,49,401,361,540,-80,540);
  poly('#08152d',650,540,786,483,921,396,1080,342,1080,540);
  for (const [x,y,h] of [[71,491,318],[-9,468,236],[103,474,174],[873,473,128],[951,498,351],[917,478,244],[820,506,86],[999,479,261]]) pine(x,y,h,true);
  ctx.restore();
  for (let i=0;i<74;i++) {
    const f=noise(i+21), x=noise(i+63)*1050-45+17*sin(i+a)-pan*f*12;
    const y=(noise(i)*600+600*cycle)%600-30;
    disk(x,y,0.5+f*f*1.6,'#deffff88');
  }
  ctx.restore();
}`
};
