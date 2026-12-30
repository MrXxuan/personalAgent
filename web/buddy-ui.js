'use strict';
(()=>{
 const bridge=window.webkit?.messageHandlers?.companion;
 const icon=(name,s=17)=>`<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">${paths[name]||''}</svg>`;
 const command=(action,text='')=>bridge?bridge.postMessage({action,text}):window.buddyAction(action,text);
 const control=(a,label,ico,show=false)=>`<button type="button" title="${label}" aria-label="${label}" data-buddy="${a}">${icon(ico)}${show?label:''}</button>`;
 const el=s=>document.querySelector('#buddy '+s);
 let lastTranscript=0;
 function mount(){
  const root=document.getElementById('buddy');
  if(!root)return;
  root.innerHTML=`<header>
    <button data-buddy="pet" title="摸摸头" aria-label="摸摸头"><img class="buddyFace" alt="" src="kitten.svg"></button>
    <div><strong>小橘</strong><small>你的个人助理</small></div>
    ${control('settings','伙伴与语音设置','settings-2')}${control('main','回到主窗口','panel-top-open')}${control('close','收起','x')}
  </header>
  <section class="buddyTalk">
    <div class="buddySent" hidden></div>
    <p role="status"></p>
    <div class="buddyLinks"><button data-buddy="details"></button>${control('replyAudio','读给我听','volume-2')}
    ${control('pause','暂停','pause')}${control('stop','结束朗读','square')}</div>
  </section>
  <div class="buddyChoices">
   ${control('read','听简报','headphones',true)}
   ${control('papers','挑论文','book-open',true)}
   ${control('todo','查待办','circle-check-big',true)}
  </div>
  <form class="buddyForm">
   ${control('mic','语音输入','mic')}
   <input aria-label="对小橘说" maxlength="320" placeholder="说句话，或让我关注一个话题" autocomplete="off" enterkeyhint="send">
   <button type="submit" aria-label="发送" title="发送（回车）">${icon('arrow-up',20)}</button>
  </form>
  <footer><span role="status"></span>${control('ask','问模型','sparkles',true)}${control('cancel','取消录音','x',true)}</footer>`;
  lastTranscript=0;
  const input=el('input');
  const tip=el('footer span');
  let pending=false,composing=false;
  async function submit(action){
   if(pending||input.readOnly||composing)return;
   const original=input.value, text=original.trim();
   if(!text){input.focus();tip.textContent='请先输入消息，或点麦克风说话';return}
   pending=true;tip.textContent='正在发送…';
   let timer;
   try{
    const received=await Promise.race([command(action,text),new Promise((_,reject)=>{
     timer=setTimeout(()=>reject(Error('未收到回执，文字已保留，请先核对回复')),8000)
    })]);
    if(received!==true){tip.textContent='正在处理上一条，已保留输入';return}
    if(input.value===original)input.value='';
    if(tip.textContent==='正在发送…')tip.textContent='已收到，正在处理…';
    if(root.isConnected)input.focus({preventScroll:true})
   }catch(e){tip.textContent=e?.message||'未收到确认，文字已保留，请在主窗口重试'}
   finally{pending=false;clearTimeout(timer)}
  }
  root.addEventListener('click',event=>{
   const action=event.target.closest('[data-buddy]')?.dataset.buddy;
   if(!action)return;
   if(action==='ask')return submit(action);
   Promise.resolve().then(()=>command(action)).catch(e=>{tip.textContent=e?.message||'连接失败，请在主窗口重试'})
  });
  el('form').addEventListener('submit',ev=>{
   ev.preventDefault();
   ev.stopPropagation();submit('send')
  });
  input.addEventListener('compositionstart',()=>{composing=true});
  input.addEventListener('compositionend',()=>{composing=false});
  input.addEventListener('keydown',ev=>{
   if(ev.key!=='Enter'||ev.isComposing||composing||ev.keyCode===229)return;
   ev.preventDefault();ev.stopPropagation();if(!ev.repeat)submit('send')
  })
 }
 const lookup=k=>el('[data-buddy="'+k+'"]');
 window.renderBuddy=s=>{
  if(!document.getElementById('buddy'))return;
  if(!el('header'))mount();
  const listening=s.capturing, playing=s.playing, input=el('input');
  el('header small').textContent=s.status||'你的个人助理';
  const face=el('img'),url='kitten.svg#'+s.mood;
  if(face.getAttribute('src')!==url)face.src=url;
  const talk=el('p');
  const sent=el('.buddySent');
  sent.hidden=!s.question;sent.textContent=s.question||'';
  el('section').setAttribute('aria-busy',String(!!s.busy));
  if(talk.textContent!==s.text){talk.textContent=s.text;el('section').scrollTop=0}
  const details=lookup('details');
  details.textContent=s.label||'';details.hidden=!s.label||listening;
  lookup('replyAudio').hidden=playing||listening||!s.canRead;
  lookup('pause').hidden=lookup('stop').hidden=!playing;
  lookup('pause').disabled=!!s.preparing;
  lookup('pause').innerHTML=icon(s.paused?'play':'pause');
  lookup('pause').title=s.paused?'继续':'暂停';
  lookup('pause').setAttribute('aria-label',lookup('pause').title);
  lookup('mic').hidden=!s.mic;lookup('mic').disabled=!!s.busy;
  lookup('mic').title=listening?'结束听写':'语音输入';
  lookup('mic').setAttribute('aria-label',lookup('mic').title);
  lookup('mic').innerHTML=icon(listening?'square':'mic');
  lookup('mic').classList.toggle('hearing',listening);
  lookup('cancel').hidden=!listening;
  lookup('ask').hidden=!s.canAsk||listening;
  lookup('ask').disabled=s.busy;
  input.readOnly=listening;
  if(s.transcript&&s.serial>lastTranscript){
   lastTranscript=s.serial;
   input.value=s.transcript;
   if(!listening){input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length)}
  }
  el('footer span').textContent=s.tip||s.mode||'指令在当前设备处理';
  for(const e of document.querySelectorAll('#buddy .buddyChoices button,#buddy button[type="submit"],#buddy [data-buddy="pet"]'))e.disabled=listening||!!s.busy
 };
 if(bridge){
  mount();
  document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&!ev.isComposing)command('close')})
 }
})();
