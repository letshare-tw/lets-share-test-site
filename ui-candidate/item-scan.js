'use strict';
(()=>{
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function productRow(item){return (item.photo?'<img alt="" src="'+esc(item.photo)+'" width="56" height="68" style="object-fit:cover;border-radius:8px">':'<span aria-label="暫無縮圖" style="width:56px"></span>')+'<div style="flex:1"><b>'+esc(item.name)+'</b><small style="display:block">'+esc(item.code)+'</small></div>';}
 async function openItemScanner(task,save,isCurrent,kind='pickup'){
  const action=kind==='receive'?'收件':kind==='delivery'?'交付':'取件';
  const dialog=document.createElement('dialog');
  dialog.className='pickup-scanner';
  dialog.setAttribute('aria-label','掃碼'+action);
  dialog.innerHTML='<div class="row"><h2>掃碼'+action+'</h2><button type="button" class="textbtn" data-close>關閉</button></div><video muted autoplay playsinline></video><form><label>商品品號<input name="code" placeholder="輸入實物標籤品號" autocomplete="off"></label><button class="primary">核對</button></form><p role="status">正在開啟相機…</p><h3></h3><ul></ul>';
  document.body.append(dialog);
  const video=dialog.querySelector('video'),form=dialog.querySelector('form'),status=dialog.querySelector('[role=status]');
  const root=document.documentElement;
  const entries=new Map();
  let stream,busy=false,closed=false,done=0;
  function stop(){stream?.getTracks().forEach(track=>track.stop());video.srcObject=null;}
  function update(){dialog.querySelector('h3').textContent='已核對 '+done+'／'+entries.size+' 件';}
  for(const item of task.items){
   const row=document.createElement('li');
   row.innerHTML=kind==='pickup'?'<div><b>'+esc(item.name)+'</b><small>'+esc(item.code)+(item.bag?' ・ 袋號 '+esc(item.bag):'')+'</small></div><input type="checkbox" disabled>':productRow(item)+'<input type="checkbox" disabled>';
   const check=row.querySelector('input');check.setAttribute('aria-label',item.name+action+'狀態');
   dialog.querySelector('ul').append(row);
   entries.set(item.code,{item,check});
  }
  window.LX_ELASTIC_CHECKBOX?.upgrade(dialog);
  update();
  const live=()=>dialog.open&&!closed&&isCurrent();
  async function verify(raw){
   const code=raw.trim().toUpperCase(),entry=entries.get(code);
   if(!live()||busy)return;
   if(!entry||entry.check.checked){status.textContent=entry?'這件商品已核對。':'品號不在本次清單，請核對標籤。';return;}
   busy=true;
   status.textContent='正在核對 '+code+'…';
   try{
    await save({line_id:entry.item.id,code});
    if(!live())return;
    entry.check.checked=true;
    entry.check.closest('.lx-check-control')?.classList.add('lx-check-on');
    done++;update();form.reset();
    status.textContent=done===entries.size?'本次商品已全部核對'+action+'。':'已確認'+action+'：'+entry.item.name;
    if(done===entries.size){
     stop();
     form.querySelector('button').disabled=true;
     if(kind!=='pickup'){
      dialog.setAttribute('aria-label','已'+action+'完成');
      dialog.style.background='#127739';
      dialog.style.color='#fff';
      dialog.style.textAlign='center';
      dialog.innerHTML='<h2 style="color:white">已'+action+'完成</h2><button type="button" class="primary" style="background:white;color:#125c30">確認</button>';
      const confirm=dialog.querySelector('button');
      confirm.onclick=()=>dialog.close('delivered');
      confirm.focus();
     }
    }
   }catch{status.textContent='尚未確認'+action+'，請重新讀取訂單後核對。';}
   finally{busy=false;}
  }
  form.onsubmit=e=>{e.preventDefault();verify(form.elements.code.value);};
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  const completion=new Promise(resolve=>dialog.addEventListener('close',()=>{closed=true;stop();clearInterval(guard);root.style.overflow=previousOverflow;document.body.style.overflow=previousBodyOverflow;dialog.remove();resolve();},{once:true}));
  const previousOverflow=root.style.overflow,previousBodyOverflow=document.body.style.overflow;
  dialog.showModal();
  root.style.overflow='hidden';document.body.style.overflow='hidden';
  dialog.style.overflowY='auto';dialog.style.overscrollBehavior='contain';
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('click',event=>event.stopPropagation());
  dialog.addEventListener('touchmove',event=>{if(event.target===dialog)event.preventDefault();},{passive:false});
  const guard=setInterval(()=>{if(!isCurrent()||document.hidden)dialog.close();},250);
  async function camera(){
   try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(!live()||done===entries.size){stop();return;}
    video.srcObject=stream;await video.play();
    if(!window.BarcodeDetector)throw Error();
    const formats=(await BarcodeDetector.getSupportedFormats()).filter(x=>['qr_code','code_128','code_39'].includes(x));
    if(!formats.length)throw Error();
    const detector=new BarcodeDetector({formats});
    status.textContent='請將商品標籤對準鏡頭。';
    let last='';
    while(live()&&done<entries.size){
     const hits=await detector.detect(video);
     const code=hits[0]?.rawValue||'';
     if(!busy){if(code&&code!==last)await verify(code);last=code;}
     await new Promise(resolve=>setTimeout(resolve,220));
    }
   }catch{stop();if(live()&&done<entries.size)status.textContent='相機掃碼暫時無法使用，請輸入標籤品號核對。';}
  }
  camera();await completion;return dialog.returnValue==='delivered';
 }

window.LX_ITEM_SCAN={open:openItemScanner,productRow};
})();