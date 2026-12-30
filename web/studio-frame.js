'use strict';
// Code runs only in a disposable worker. The host page never evaluates it.
// The sandbox page has an opaque origin, no desktop API and no fetch access.
function launchSketch(port,source){
 const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
 let worker;
 function fail(message){port.postMessage({error:message});worker?.terminate()}
 try{
  worker=new Worker(url);
  worker.onerror=e=>{e.preventDefault();fail(e.message||'代码无法运行，请检查语法。')};
  worker.onmessage=e=>port.postMessage(e.data);
  port.onmessage=e=>{if(e.data==='stop'){worker.terminate();port.close()}else worker.postMessage(e.data)};
  port.postMessage({ready:true})
 }catch(e){fail(e.message)}
 finally{URL.revokeObjectURL(url)}
}
if(window.parent!==window && location.pathname.endsWith('/studio-frame.html')){
 window.addEventListener('message',function connect(e){
  if(e.source!==parent||!e.ports[0]||typeof e.data!=='string')return;
  window.removeEventListener('message',connect);
  launchSketch(e.ports[0],e.data)
 })
}
