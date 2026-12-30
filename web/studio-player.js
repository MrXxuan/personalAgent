'use strict';
// This function is also embedded into standalone exports. Keep dependencies
// explicit. Only the allowed draw operations can reach the visible canvas.
function studioPlayer(canvas,source,seconds,framePath){
 const methods='save restore scale translate rotate beginPath closePath moveTo lineTo quadraticCurveTo bezierCurveTo arc ellipse rect roundRect fill stroke clip fillRect strokeRect clearRect fillText strokeText'.split(' ');
 const fields='fillStyle strokeStyle font textAlign textBaseline lineWidth lineCap lineJoin globalAlpha globalCompositeOperation shadowBlur shadowColor'.split(' ');
 function sketchEngine(frame,methods,fields){
  const state={},ctx=Object.create(null);
  let list=[],gid=0;
  function push(...args){if(list.length>=10000)throw Error('单帧绘制量超过上限');list.push(args)}
  for(const key of methods)ctx[key]=(...a)=>push(key,...a);
  for(const name of ['createLinearGradient','createRadialGradient']){
   ctx[name]=(...a)=>{
    const id=++gid;
    push(name,id,...a);
    return {id,addColorStop:(at,c)=>push('stop',id,at,c)}
   }
  }
  const props={};
  for(const k of fields)Object.defineProperty(ctx,k,{get:()=>props[k],set:v=>{
   props[k]=v;
   if(v&&typeof v==='object')push('gradient',k,v.id);else push('set',k,v)
  }});
  self.onmessage=e=>{
   list=[];gid=0;
   const {t,dt,input}=e.data;
   try{frame(ctx,t,dt,input,state);postMessage({commands:list})}
   catch(err){postMessage({error:String(err?.message||err).slice(0,220)})}
  }
 }
 // No user text is inserted into the surrounding document. This string goes
 // to the worker, never to a script tag or to eval() in the application.
 const program='"use strict";\n'+source+'\n;('+sketchEngine.toString()+')(frame,'+JSON.stringify(methods)+','+JSON.stringify(fields)+');';
 const channel=new MessageChannel(),port=channel.port1;
 const ctx=canvas.getContext('2d',{alpha:false});
 const input={x:480,y:420,down:false,pressed:false,keys:{}};
 let ready=false,closed=false,timeout,relay,resolve,reject,error='';
 let first,fail;
 const loaded=new Promise((yes,no)=>{first=yes;fail=no});
 loaded.catch(()=>{}); // disposal before the first animation frame
 const events=new AbortController();
 const on=(type,fn)=>canvas.addEventListener(type,fn,{signal:events.signal});
 const taps={};
 const position=e=>{
  const box=canvas.getBoundingClientRect();
  input.x=(e.clientX-box.left)*960/box.width;input.y=(e.clientY-box.top)*540/box.height
 };
 on('pointerdown',e=>{canvas.focus({preventScroll:true});position(e);input.down=input.pressed=true;canvas.setPointerCapture(e.pointerId)});
 on('pointermove',position);
 on('pointerup',e=>{position(e);input.down=false});
 on('pointercancel',()=>{input.down=false});
 // Only gameplay keys from the focused canvas are passed to a sketch.
 for(const name of ['keydown','keyup'])on(name,e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||!/^(Arrow(Up|Down|Right|Left)|Space|Enter|Key[WASDZXR])$/.test(e.code))return;
  if(name==='keydown')taps[e.code]=taps[e.key]=true;
  e.preventDefault();input.keys[e.code]=input.keys[e.key]=name==='keydown'
 });
 on('blur',()=>{input.down=false;input.keys={};for(const k in taps)delete taps[k]});
 function close(reason='预览已停止'){
  if(closed)return;
  error=reason;closed=true;clearTimeout(timeout);
  events.abort();port.postMessage('stop');port.close();relay?.remove();
  if(!ready)fail(Error(reason));reject?.(Error(reason))
 }
 function paint(list){
  if(!Array.isArray(list)||list.length>10000)throw Error('无效的绘图指令。');
  if(ctx.reset)ctx.reset();else canvas.width=960;
  const gradients=new Map();
  for(const cmd of list){
   if(!Array.isArray(cmd)||cmd.length>12)throw Error('绘图参数错误。');
   const [op,...args]=cmd;
   if(args.some(v=>typeof v!=='boolean'&&!(typeof v==='number'&&isFinite(v)&&Math.abs(v)<1e8)&&!(typeof v==='string'&&v.length<=2048)))throw Error('请检查 '+op+' 的坐标、颜色或文字。');
   const [a,b,c]=args;
   if(op==='set'&&fields.includes(a))ctx[a]=a==='shadowBlur'?Math.min(80,Number(b)):b;
   else if(op==='createLinearGradient'||op==='createRadialGradient')gradients.set(a,ctx[op](...args.slice(1)));
   else if(op==='stop')gradients.get(a).addColorStop(b,c);
   else if(op==='gradient'&&(a==='fillStyle'||a==='strokeStyle'))ctx[a]=gradients.get(b);
   else if(methods.includes(op))ctx[op](...args);
   else throw Error('不支持的画布调用。')
  }
 }
 timeout=setTimeout(()=>close('预览环境未就绪，请重试。'),6000);
 port.onmessage=({data})=>{
  if(closed)return;
  if(typeof data?.error==='string'){close(data.error.slice(0,240));return}
  if(!ready&&data?.ready===true){ready=true;clearTimeout(timeout);first();return}
  if(!resolve)return;
  try{paint(data?.commands);clearTimeout(timeout);resolve();resolve=reject=null}
  catch(err){close(err.message)}
 };
 if(framePath){
  relay=document.createElement('iframe');relay.hidden=true;
  relay.title='隔离画布';relay.setAttribute('sandbox','allow-scripts');
  relay.src=framePath;
  relay.onload=()=>{if(!closed)relay.contentWindow.postMessage(program,'*',[channel.port2])};
  document.body.append(relay)
 }else launchSketch(channel.port2,program);
 async function step(t,dt){
  await loaded;
  if(closed)throw Error(error);
  if(resolve)throw Error('上一帧还未完成。');
  return new Promise((yes,no)=>{
   resolve=yes;reject=no;timeout=setTimeout(()=>close('单帧执行超时，已停止。请检查循环。'),2000);
   port.postMessage({t,dt,input:{...input,keys:{...input.keys,...taps}}});input.pressed=false;
   for(const k in taps)delete taps[k]
  })
 }
 let playing=false,elapsed=0,previous,raf,run=0;
 function pause(){playing=false;cancelAnimationFrame(raf);previous=undefined;run++}
 function play(onError,onTime){
  if(playing)return;
  playing=true;
  const seq=++run;
  async function draw(now){
   if(closed||!playing||run!==seq)return;
   if(!resolve){
    const dt=previous==null?0:Math.min(.08,(now-previous)/1000);
    previous=now;elapsed+=dt;if(seconds)elapsed%=seconds;
    try{await step(elapsed,dt);onTime?.(elapsed)}
    catch(e){if(playing&&run===seq){pause();onError(e)}return}
   }
   if(playing&&run===seq)raf=requestAnimationFrame(draw)
  }
  raf=requestAnimationFrame(draw)
 }
 return {step,play,pause,dispose(){pause();close()},get playing(){return playing}}
}
function standaloneSketch(code,seconds){
 const payload=JSON.stringify(code).replace(/</g,'\\u003c');
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>小橘创作工坊</title><style>body{display:grid;place-content:center;min-height:100dvh;background:#0e1635;color:white;margin:0}canvas{width:min(100vw,177.777vh);touch-action:none;display:block;outline:0}</style><canvas tabindex="0" width="960" height="540"></canvas><script>${launchSketch.toString()}\n${studioPlayer.toString()}\nconst canvas=document.querySelector('canvas');canvas.focus();studioPlayer(canvas,${payload},${seconds}).play(e=>document.body.textContent=e.message);</script></html>`
}
