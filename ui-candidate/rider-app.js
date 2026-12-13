"use strict";
(()=>{
 const $=id=>document.getElementById(id),auth=window.LX_TEST_AUTH_ADAPTER;
 const icons={tasks:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v4H9zM9 12h6M9 16h4"/>',ride:'<path d="M3 6h12v12H3zM15 10h4l3 4v4h-7M6 6V3h6"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/>',money:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18M15 14h3"/>',user:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="9" r="3"/><path d="M6 19c0-6 12-6 12 0"/>',arrow:'<path d="m5 12 14-7-7 14-2-7z"/>'};
 const icon=n=>'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">'+icons[n]+'</svg>';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={unassigned:'可承接',offered:'待接單',accepted:'前往取件',picked_up:'前往交付',handover_pending:'等待收件端簽收',delivered:'已完成',exception:'異常處理中',cancelled:'已取消'};
 const errors={RIDER_CAPACITY_REACHED:'身上已滿三袋，交付袋件後即可再接單。',RIDER_STALE_STATE:'任務已更新，請確認最新狀態後重試。',RIDER_QUALIFICATION_DENIED:'騎手或本次機車資格不符，請先完成審核。',RIDER_TASK_DENIED:'此任務已被承接或無權操作。',RIDER_PHOTO_REQUIRED:'請先拍攝並儲存現場照片。',RIDER_PHOTO_INVALID:'照片尚未儲存成功或不屬於此任務。',RIDER_BAG_CHECK_REQUIRED:'袋號或封袋確認不符，請重新核對。',RIDER_MEMBER_DENIED:'請使用指定且完成註冊的測試會員。',RIDER_TEST_LOCKED:'騎手測試目前關閉。'};
 let actor=['rider1','rider2'].includes(new URLSearchParams(location.search).get('actor'))?new URLSearchParams(location.search).get('actor'):'rider1';
 let data=null,owner=null,tab='tasks',currentId=null,busy=false,epoch=0,readSeq=0,modalEpoch=0,proofBlob=null,proofUrl=null,photoSeq=0,toastTimer=null,pendingCommand=null,proofControl=null,departureControl=null,trip=null,cameraControl=null,scanSeq=0;
 let avatarControl=null;
 let deliveryBatch=null;
 const active=()=>data?.tasks?.filter(t=>route.holds(t))||[];
 const awaiting=()=>data?.tasks?.filter(t=>t.status==='handover_pending'||t.status==='exception'&&!!t.rider_handover_at)||[];
 const current=()=>data?.tasks?.find(t=>t.id===currentId);

 const route=window.LX_RIDER_ROUTE;
 const routeScope=()=>owner&&data?.workspace_id?[owner,data.workspace_id,actor].join(':'):null;
 const routeKey=()=>'lx-rider-trip-v1:'+routeScope();
 const tripTasks=()=>trip?.scope===routeScope()?trip.ids.map(id=>data.tasks.find(t=>t.id===id)).filter(Boolean):[];
 const inTrip=()=>tripTasks().some(t=>route.holds(t));
 function restoreTrip(){if(trip?.scope===routeScope())return;trip=null;try{const saved=JSON.parse(localStorage.getItem(routeKey())||'null');if(saved?.scope===routeScope()&&Array.isArray(saved.ids)&&saved.ids.length>0&&saved.ids.length<=3&&new Set(saved.ids).size===saved.ids.length&&saved.ids.every(id=>data.tasks.some(t=>t.id===id&&t.status!=='offered')))trip=saved;}catch(_){}}
 function stops(){return route.buildStops(tripTasks());}
 function nextStop(){return stops().find(s=>!s.done);}
 function working(kind){const stop=nextStop(),t=current();return !!trip&&!!t&&stop?.kind===kind&&stop.tasks.some(x=>x.id===t.id)&&!stop.blocked;}
 function departureSignature(){return active().map(t=>[t.id,t.status,t.vehicle_id||''].join(':')).join('|');}
 function mountDeparture(){const host=$('departureConfirm');if(!host)return;const scope=routeScope(),version=epoch;
  departureControl=window.LX_RIDER_ARRIVAL?.mount({host,labelText:'向右滑動，確認出發',pendingText:'正在確認本趟路線…',blockedText:'請先承接取送任務',ariaLabel:'挑選任務完成後，向右滑動出發',getKey:()=>!busy&&owner&&version===epoch&&scope===routeScope()&&!inTrip()&&active().length>0&&active().length<=3?[epoch,scope,data.revision,departureSignature()].join(':'):null,onConfirm:async()=>{
   const expected=departureSignature();await load();if(version!==epoch||scope!==routeScope())return;
   if(inTrip()||expected!==departureSignature()||!active().length){toast('任務已更新，請重新確認路線後出發。');return;}
   trip={scope,ids:active().map(t=>t.id),started_at:new Date().toISOString()};try{localStorage.setItem(routeKey(),JSON.stringify(trip));}catch(_){toast('本次路線僅保留在目前頁面，重新整理後需再確認出發。');}
   tab='ride';render();
  }});
  if(!departureControl)host.textContent='滑動元件未載入，請重新整理。';
 }
 function stopList(items){return '<ol class="stop-list">'+items.map((s,i)=>'<li class="stop-item '+(s.kind==='delivery'?'delivery-stop ':'')+(s.done?'stop-done':'')+'"><span class="stop-number">'+(i+1)+'</span><div><b>'+esc(s.kind==='pickup'?'取件':'送件')+' · '+esc(s.label||'目的地待確認')+'</b><span class="muted">'+s.tasks.map(t=>esc(t.bag_code)).join('、')+' · '+esc(quantitySummary(s.tasks))+'</span><span class="stop-state">'+(s.cancelled?'已取消':s.waiting?'已交付，待簽收':s.done?'已完成':s.blocked?'待處理／待取齊':'待完成')+'</span></div></li>').join('')+'</ol>';}

 function toast(text){clearTimeout(toastTimer);$('toast').textContent=text;$('toast').style.display='block';toastTimer=setTimeout(()=>$('toast').style.display='none',5000);}
 function releaseProof(){photoSeq++;proofBlob=null;if(proofUrl)URL.revokeObjectURL(proofUrl);proofUrl=null;}
 function closeModal(){ $('body').classList.remove('proof-sheet');scanSeq++;cameraControl?.destroy();cameraControl=null;proofControl?.destroy();proofControl=null;modalEpoch++;releaseProof();$('sheet').classList.remove('open');$('body').replaceChildren();}
 function modal(html){closeModal();$('body').innerHTML=html+'<button type="button" class="cancel" data-act="close">返回畫面</button>';$('sheet').classList.add('open');const heading=$('body').querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}else $('body').querySelector('button')?.focus({preventScroll:true});}
 function clear(){avatarControl?.destroy();avatarControl=null;deliveryBatch=null;document.body.classList.remove('pickup-mode','trip-overview-mode');cardScope='';cardPreviews=new Map();cardPending=new Set();listPosition=null;locationRequested=false;locationBusy=false;locationSeq++;listLocationStatus='尚未定位';departureControl?.destroy();departureControl=null;trip=null;proofControl?.destroy();proofControl=null;epoch++;readSeq++;busy=false;data=null;owner=null;currentId=null;pendingCommand=null;closeModal();$('main').textContent='登入身分已變更，請重新讀取。';$('action').replaceChildren();$('nav').replaceChildren();lock();}
 async function load(){const version=epoch,seq=++readSeq,role=actor;
  const session=await auth.getSession();if(version!==epoch||seq!==readSeq)return;
  if(!session){clear();$('main').innerHTML='<h1>請先登入</h1><div class="card"><p>此工作站沿用測試站 Google 登入。</p><a class="primary" href="index.html">前往測試站登入</a></div>';return;}
  if(owner&&owner!==session.user.id){clear();return;}
  const result=await auth.riderRequest('bootstrap',{actor:role},session.user.id);if(version!==epoch||seq!==readSeq)return;
  owner=session.user.id;data=result;render();return result;
 }
 async function refresh(){if(busy)return;try{await load();pendingCommand=null;}catch(e){const msg=errors[e.code]||e.message||'暫時無法讀取。';toast(msg);if(!data)$('main').innerHTML='<h1>目前無法讀取</h1><div class="card"><p>'+esc(msg)+'</p><p>請按上方重新讀取，或返回會員中心確認測試登入。</p></div>';}}
 function lock(){document.querySelectorAll('.app button,.sheet button,.test-controls select').forEach(b=>{if(busy){if(b.dataset.beforeBusy===undefined)b.dataset.beforeBusy=b.disabled?'1':'0';b.disabled=true;}else if(b.dataset.beforeBusy!==undefined){b.disabled=b.dataset.beforeBusy==='1';delete b.dataset.beforeBusy;}});}
 async function command(action,payload={},options={}){
  if(busy||!owner)return null;
  if(pendingCommand){const old={...pendingCommand.payload};delete old.actor;delete old.revision;delete old.command_id;if(pendingCommand.action!==action||JSON.stringify(old)!==JSON.stringify(payload)){toast('上一筆結果尚未確認，請先按重新讀取。');return null;}}
  const version=epoch,id=owner;busy=true;lock();
  const request=pendingCommand&&pendingCommand.action===action?pendingCommand:{action,payload:{...payload,actor,revision:data?.revision||0,command_id:crypto.randomUUID()}};
  pendingCommand=request;
  try{
   const r=await auth.riderRequest(request.action,request.payload,id);if(version!==epoch)return null;
   pendingCommand=null;if(!options.keepModal)closeModal();await load();if(version!==epoch)return null;toast('已儲存並重新讀取後端。');return r;
  }catch(e){if(version!==epoch)return null;
   // Network uncertainty: never silently turn a retry into a different operation.
   if(e.code&&e.code!=='RIDER_REQUEST_FAILED')pendingCommand=null;
   await load().catch(()=>{});if(version===epoch)toast(errors[e.code]||e.message||'結果未確認，請重新讀取任務狀態。');return null;
  }finally{if(version===epoch){busy=false;lock();departureControl?.refresh();proofControl?.refresh();}}
 }
 function nav(){ $('nav').innerHTML=[['tasks','任務'],['ride','配送'],['money','收益'],['user','我的']].map(([key,label])=>`<button type="button" data-tab="${key}" class="${(tab===key||key==='tasks'&&tab==='available')?'active tap-feedback':''}" ${(tab===key||key==='tasks'&&tab==='available')?'aria-current="page"':''}>${icon(key)}<span>${label}</span></button>`).join(''); }
 function render(){avatarControl?.destroy();avatarControl=null;document.body.classList.remove('pickup-mode','trip-overview-mode');departureControl?.destroy();departureControl=null;restoreTrip();nav();$('action').replaceChildren();
  if(!data?.workspace_id){$('main').innerHTML='<h1>開始騎手測試</h1><div class="card"><p>建立本人隔離工作區後，先完成模擬資格與車輛審核。這不授予正式工作權限。</p><button class="primary" data-act="init">建立本人模擬工作區</button></div>';return;}
  if(!currentId||!data.tasks.some(t=>t.id===currentId))currentId=active()[0]?.id||data.tasks[0]?.id||null;
  if(tab==='tasks'||tab==='available')renderTasks(tab==='available');else if(tab==='ride')renderRide();else if(tab==='money')renderMoney();else renderProfile();if(tab==='ride')renderReturnDeliveries();else if(['tasks','available'].includes(tab))renderCollections();lock();proofControl?.refresh();cameraControl?.refresh();
  avatarControl=window.LX_RIDER_AVATAR?.mount({host:$('riderSelfie'),header:$('avatar'),getContext:()=>owner&&data?.workspace_id?{owner,workspace:data.workspace_id,actor,epoch}:null});
 }

 let cardScope='',cardPreviews=new Map(),cardPending=new Set(),listPosition=null,listLocationStatus='尚未定位',locationRequested=false,locationBusy=false,locationSeq=0;
 function taskScope(){return owner&&data?.workspace_id?[epoch,owner,actor,data.workspace_id].join(':'):'';}
 function cardKey(){return taskScope()+':'+(data?.revision??'');}
 function quantitySummary(tasks){const live=tasks.filter(t=>t.status!=='cancelled'),known=live.filter(t=>Number.isSafeInteger(t.clothing_count)&&t.clothing_count>0),total=known.reduce((n,t)=>n+t.clothing_count,0),missing=live.length-known.length;return live.length+' 袋 · '+(!missing?'共 '+total+' 件':known.length?'已知 '+total+' 件，'+missing+' 袋待確認':'件數待確認');}
 function itemQuantity(t){return quantitySummary([t]);}
 function focusMarkup(p,t,locationText,list=false){const addressFallback=p?.qualificationRequired?'取得有效騎手資格後顯示':p?.error?'地址載入失敗，請重新讀取':p?'地址尚未提供':'地址讀取中…';const distance=window.LX_RIDER_DISTANCE,routeDistance=distance.format(distance.km(p?.pickup_lat,p?.pickup_lng,p?.delivery_lat,p?.delivery_lng));
  return '<section class="task-distance"><span>目前位置 → 取件點</span><strong'+(list?'':' id="pickupDistance" role="status"')+'>'+esc(locationText)+'</strong><small>取件 → 送件：'+esc(routeDistance)+'</small></section><section class="task-addresses"><div><span>取件地址</span><b>'+esc(p?.pickup_label||addressFallback)+'</b></div><div><span>送件地址</span><b>'+esc(p?.delivery_label||addressFallback)+'</b></div></section><p class="task-quantity">'+esc(itemQuantity({...t,...p}))+'</p>';
 }
 function pickupEstimate(p){if(!listPosition)return listLocationStatus;return window.LX_RIDER_DISTANCE.format(window.LX_RIDER_DISTANCE.km(listPosition.latitude,listPosition.longitude,p?.pickup_lat,p?.pickup_lng));}
 function paintTaskFocus(){if(!['tasks','available'].includes(tab))return;document.querySelectorAll('[data-card-focus]').forEach(el=>{const t=[...(data.available_tasks||[]),...data.tasks].find(t=>t.id===el.dataset.cardFocus);if(!t)return;const p=data.people.find(p=>p.key===actor)?.eligible?(cardPreviews.get(t.id)||null):{qualificationRequired:true};el.innerHTML=focusMarkup(p,t,pickupEstimate(p),true);});const b=$('listLocate');if(b){b.disabled=locationBusy;b.textContent=locationBusy?'正在定位…':'更新目標距離';}}
 function locateTaskList(){if(locationBusy||!owner)return;locationRequested=true;locationBusy=true;listLocationStatus='正在定位…';const scope=taskScope(),seq=++locationSeq;paintTaskFocus();
  const finish=(position,message)=>{if(scope!==taskScope()||seq!==locationSeq)return;listPosition=position;listLocationStatus=message;locationBusy=false;paintTaskFocus();};
  if(!navigator.geolocation){finish(null,'此瀏覽器無法定位');return;}
  try{navigator.geolocation.getCurrentPosition(p=>finish({latitude:p.coords.latitude,longitude:p.coords.longitude},''),e=>finish(null,e.code===1?'未允許定位':'定位暫時無法取得'),{enableHighAccuracy:false,timeout:10000,maximumAge:60000});}catch(_){finish(null,'定位暫時無法取得');}
 }
 function loadTaskCardPreviews(){const key=cardKey();if(!taskScope())return;if(cardScope!==key){cardScope=key;cardPreviews=new Map();cardPending=new Set();}
  const tasks=[...(data.available_tasks||[]),...data.tasks.filter(t=>t.status==='offered')],idOwner=owner,role=actor;
  if(!data.people.find(p=>p.key===actor)?.eligible)return;
  if(tasks.length&&!locationRequested)locateTaskList();
  const queue=tasks.filter(t=>!cardPreviews.has(t.id)&&!cardPending.has(t.id));queue.forEach(t=>cardPending.add(t.id));
  async function worker(){while(queue.length){const t=queue.shift();try{const r=await auth.riderRequest('bootstrap',{actor:role,task_id:t.id},idOwner);if(key!==cardKey())return;cardPreviews.set(t.id,r.task_preview?.id===t.id?r.task_preview:{error:true});}catch(_){if(key!==cardKey())return;cardPreviews.set(t.id,{error:true});}if(key!==cardKey())return;cardPending.delete(t.id);paintTaskFocus();}}
  void worker();void worker();
 }

 function renderSelectedTrip(){
  document.body.classList.add('trip-overview-mode');
  const items=stops(),done=items.filter(s=>s.done).length,extra=active().filter(t=>!trip.ids.includes(t.id));
  $('main').innerHTML='<button class="textbtn compact-settings" data-act="compact-settings">測試設定</button><div class="row"><h1>本趟取送任務</h1>'+(active().length<3?'<button type="button" class="textbtn" data-tab="available">繼續挑選任務 →</button>':'')+'</div><section class="card"><div class="row"><b>已完成 '+done+'／'+items.length+' 項</b><span class="pill">待完成 '+(items.length-done)+' 項</span></div>'+stopList(items)+'</section>'+(extra.length?'<section class="card"><h2>下一趟已選任務</h2><p>'+extra.map(t=>esc(t.bag_code)).join('、')+' · '+esc(quantitySummary(extra))+'</p><p class="muted">本趟交付後，再確認下一趟出發。</p></section>':'');
  $('action').innerHTML='<button type="button" class="primary" data-tab="ride">前往目前站點 →</button>';
 }
 async function openItemScanner(task,save,isCurrent,delivery=false){
  const action=delivery?'交付':'取件';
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
   row.innerHTML='<div><b>'+esc(item.name)+'</b><small>'+esc(item.code)+(item.bag?' ・ 袋號 '+esc(item.bag):'')+'</small></div><input type="checkbox" disabled>';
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
     if(delivery){
      dialog.setAttribute('aria-label','已交付完成');
      dialog.style.background='#127739';
      dialog.style.color='#fff';
      dialog.style.textAlign='center';
      dialog.innerHTML='<h2 style="color:white">已交付完成</h2><button type="button" class="primary" style="background:white;color:#125c30">確認</button>';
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
 async function renderReturnDeliveries(){
  const panel=document.createElement('section');
  panel.className='card';
  $('main').prepend(panel);
  const rider=actor,account=owner;
  const current=()=>panel.isConnected&&rider===actor&&account===owner;
  async function refreshQueue(){
   try{
    const {items}=await auth.hubRequest('rider_deliveries',{rider},account);
    if(!current())return;
    panel.replaceChildren();
    panel.hidden=!items.length;
    if(!items.length)return;
    if(!trip||!tripTasks().length){
     for(const sibling of Array.from($('main').children))if(sibling!==panel)sibling.remove();
     $('action').replaceChildren();
    }
    panel.innerHTML='<h2>職人取貨・配送至營運總部</h2>';
    for(const item of items){
     const row=document.createElement('article');
     row.innerHTML='<h3>'+esc(item.name)+'</h3><p>訂單 '+esc(item.order_id.slice(-8).toUpperCase())+' ・ '+esc(item.code)+'</p><p>'+(item.delivered?'已送達・待總部簽收':'配送中・目的地：營運總部')+'</p>';
     panel.append(row);
    }
    const pending=items.filter(item=>!item.delivered);
    if(pending.length){
     const button=document.createElement('button');
     button.type='button';button.className='primary';button.textContent='開啟相機掃碼交付（'+pending.length+' 件）';
     panel.append(button);
     button.onclick=async()=>{
      if(!current())return;
      button.disabled=true;
      try{const confirmed=await openItemScanner({items:pending},fields=>auth.hubRequest('rider_deliver',{rider,...fields},account),current,true);
       if(current())await refreshQueue();
       if(confirmed&&current())panel.scrollIntoView({block:'start'});}
      catch{if(current()){toast('請重新讀取並確認交付狀態。');button.disabled=false;}}
     };
    }
   }catch{if(current())panel.textContent='總部配送任務讀取失敗，請重新讀取。';}
  }
  await refreshQueue();
 }
 async function renderCollections(){
  const panel=document.createElement('section');
  panel.className='card';
  $('main').append(panel);
  const vehicle=defaultVehicle();
  const context={rider:actor,vehicle:vehicle?.id};
  const account=owner;
  const request=(action,fields={})=>auth.hubRequest(action,{...context,...fields},account);
  const heading='<h2>職人取貨・送回總部</h2>';
  if(!vehicle){panel.innerHTML=heading+'<p>請先完成騎手與機車資格審核。</p>';return;}
  async function reload(){
   panel.innerHTML=heading+'<p>讀取取件任務中…</p>';
   try{
    const {tasks}=await request('rider_queue');
    if(!panel.isConnected||actor!==context.rider)return;
    panel.innerHTML=heading+(tasks.length?'':'<p>目前沒有待取商品。</p>');
    for(const task of tasks){
     const group=document.createElement('section');
     group.innerHTML='<h3>訂單 '+esc(task.order_id.slice(-8).toUpperCase())+'</h3>';
     panel.append(group);
     const fields={order_id:task.order_id,artisan:task.artisan};
     const count=document.createElement('p');
     count.textContent='待取 '+task.items.length+' 件';
     group.append(count);
     if(task.mine)addButton(group,'開啟相機掃碼取件',()=>openItemScanner(task,codeItem=>request('rider_pickup',{...fields,...codeItem}),()=>panel.isConnected&&owner===account&&actor===context.rider));
     if(!task.mine)addButton(group,'認領這趟取件',()=>request('rider_claim',fields));
    }
   }catch{panel.innerHTML=heading+'<p>請確認騎手資格後重新讀取。</p>';}
  }
  function addButton(group,label,submit){
   const button=document.createElement('button');button.type='button';button.className='primary';button.textContent=label;
   group.append(button);
   button.onclick=async()=>{
    if(!panel.isConnected||owner!==account||actor!==context.rider)return;
    button.disabled=true;
    try{await submit();await reload();}
    catch(e){button.disabled=false;toast(e.message==='HUB_ITEM_MISMATCH'?'品號或商品狀態不符，請重新核對。':'任務狀態已變更，請重新讀取。');}
   };
  }
  await reload();
 }

 function renderTasks(forcePicker=false){if(inTrip()&&!forcePicker){renderSelectedTrip();return;}const n=active().length,available=data.available_tasks||[],offered=data.tasks.filter(t=>t.status==='offered');
  if(n>=3){
   if(inTrip()){renderSelectedTrip();return;}
   document.body.classList.add('trip-overview-mode');
   const items=route.buildStops(active()),done=items.filter(s=>s.done).length;
   $('main').innerHTML='<button class="textbtn compact-settings" data-act="compact-settings">測試設定</button><h1>本趟取送任務</h1><section class="card"><div class="row"><b>已完成 '+done+'／'+items.length+' 項</b><span class="pill">待完成 '+(items.length-done)+' 項</span></div>'+stopList(items)+'</section>';
   $('action').innerHTML='<div id="departureConfirm"></div>';mountDeparture();
   window.scrollTo(0,0);return;
  }
  const person=data.people.find(p=>p.key===actor);
  $('main').innerHTML=`<div class="eyebrow">AVAILABLE TASKS</div><div class="row"><h1>挑選任務</h1><span class="pill">待接 ${available.length+offered.length} 件</span></div><div class="capacity"><div class="row"><b>身上任務 ${n}／3 袋</b><button class="textbtn" data-tab="ride">查看本趟路線 →</button></div><div class="slots">${[0,1,2].map(i=>`<i class="${i<n?'filled':''}"></i>`).join('')}</div><p class="reminder">${n>=3?'身上已滿三袋，交付袋件後即釋出名額。':'目前還可接 '+(3-n)+' 件。'}</p></div>${!person?.eligible?'<div class="qual-status">尚未取得有效模擬資格。<button class="textbtn" data-act="qual">查看資格與機車 →</button></div>':''}${[...offered,...available].map(t=>`<article class="card task-card"><div class="row"><span class="pill">衣物取送 · 測試</span><span class="muted">${esc(t.bag_code)}</span></div><div data-card-focus="${esc(t.id)}">${focusMarkup(cardPreviews.get(t.id),t,pickupEstimate(cardPreviews.get(t.id)),true)}</div><p class="task-deadline">取件期限 ${esc(new Date(t.pickup_deadline).toLocaleString('zh-TW'))}</p><div class="row task-bottom"><span class="muted">費率尚未核定</span><button class="primary compact" data-act="detail" data-id="${esc(t.id)}" ${n>=3?'disabled':''}>${n>=3?'已接滿三件':'查看任務 →'}</button></div></article>`).join('')}${!available.length&&!offered.length?'<div class="empty">目前沒有可承接任務。<br><button class="textbtn" data-act="qual">前往測試管理建立模擬任務</button></div>':''}<p class="muted">任務來自本人隔離的測試工作區，不會安排實際取送。</p>`;
  $('main').insertAdjacentHTML('beforeend','<p class="task-distance-note">直線估算，非機車實際里程。<button type="button" class="textbtn" id="listLocate" data-act="locate-list">更新目標距離</button></p>');loadTaskCardPreviews();paintTaskFocus();
  if(n){$('main').innerHTML+='<section class="card"><h2>'+ (inTrip()?'本趟路線進行中':'已選取送任務')+'</h2>'+active().map(t=>'<p>'+esc(t.bag_code)+' · '+esc(labels[t.status])+'</p>').join('')+'<p>承接上限只計算尚未交付的袋件；交付後待簽收不佔名額。</p></section>';}
  if(awaiting().length)$('main').innerHTML+='<section class="card"><h2>交付後待確認 '+awaiting().length+' 袋</h2><p>不佔接單名額；簽收回執仍需收件端確認。</p>'+awaiting().map(t=>'<div class="route"><b>'+esc(t.bag_code)+'</b>'+esc(labels[t.status])+'</div>').join('')+'</section>';
  if(inTrip())$('action').innerHTML='<button class="primary" data-tab="ride">返回本趟路線 →</button>';
  else {$('action').innerHTML='<div id="departureConfirm"></div>';mountDeparture();}
 }

 function renderRide(){
  const tasks=tripTasks(),items=stops();
  if(!trip||!tasks.length){$('main').innerHTML='<div class="row"><h1>準備出發</h1><button type="button" class="textbtn" data-act="route">查看本趟流程 →</button></div><section class="card"><p>先挑選本趟任務，再滑動確認出發。</p>'+'<button class="textbtn" data-tab="tasks">繼續挑選任務 →</button></section>';$('action').innerHTML='<div id="departureConfirm"></div>';mountDeparture();return;}
  const done=items.filter(s=>s.done).length,stop=items.find(s=>!s.done);
  let heading='<div class="row trip-heading"><span class="pill">已完成 '+done+'／'+items.length+' 項</span><button type="button" class="textbtn" data-act="route">查看本趟流程 →</button></div>';
  if(!stop){const pending=tasks.filter(t=>t.status==='handover_pending').length;$('main').innerHTML=heading+'<section class="card"><h2>'+(pending?'本趟已交付，可以接新任務':'這趟分享，順利送達。')+'</h2><p>'+(pending?pending+' 袋等待對方簽收，不佔接單名額；尚未產生簽收回執。':'各袋簽收回執已保留，可在收益紀錄查看。')+'</p><button class="primary" data-tab="tasks">繼續挑選任務</button></section>';return;}
  const delivery=stop.kind==='delivery',live=stop.tasks.filter(t=>t.status!=='cancelled');
  const t=delivery?(live.find(t=>t.status==='exception')||live.find(t=>t.status==='picked_up')||live.find(t=>t.status==='handover_pending')||live[0]):live[0];
  if(!t){$('main').innerHTML=heading;return;}currentId=t.id;
  if(!delivery&&!stop.blocked)document.body.classList.add('pickup-mode');
  const index=items.indexOf(stop),canWork=!stop.blocked&&(!delivery||live.every(route.picked));
  const pending=live.filter(t=>t.status==='handover_pending').length,signed=live.filter(t=>t.status==='delivered').length;
  if(!delivery)heading+='<button class="textbtn compact-settings" data-act="compact-settings">測試設定</button>';
  $('main').innerHTML=heading+'<div class="row"><h1>'+esc(delivery?'前往送件':t.arrived_at?'確認取件':'前往取件')+'</h1><span class="pill">第 '+(index+1)+'／'+items.length+' 項</span></div><section class="card '+(delivery?'delivery-card':'')+'"><div class="address">'+esc(stop.label)+'</div><p>'+esc(delivery?'逐袋核對、拍照後交付。':'核對袋號、確認封袋、拍照取件。')+'</p><div class="map"><svg viewBox="0 0 350 150"><path d="M0 30h350M0 120h350M65 0v150M280 0v150" stroke="#fff" stroke-width="20"/><path d="M65 120h110V50h77" fill="none" stroke="#777" stroke-width="5" stroke-dasharray="6 8"/><circle cx="252" cy="50" r="12" fill="'+(delivery?'#FFA726':'#09923a')+'"/></svg><div class="maplabel">路線示意 · 非即時地圖</div></div>'+(canWork&&['accepted','picked_up'].includes(t.status)?'<button class="secondary" data-act="navigate">'+icon('arrow')+'開始導航</button><details class="navigation-note"><summary>導航說明</summary><p class="muted">開啟 Google Maps，預設機車模式；目的地為目前待完成站點。若顯示路線預覽，請在 Google Maps 確認並開始。</p></details>':'')+'<div class="stats"><div><strong>'+esc(quantitySummary(live))+'</strong><span class="muted">申報件數，不開袋點驗</span></div><div><strong>'+esc(t.bag_code)+'</strong><span class="muted">目前核對袋號</span></div></div>'+''+(delivery?'<p class="muted">已簽收 '+signed+'／'+live.length+' 袋；等待簽收 '+pending+' 袋。</p>':'')+'</section>';
  if(stop.blocked){$('main').innerHTML+='<section class="card"><h2>異常處理中</h2><p>'+esc(t.exception_code||'')+'</p><p>先回報並由模擬總部處理，保留原持袋責任。</p><button class="secondary" data-act="qual">開啟測試管理</button></section>';}
  else if(stop.waiting){$('main').innerHTML+='<section class="card"><h2>已交出，等待對方簽收</h2><p>已交付袋件不佔接單名額，簽收確認另外保留。</p><button class="secondary" data-act="qual">開啟測試收件端</button></section>';}
  $('main').innerHTML+='<button type="button" class="textbtn records-link'+(delivery?' delivery-records-link':'')+'" data-act="bag-records">袋件紀錄與照片 · '+live.length+' 袋</button>';

  if(['accepted','picked_up','handover_pending'].includes(t.status))$('main').innerHTML+='<button class="textbtn" data-act="report">⚑ 異常通報</button>';
  if(canWork&&stop.kind==='pickup'&&t.status==='accepted')$('action').innerHTML='<button class="primary" data-act="'+(t.arrived_at?'pickup':'arrive')+'">'+(t.arrived_at?'繼續確認取件':'我已抵達取件點')+' →</button>';
  if(canWork&&delivery&&t.status==='picked_up')$('action').innerHTML='<button class="primary delivery-button" data-act="handover">同站袋件掃碼與拍照 →</button>';
 }
 function renderMoney(){$('main').innerHTML=`<div class="eyebrow">YOUR EARNINGS</div><h1>我的收益</h1><div class="card"><span class="muted">本期配送收益</span><div class="money">NT$ —</div><span class="pill">正式費率與付款鎖定</span></div><div class="card"><h2>配送紀錄</h2>${data.tasks.map(t=>`<div class="route"><b>${esc(t.bag_code)}</b><span>${esc(labels[t.status])}</span>${t.receipt_code?'<p class="muted">'+esc(t.receipt_code)+'</p>':''}</div>`).join('')||'<p>尚無配送紀錄。</p>'}<p class="muted">只顯示後端任務紀錄，不以示範金額冒充已賺收益。</p></div>`;}
 function renderProfile(){const p=data.people.find(p=>p.key===actor);$('main').innerHTML=`<div class="eyebrow">RIDER PROFILE</div><h1>我的騎手資料</h1><section class="card" id="riderSelfie"><h2>自拍頭像</h2><div class="selfie-current">騎</div><p role="status">正在讀取本人頭像…</p><button type="button" class="secondary selfie-edit">拍攝／更換自拍頭像</button><button type="button" class="cancel selfie-remove">移除自拍頭像</button></section><div class="card"><div class="row"><h2>${esc(p?.label||'模擬騎手')}</h2><span class="pill">${p?.eligible?'模擬資格有效':'尚不可接單'}</span></div><p class="muted">工作區內的模擬角色，不是正式工作帳號。</p><div class="route"><b>良民證有效期限</b>${esc(p?.cert_valid_until||'尚未核准')}</div><div class="route"><b>我的機車</b>${data.vehicles.map(v=>'<p>'+esc(v.label)+' · '+esc({approved:'已核准',pending:'待審核',revoked:'授權已撤回'}[v.status])+'</p>').join('')||'尚未新增'}</div><button class="secondary" data-act="qual">查看資格、車輛與模擬證件</button><button class="cancel" data-act="history">查看操作歷程</button></div>`;}
 function defaultVehicle(){const cars=(data?.vehicles||[]).filter(v=>v.status==='approved'&&v.owner_authorized&&(!v.rider_key||v.rider_key===actor));return (data?.tasks||[]).slice().reverse().map(t=>cars.find(v=>v.id===t.vehicle_id)).find(Boolean)||cars[0]||null;}
 async function detail(id){
 const t=[...(data.available_tasks||[]),...data.tasks].find(t=>t.id===id);if(!t)return;
 modal('<h2>任務詳情</h2><section id="taskPreview" aria-live="polite">正在讀取目標距離與地址…</section><p class="task-deadline">'+esc(t.bag_code)+' · 取件期限 '+esc(new Date(t.pickup_deadline).toLocaleString('zh-TW'))+'</p><p class="muted">費率未核定，僅測試操作。</p><button class="primary" data-act="accept" data-id="'+esc(t.id)+'" data-kind="'+(t.status==='unassigned'?'claim':'accept')+'" disabled>確認承接任務</button>');

 const version=epoch,modalVersion=modalEpoch,idOwner=owner,role=actor;
 const valid=()=>version===epoch&&modalVersion===modalEpoch&&idOwner===owner&&role===actor&&$('sheet').classList.contains('open');
 try{
  const result=await auth.riderRequest('bootstrap',{actor:role,task_id:id},idOwner);if(!valid())return;
  const p=result.task_preview;if(!p||p.id!==id)throw Error('任務地址尚未讀取，請重新查看。');
  const distance=window.LX_RIDER_DISTANCE;
  $('taskPreview').innerHTML=focusMarkup(p,t,listPosition?distance.format(distance.km(listPosition.latitude,listPosition.longitude,p.pickup_lat,p.pickup_lng)):'正在定位…')+'<button type="button" class="textbtn" id="retryPosition">重新定位</button><p class="task-distance-note">直線估算，非機車實際里程。定位僅在本頁計算，不會上傳。測試任務使用模擬地點。</p>';

  const accept=$('body').querySelector('[data-act="accept"]');accept.disabled=!defaultVehicle()||active().length>=3||busy;
  let positionSeq=0;
  function locate(){if(!valid())return;const seq=++positionSeq,button=$('retryPosition');button.disabled=true;
   const finish=text=>{if(!valid()||seq!==positionSeq)return;$('pickupDistance').textContent=text;button.disabled=false;};
   if(!navigator.geolocation){finish('此瀏覽器不支援定位，暫無法估算');return;}
   $('pickupDistance').textContent='正在取得目前位置…';
   navigator.geolocation.getCurrentPosition(pos=>finish(distance.format(distance.km(pos.coords.latitude,pos.coords.longitude,p.pickup_lat,p.pickup_lng))),err=>finish(err.code===1?'未允許定位，暫無法估算':'定位暫時無法取得，請重試'),{enableHighAccuracy:false,timeout:10000,maximumAge:60000});
  }
  $('retryPosition').addEventListener('click',locate);locate();
 }catch(e){if(!valid())return;$('taskPreview').textContent=errors[e.code]||e.message||'地址讀取失敗，請返回後重新查看。';}
 }
 async function scanBag(button){
  const task=current(),input=$('bag'),video=$('riderCamera')?.querySelector('video');
  if(!task||!input||!video||busy)return;
  if(!window.LX_RIDER_BAG_SCAN){toast('掃碼元件尚未載入，請手動輸入袋號。');return;}
  if(video.hidden||!video.srcObject||video.readyState<2){await cameraControl?.start();toast('請等相機畫面出現後，再按掃描袋號。');return;}
  const seq=++scanSeq,version=epoch,modalVersion=modalEpoch,scope=routeScope(),revision=data.revision,id=task.id,status=task.status,stream=video.srcObject;
  const valid=()=>seq===scanSeq&&version===epoch&&modalVersion===modalEpoch&&scope===routeScope()&&revision===data?.revision&&!busy&&current()?.id===id&&current()?.status===status&&input.isConnected&&video.srcObject===stream&&(working('pickup')||working('delivery'));
  button.disabled=true;button.textContent='對準袋號，掃描中…';
  try{
   const result=await window.LX_RIDER_BAG_SCAN.scan({video,expected:task.bag_code,getKey:()=>valid()?seq:null});
   if(!valid())return;
   if(result.status==='matched'){input.value=result.value;proofControl?.refresh();toast('袋號核對正確。請繼續完成現場拍照。');}
   else if(result.status!=='cancelled')toast(({unsupported:'此瀏覽器不支援網頁掃碼，請手動輸入袋號。',mismatch:'掃到的袋號與本任務不符，請確認正確袋件。',timeout:'尚未讀到袋號，請對準後重試，或手動輸入。',error:'暫時無法辨識袋號，請重試或手動輸入。'})[result.status]);
  }finally{if(button.isConnected&&modalVersion===modalEpoch){button.disabled=false;button.textContent='掃描袋號';}}
 }
 
 function proofForm(kind){if(kind==='delivery'&&!deliveryBatch){const stop=nextStop();deliveryBatch={scope:routeScope(),epoch,revision:data.revision,items:(stop?.kind==='delivery'?stop.tasks:[]).filter(t=>t.status==='picked_up').map(t=>({id:t.id,code:t.bag_code,blob:null,path:null,payload:null,done:false}))};}const t=current();if(!t||!working(kind==='pickup'?'pickup':'delivery'))return;modal(`<h2>${kind==='pickup'?'確認取件':'確認交出袋件'}</h2><p>分享袋：${esc(t.bag_code)} · ${esc(itemQuantity(t))}</p><div id="riderCamera" class="proof-camera-layout ${kind==='delivery'?'delivery-camera':'pickup-camera'}"><img id="preview" alt="現場照片縮圖" hidden><div class="proof-camera-controls"><div class="proof-scan-controls"><label class="proof-bag-label" for="bag">核對袋號</label><input id="bag" type="text" autocomplete="off" placeholder="輸入或掃描袋號"><button type="button" class="secondary ${kind==='delivery'?'delivery-button':'pickup-scan-button'}" data-act="scan">掃描袋號</button></div><div id="proofCapture" class="proof-capture-control"></div></div></div>${kind==='pickup'?'<label class="pickup-seal"><input id="sealed" type="checkbox"> 我已核對封袋完整，未開袋</label>':''}<details class="camera-fallback"><summary>相機無法使用時，選擇照片</summary><label class="choice">選擇現場照片<input id="proof" type="file" accept="image/jpeg,image/png,image/webp" style="display:block;width:100%;margin-top:10px"></label></details><p id="proofState" class="proof-state">照片會先在本機壓縮至 100,000 bytes 以下，再上傳私密儲存空間。</p><div id="proofConfirm"></div>`);
  $('body').classList.add('proof-sheet');
  const taskId=t.id;
  if(kind==='delivery'){
   const entry=deliveryBatch?.items.find(x=>x.id===t.id);
   const staged=deliveryBatch?.items.filter(x=>x.blob).length||0;
   $('proofConfirm').innerHTML='<button type="button" class="primary delivery-button" data-act="batch-add" disabled>' +(staged+1===deliveryBatch.items.length?'加入清單，前往提交':'加入清單，繼續下一袋')+'</button><details class="batch-list"><summary>待交清單 '+staged+'／'+deliveryBatch.items.length+' 袋 · 提交條件</summary><p>同站每袋均須核對袋號及拍照；全部加入後再滑動提交，交出後仍待收件端簽收。照片暫存在本頁，離開或重整需重新拍攝。</p>'+deliveryBatch.items.map(x=>'<p>'+esc(x.code)+(x.blob?' · 已拍照':' · 待掃碼拍照')+'</p>').join('')+'</details>';
   proofControl={destroy(){},refresh(){const b=$('body').querySelector('[data-act="batch-add"]');if(b)b.disabled=busy||!entry||!proofBlob||$('bag')?.value.trim()!==t.bag_code||!working('delivery');}};
  }else{
  proofControl=window.LX_RIDER_ARRIVAL?.mount({host:$('proofConfirm'),tone:kind==='delivery'?'apricot':'green',labelText:kind==='pickup'?'向右滑動，確認取件':'向右滑動，確認交付',pendingText:kind==='pickup'?'正在確認取件…':'正在確認交付…',blockedText:kind==='pickup'?'先核對袋號、封袋並拍照':'先核對袋號並完成拍照',ariaLabel:kind==='pickup'?'核袋與拍照完成後，向右滑動確認取件':'核袋與拍照完成後，向右滑動確認交付',getKey:()=>{
   const task=current();
   return !busy&&working(kind==='pickup'?'pickup':'delivery')&&owner&&$('sheet').classList.contains('open')&&task?.id===taskId&&task.status===(kind==='pickup'?'accepted':'picked_up')&&proofBlob&&proofBlob.size>0&&proofBlob.size<=100000&&$('bag')?.value.trim()===task.bag_code&&(kind!=='pickup'||$('sealed')?.checked)?[epoch,owner,actor,taskId,data.revision,modalEpoch,photoSeq].join(':'):null;
  },onConfirm:()=>finish(kind)});
  }
  if(!proofControl)$('proofConfirm').textContent='滑動元件未載入，請重新整理。';
  const cameraVersion=epoch,cameraModal=modalEpoch;
  cameraControl=window.LX_RIDER_CAMERA?.mount({host:$('riderCamera'),captureHost:$('proofCapture'),getKey:()=>!busy&&owner&&cameraVersion===epoch&&cameraModal===modalEpoch&&$('sheet').classList.contains('open')&&current()?.id===taskId&&current()?.status===(kind==='pickup'?'accepted':'picked_up')?[epoch,owner,actor,taskId,cameraModal].join(':'):null,onStart:()=>{releaseProof();$('preview').hidden=true;$('proof').value='';$('proofState').textContent='請拍攝現場照片，尚未上傳。';proofControl?.refresh();},onCapture:blob=>processPhoto(blob,true)});
  if(cameraControl)void cameraControl.start();else $('riderCamera').textContent='網頁相機未載入，可展開下方選擇照片。';

 }
 async function processPhoto(file,fromCamera=false){if(!file)return false;if(!fromCamera)cameraControl?.stop();const version=epoch,modalId=modalEpoch,token=++photoSeq;proofBlob=null;proofControl?.refresh();$('proofState').textContent='照片壓縮中…';
  try{const b=await window.LX_RIDER_PHOTO.compress(file);if(version!==epoch||modalId!==modalEpoch||token!==photoSeq)return false;if(proofUrl)URL.revokeObjectURL(proofUrl);proofBlob=b;proofUrl=URL.createObjectURL(b);$('preview').src=proofUrl;$('preview').hidden=false;$('proofState').textContent='已壓縮 '+b.size+' bytes；確認後才上傳。';proofControl?.refresh();return true;}
  catch(e){if(version===epoch&&modalId===modalEpoch&&token===photoSeq)$('proofState').textContent=e.message;return false;}
 }
 async function finish(kind){if(busy||!proofBlob||!working(kind==='pickup'?'pickup':'delivery'))return;const t=current(),version=epoch,id=owner,blob=proofBlob,startedRevision=data.revision;if($('bag').value.trim()!==t.bag_code||kind==='pickup'&&!$('sealed')?.checked){toast('請核對袋號'+(kind==='pickup'?'並確認封袋完整。':'。'));return;}
  cameraControl?.stop();const ext={'image/webp':'webp','image/jpeg':'jpg','image/png':'png'}[blob.type];const path=[id,data.workspace_id,t.id,actor,kind,'image',crypto.randomUUID()+'.'+ext].join('/');
  busy=true;lock();let uploaded=false;
  try{await auth.riderProofUpload(path,blob,id);uploaded=true;if(version!==epoch)return;
   busy=false;const r=await command(kind==='pickup'?'pickup':'handover',{task_id:t.id,bag_code:t.bag_code,sealed:true,photo_path:path});
   if(!r&&version===epoch){const latest=data?.tasks?.find(x=>x.id===t.id);const linked=latest?.pickup_photo_path===path||latest?.delivery_photo_path===path;if(!linked&&!pendingCommand&&latest&&data.revision>startedRevision){await auth.riderProofRemove(path,id).catch(()=>{});}}
  }catch(e){if(version===epoch){toast(e.message||'照片儲存失敗。');if(uploaded)await auth.riderProofRemove(path,id).catch(()=>{});}}
  finally{if(version===epoch){busy=false;lock();}}
 }

 function batchValid(batch){return !!batch&&batch===deliveryBatch&&batch.epoch===epoch&&batch.scope===routeScope()&&!!owner;}
 function addDeliveryBag(){
  const batch=deliveryBatch,t=current(),entry=batch?.items.find(x=>x.id===t?.id);
  if(!batchValid(batch)||busy||!entry||!proofBlob||proofBlob.size>100000||$('bag')?.value.trim()!==entry.code||!working('delivery'))return;
  entry.blob=proofBlob;
  const next=batch.items.find(x=>!x.blob);
  if(next){currentId=next.id;proofForm('delivery');}else reviewDeliveryBatch();
 }
 function reviewDeliveryBatch(){
  const batch=deliveryBatch;if(!batchValid(batch))return;
  modal('<h2>確認本次交件</h2><p>已拍照 '+batch.items.length+' 袋；最後確認後才上傳及交出。</p><details class="batch-list"><summary>袋件清單與提交條件（展開查看）</summary><p>每袋已核對袋號並拍照。逐袋記錄交出，簽收由收件端另外確認。</p>'+batch.items.map(x=>'<p>'+esc(x.code)+(x.done?' · 已交出':' · 待提交')+'</p>').join('')+'</details><p id="batchProgress" role="status"></p><div id="proofConfirm"></div>');
  proofControl=window.LX_RIDER_ARRIVAL?.mount({host:$('proofConfirm'),tone:'apricot',labelText:'向右滑動，提交本次交件',pendingText:'正在逐袋確認交出…',blockedText:'請先完成每袋掃碼拍照',getKey:()=>batchValid(batch)&&!busy&&batch.items.every(x=>x.blob&&x.blob.size>0&&x.blob.size<=100000)?[epoch,batch.scope,data.revision,...batch.items.map(x=>x.id)].join(':'):null,onConfirm:()=>submitDeliveryBatch(batch)});
 }
 async function submitDeliveryBatch(batch){
  if(busy||!batchValid(batch))return;
  const uid=owner,role=actor;busy=true;lock();cameraControl?.stop();
  try{
   for(const entry of batch.items){
    if(!batchValid(batch))return;
    const latest=await auth.riderRequest('bootstrap',{actor:role},uid);if(!batchValid(batch))return;data=latest;
    const task=latest.tasks.find(t=>t.id===entry.id);
    if(entry.path&&task?.delivery_photo_path===entry.path&&['handover_pending','delivered'].includes(task.status)){entry.done=true;continue;}
    if(entry.done)continue;
    if(!task||task.status!=='picked_up'||task.bag_code!==entry.code||!nextStop()?.tasks.some(t=>t.id===entry.id))throw Error('袋件或站點狀態已變更，已停止後續提交。');
    $('batchProgress').textContent='正在提交 '+entry.code+'；已完成 '+batch.items.filter(x=>x.done).length+'／'+batch.items.length+' 袋。';
    if(!entry.path){
     const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[entry.blob.type];if(!ext)throw Error('照片格式不符。');
     const path=[uid,data.workspace_id,entry.id,role,'delivery','image',crypto.randomUUID()+'.'+ext].join('/');
     await auth.riderProofUpload(path,entry.blob,uid);if(!batchValid(batch))return;entry.path=path;
    }
    if(!entry.payload)entry.payload={actor:role,revision:data.revision,command_id:crypto.randomUUID(),task_id:entry.id,bag_code:entry.code,sealed:true,photo_path:entry.path};
    try{await auth.riderRequest('handover',entry.payload,uid);}
    catch(error){if(!batchValid(batch))return;if(error.code&&error.code!=='RIDER_REQUEST_FAILED')entry.payload=null;throw error;}
    if(!batchValid(batch))return;
    const check=await auth.riderRequest('bootstrap',{actor:role},uid);if(!batchValid(batch))return;data=check;
    const saved=check.tasks.find(t=>t.id===entry.id);
    if(saved?.delivery_photo_path!==entry.path||!['handover_pending','delivered'].includes(saved.status))throw Error('交出結果尚未確認，請保留畫面並重試核對。');
    entry.done=true;
   }
   if(batchValid(batch)){deliveryBatch=null;closeModal();render();toast('本次袋件已交出，等待收件端簽收。');}
  }catch(error){
   if(batchValid(batch)){$('batchProgress').textContent='已確認 '+batch.items.filter(x=>x.done).length+'／'+batch.items.length+' 袋。'+(errors[error.code]||error.message||'結果尚未確認')+'；可再次滑動核對並續傳，已成功袋件不重送。';}
  }finally{if(batchValid(batch)||epoch===batch.epoch){busy=false;lock();proofControl?.refresh();}}
 }
 function mapsUrl(t){const delivery=t.status==='picked_up';if([delivery?t.delivery_lat:t.pickup_lat,delivery?t.delivery_lng:t.pickup_lng].some(v=>v===null||v===undefined||v===''))throw Error('目的地座標不完整');const lat=Number(delivery?t.delivery_lat:t.pickup_lat),lng=Number(delivery?t.delivery_lng:t.pickup_lng);if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw Error('目的地座標不完整');const u=new URL('https://www.google.com/maps/dir/');u.searchParams.set('api','1');u.searchParams.set('destination',lat+','+lng);u.searchParams.set('travelmode','two-wheeler');u.searchParams.set('dir_action','navigate');return u.href;}
 async function navigate(){if(busy||!trip||!nextStop()||nextStop().blocked)return;const version=epoch,id=currentId,role=actor,uid=owner,expected=nextStop().kind==='pickup'?'accepted':'picked_up';try{const latest=await auth.riderRequest('bootstrap',{actor:role},uid);if(version!==epoch)return;const t=latest.tasks.find(t=>t.id===id&&t.status===expected);if(!t)throw Error('任務狀態已變更，請重新讀取。');location.assign(mapsUrl(t));}catch(e){if(version===epoch)toast(e.message);}}
 function report(){modal('<h2>異常通報</h2><p>發現袋數不符或封袋破損，請先回報，不自行開袋或改寫袋數。</p><select id="reason" class="choice"><option value="bag_missing">找不到袋件</option><option value="seal_broken">封袋破損</option><option value="address_issue">地址／袋號問題</option><option value="cannot_deliver">無法交付</option><option value="safety">現場不安全／其他</option></select><textarea id="note" maxlength="200" placeholder="補充說明（不填個資）"></textarea><button class="primary" data-act="send-report">送出通報</button>');}

 async function showBagRecords(){
  const stop=nextStop(),bags=(stop?.tasks||tripTasks()).filter(t=>t.status!=='cancelled');
  if(!bags.length)return;
  const delivery=stop?.kind==='delivery';
  modal('<h2>袋件紀錄與照片</h2><p class="muted">'+esc(quantitySummary(bags))+' · 點縮圖放大</p><div id="bagRecordList" class="bag-record-list">'+bags.map((t,i)=>'<article class="bag-record-row"><div class="bag-record-photo" id="bagThumb'+i+'">'+(t.pickup_photo_path?'照片載入中…':'尚無取件照片')+'</div><div class="bag-record-info"><h3>'+esc(t.bag_code)+'</h3><p>'+esc(itemQuantity(t))+'</p><p>'+esc(labels[t.status]||'狀態待確認')+'</p><small>取件期限 '+esc(new Date(t.pickup_deadline).toLocaleString('zh-TW'))+'</small>'+(t.receipt_code?'<small>'+esc(t.receipt_code)+'</small>':'')+(t.delivery_photo_path?'<button type="button" class="textbtn" data-record-delivery="'+i+'">查看交付照片</button>':'')+'</div></article>').join('')+'</div><div id="bagRecordViewer" hidden><button type="button" class="textbtn" id="backBagRecords">← 返回袋件列表</button><h3 id="bagRecordTitle"></h3><img id="bagRecordImage" alt="取件現場照片"><p class="muted">短效私密照片，請勿轉傳。</p></div><button class="textbtn" data-act="history">查看操作歷程</button>');
  const version=epoch,modalVersion=modalEpoch,scope=routeScope(),revision=data.revision,role=actor,idOwner=owner;
  const valid=()=>version===epoch&&modalVersion===modalEpoch&&scope===routeScope()&&revision===data?.revision&&$('sheet').classList.contains('open');
  $('backBagRecords').addEventListener('click',()=>{if(!valid())return;$('bagRecordImage').removeAttribute('src');$('bagRecordViewer').hidden=true;$('bagRecordList').hidden=false;});
  $('bagRecordList').addEventListener('click',async event=>{
   const button=event.target.closest('[data-record-delivery]');if(!button||button.disabled||!valid())return;
   const task=bags[Number(button.dataset.recordDelivery)];if(!task?.delivery_photo_path)return;
   button.disabled=true;
   try{
    const r=await auth.riderRequest('proof_link',{actor:role,task_id:task.id,stage:'delivery'},idOwner);
    if(!valid())return;
    const url=new URL(r.signed_url);if(url.protocol!=='https:'||url.origin!=='https://rfwqcrvxyjhtmafnbuyy.supabase.co')throw Error();
    $('bagRecordTitle').textContent=task.bag_code+' · 交付照片';$('bagRecordImage').src=url.href;$('bagRecordList').hidden=true;$('bagRecordViewer').hidden=false;$('backBagRecords').focus();
   }catch(_){if(valid())toast('交付照片暫時無法讀取，請重試。');}
   finally{if(valid())button.disabled=false;}
  });
  // Fetch only this stop's private pickup links, one at a time, after opening.
  for(let i=0;i<bags.length;i++){
   if(!valid())return;
   const task=bags[i];if(!task.pickup_photo_path)continue;
   const host=$('bagThumb'+i);
   try{
    const r=await auth.riderRequest('proof_link',{actor:role,task_id:task.id,stage:'pickup'},idOwner);
    if(!valid())return;
    const url=new URL(r.signed_url);
    if(url.protocol!=='https:'||url.origin!=='https://rfwqcrvxyjhtmafnbuyy.supabase.co')throw Error('照片來源不符');
    host.textContent='';
    const button=document.createElement('button'),img=document.createElement('img');
    button.type='button';button.className='bag-thumb'+(delivery?' delivery-thumb':'');button.setAttribute('aria-label','放大 '+task.bag_code+' 取件照片');
    img.alt=task.bag_code+' 取件照片';img.loading='lazy';img.referrerPolicy='no-referrer';
    img.addEventListener('error',()=>{if(valid()){button.disabled=true;host.textContent='照片無法讀取，請重開列表';}});
    img.src=url.href;button.append(img);host.append(button);
    button.addEventListener('click',()=>{if(!valid())return;$('bagRecordTitle').textContent=task.bag_code+' · '+itemQuantity(task);$('bagRecordImage').src=url.href;$('bagRecordList').hidden=true;$('bagRecordViewer').hidden=false;$('backBagRecords').focus();});
   }catch(_){if(!valid())return;host.textContent='照片暫無法讀取，請重開列表';}
  }
 }

 async function showPhoto(stage){const t=current(),version=epoch;try{const r=await auth.riderRequest('proof_link',{actor,task_id:t.id,stage},owner);if(version!==epoch)return;const u=new URL(r.signed_url);if(u.origin!=='https://rfwqcrvxyjhtmafnbuyy.supabase.co')throw Error('照片來源不符');modal('<h2>私密現場照片</h2><img alt="任務現場照片" src="'+esc(u.href)+'"><p class="muted">短效閱覽連結，請勿轉傳。</p>');}catch(e){if(version===epoch)toast(e.message||'照片暫時無法讀取。');}}
 function qual(){$('riderWorkbenchEntry')?.click();}
 document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||b.disabled)return;if(b.dataset.tab){if(busy)return;deliveryBatch=null;closeModal();tab=b.dataset.tab;render();return;}const act=b.dataset.act;if(!act)return;if(busy&&act!=='close')return;
  if(act==='compact-settings'){modal('<h2>測試設定</h2><label class="choice">模擬身分<select id="compactActor"><option value="rider1">騎手 A</option><option value="rider2">騎手 B</option></select></label><button class="secondary" id="compactReload">重新讀取</button><button class="textbtn" data-act="qual">資格與測試管理</button><p><a href="index.html">返回會員中心</a></p>');$('compactActor').value=actor;$('compactActor').addEventListener('change',()=>{$('actor').value=$('compactActor').value;$('actor').dispatchEvent(new Event('change'));});$('compactReload').addEventListener('click',()=>{closeModal();refresh();});return;}if(act==='locate-list'){locateTaskList();return;}if(act==='close'){if(busy)return;deliveryBatch=null;closeModal();return;}if(act==='batch-add'){addDeliveryBag();return;}if(act==='qual'){qual();return;}if(act==='init'){await command('initialize');return;}if(act==='detail'){detail(b.dataset.id);return;}if(act==='accept'){const car=defaultVehicle();if(!car){toast('目前配送資格不完整，請至「我的」確認。');return;}const r=await command(b.dataset.kind,{task_id:b.dataset.id,vehicle_id:car.id});if(r){currentId=b.dataset.id;tab='tasks';render();toast('已承接，可繼續挑選；準備好再滑動出發。');}return;}
  if(act==='arrive'){if(!working('pickup'))return;const taskId=currentId,version=epoch;const r=await command('arrive',{task_id:taskId});if(r&&version===epoch&&currentId===taskId&&current()?.status==='accepted'&&current()?.arrived_at&&working('pickup'))proofForm('pickup');return;}if(act==='select'){currentId=b.dataset.id;tab='ride';render();return;}if(act==='pickup'||act==='handover'){deliveryBatch=null;proofForm(act==='pickup'?'pickup':'delivery');return;}if(act==='scan'){await scanBag(b);return;}if(act==='navigate'){await navigate();return;}if(act==='report'){report();return;}if(act==='send-report'){await command('exception',{task_id:currentId,code:$('reason').value,note:$('note').value});return;}if(act==='bag-records'){await showBagRecords();return;}if(act==='photo'){await showPhoto(b.dataset.stage);return;}
  if(act==='route'){modal('<h2>本趟取送流程</h2>'+stopList(trip?stops():route.buildStops(active()))+'<p class="muted">依任務順序取件，再送至各收件點；不自動最佳化路線。</p>');return;}
  if(act==='history'){modal('<h2>操作歷程</h2>'+data.events.slice(-30).reverse().map(x=>'<div class="route"><b>'+esc(x.action)+'</b>'+esc(new Date(x.created_at).toLocaleString('zh-TW'))+'</div>').join(''));}
 });
 document.addEventListener('change',e=>{if(e.target.id==='proof')processPhoto(e.target.files?.[0]);else if(e.target.id==='sealed')proofControl?.refresh();});
 document.addEventListener('input',e=>{if(e.target.id==='bag'){scanSeq++;proofControl?.refresh();}});
 $('actor').value=actor;$('actor').addEventListener('change',()=>{clear();actor=$('actor').value;refresh();});$('reload').addEventListener('click',refresh);$('engineering').addEventListener('click',qual);
 window.addEventListener('lx-share-session-changed',()=>{clear();refresh();});window.addEventListener('pageshow',()=>{if(owner)refresh();});window.addEventListener('focus',()=>{if(owner&&!$('sheet').classList.contains('open')&&!document.querySelector('.rw-dialog[open]'))refresh();});
 document.addEventListener('close',e=>{if(e.target.classList?.contains('rw-dialog'))refresh();},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!busy){deliveryBatch=null;closeModal();}if(e.key==='Tab'&&$('sheet').classList.contains('open')){const f=[...$('body').querySelectorAll('button:not(:disabled),input,select,textarea,a')];if(!f.length)return;const first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
 Object.defineProperty(window,'LX_RIDER_APP',{value:Object.freeze({mapsUrl})});refresh();
})();
