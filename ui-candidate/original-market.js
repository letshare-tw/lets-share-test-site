'use strict';
(()=>{
 const api=window.LX_COMMERCE_UI,auth=window.LX_TEST_AUTH_ADAPTER,$=id=>document.getElementById(id),esc=api.escape;
 let owner=null,products=[],orders=[],cart=[],checkout=null,loading=false,busy=false,epoch=0;
 const freshCartAdds=new Set();let destinationOwner=null,destination={recipient:'',phone:'',store_code:'',store_name:'',store_address:''};
function destinationReady(){return destination.recipient.trim().length>=2&&/^09[0-9]{8}$/.test(destination.phone)&&/^[0-9]{6}$/.test(destination.store_code)&&destination.store_name.trim()&&destination.store_address.trim();}
const returnParams=new URLSearchParams(location.search);
const draftKey=()=> 'lx-store-map-'+owner;
function rememberDraft(state){
 sessionStorage.setItem(draftKey(),JSON.stringify({state,destination,time:Date.now()}));
}
function restoreStore(){
 if(!owner)return;
 let draft;
 try{draft=JSON.parse(sessionStorage.getItem(draftKey()));}catch{return;}
 if(!draft)return;
 if(Date.now()-draft.time>3600000){sessionStorage.removeItem(draftKey());return;}
 Object.assign(destination,draft.destination);
 if(returnParams.has('storeReturn')){
  const matches=returnParams.get('storeReturn')===draft.state;
  const code=returnParams.get('store_code'),name=returnParams.get('store_name'),address=returnParams.get('store_address');
  if(matches&&/^\d{6}$/.test(code)&&name&&name.length<=60&&address&&address.length<=160){
   Object.assign(destination,{store_code:code,store_name:name,store_address:address});
  }else{$('originalCartStatus').textContent='未取得門市，請重新選擇。';}
  history.replaceState(null,'',location.pathname);
  for(const key of [...returnParams.keys()])returnParams.delete(key);
 }
 sessionStorage.removeItem(draftKey());
 queueMicrotask(()=>go('cart'));
}
function chooseStore(){
 const state=crypto.randomUUID().replaceAll('-','').slice(0,20);
 try{rememberDraft(state);}catch{$('originalCartStatus').textContent='瀏覽器無法暫存購物車資料，請允許網站儲存後再選店。';return;}
 const form=document.createElement('form');
 form.method='POST';form.action='https://logistics-stage.ecpay.com.tw/Express/map';
 const fields={MerchantID:'2000933',LogisticsType:'CVS',LogisticsSubType:'UNIMARTC2C',IsCollection:'Y',ExtraData:state,ServerReplyURL:'https://rfwqcrvxyjhtmafnbuyy.supabase.co/functions/v1/checkout-store-return'};
 for(const [name,value] of Object.entries(fields)){const input=document.createElement('input');input.type='hidden';input.name=name;input.value=value;form.append(input);}
 document.body.append(form);form.submit();form.remove();
}
function destinationMarkup(){
 const inputs=[['recipient','取件人姓名',30],['phone','手機號碼',10]].map(([k,label,max])=>'<label style="display:block;margin:12px 0">'+label+'<input class="input" style="width:100%" maxlength="'+max+'" data-hub-destination="'+k+'" value="'+esc(destination[k])+'" '+(k==='phone'?'inputmode="tel"':'')+'></label>').join('');
 const selected=destination.store_code;
 return '<section class="card"><h3>7-ELEVEN 門市取貨付款</h3>'+inputs+(selected?'<p><b>'+esc(destination.store_name)+'</b>（'+esc(selected)+'）<br>'+esc(destination.store_address)+'</p>':'')+'<button type="button" class="primary" id="chooseStore">'+(selected?'更換門市':'選擇 7-ELEVEN 取貨門市')+'</button><p class="small muted">測試選店會帶回固定門市，本次只計商品金額。</p></section>';
}
 const key=()=> 'lx-original-cart-'+owner;
 function go(page){document.querySelector('.bottom [data-go="'+page+'"]').click();}
 function message(text){$('originalMarketStatus').textContent=text;}
 function saveCart(){localStorage.setItem(key(),JSON.stringify(cart));}
 function cartRead(){try{const a=JSON.parse(localStorage.getItem(key())||'[]');return Array.isArray(a)?a.filter(x=>x&&/^[0-9a-f-]{36}$/.test(x.id)&&/^[0-9a-f-]{36}$/.test(x.command)).slice(0,10):[];}catch{return [];}}
 function product(p){return '<article class="product"><button type="button" class="market-photo" data-item="'+esc(p.id)+'" aria-label="查看 '+esc(p.name)+'"><img src="'+esc(p.photos[0].data)+'" alt="'+esc(p.name)+'"></button><b>'+esc(p.name)+'</b><small>胸寬 '+esc(p.chest)+'・衣長 '+esc(p.length_cm)+' cm</small><b class="market-price">NT$'+esc(p.price)+'</b><small>核定價・貨到付款</small>'+(cart.some(x=>x.id===p.id)?'<div class="market-added market-added-button'+(freshCartAdds.has(p.id)?' cart-added-enter':'')+'" role="status"><button type="button" class="primary market-add" disabled>已加入購物車</button><span class="market-added-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="m6 12 4 4 8-8" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>':'<button type="button" class="primary market-add" data-cart-add="'+esc(p.id)+'">加入購物車</button>')+'</article>';}

 function galleryMarkup(photos){const slots=['正面','背面','瑕疵'].map(view=>({view,photo:photos.find(p=>(p.view==='反面'?'背面':p.view)===view)}));if(!slots.some(s=>s.photo)&&photos.length)slots[0].photo=photos[0];const selected=slots.findIndex(s=>s.photo),first=slots[selected];return '<div class="market-gallery"><figure class="market-gallery-main"><img data-gallery-main src="'+esc(first?.photo.data||'')+'" alt="'+esc(first?.view||'商品照片')+'"><figcaption data-gallery-caption aria-live="polite">'+esc(first?.view||'商品照片')+'</figcaption></figure><div class="market-gallery-thumbs" role="group" aria-label="商品照片">'+slots.map((s,i)=>'<button type="button" data-gallery-index="'+i+'" data-gallery-view="'+s.view+'" aria-label="放大'+s.view+'照片" aria-pressed="'+(i===selected)+'" '+(!s.photo?'disabled':'')+'>'+(s.photo?'<img src="'+esc(s.photo.data)+'" alt="">':'<span class="gallery-missing">尚無照片</span>')+'<span>'+s.view+'</span></button>').join('')+'</div></div>';}
 function renderProducts(){const q=(document.querySelector('.top-search input').value||'').trim().toLowerCase(),matches=products.filter(p=>(p.name+' '+p.category+' '+p.condition).toLowerCase().includes(q));$('originalProducts').innerHTML=matches.length?matches.map(product).join(''):'<p class="muted market-empty">'+(products.length?'沒有符合搜尋的商品。':'尚無可下單商品。請同步既有存檔商品，或重新讀取。')+'</p>';}
 function renderCart(){checkout?.destroy();checkout=null;const live=cart.map(c=>({c,p:products.find(p=>p.id===c.id)}));$('originalCartItems').innerHTML=live.length?live.map(({c,p})=>'<article class="market-cart-row">'+(p?'<img src="'+esc(p.photos[0].data)+'" alt="'+esc(p.name)+'">':'')+'<div><b>'+esc(p?.name||'商品目前無法下單')+'</b><p>'+ (p?'品號 '+esc(p.product_code||'—'):'可能已被下單，請移除後重試。')+'</p><button type="button" class="market-text" data-cart-remove="'+esc(c.id)+'">移除</button></div><strong class="line-price">'+(p?'NT$'+esc(p.price):'—')+'</strong></article>').join(''):'<div class="empty">🛒<p>購物車目前沒有商品</p></div>';
 if(destinationOwner!==owner){destinationOwner=owner;destination={recipient:'',phone:'',store_code:'',store_name:'',store_address:''};restoreStore();}if(live.length)$('originalCartItems').insertAdjacentHTML('beforeend',destinationMarkup());
 const valid=live.length>0&&live.every(x=>x.p),total=live.reduce((n,x)=>n+(x.p?.price||0),0);
 $('originalCartTotal').textContent='貨到付款合計 NT$'+total;$('originalOrders').innerHTML=orders.length?orders.map(o=>api.orderCard(o)).join(''):'<p class="muted">尚無本人測試訂單。</p>';
 $('originalCheckout').replaceChildren();checkout=window.LX_RIDER_ARRIVAL.mount({host:$('originalCheckout'),getKey:()=>owner&&valid&&destinationReady()&&!loading&&!busy?JSON.stringify([cart,destination]):null,labelText:'向右滑動，貨到付款下單',blockedText:!live.length?'請先加入商品':!valid?'請先移除無法下單的商品':'請填寫取件人與取貨門市',pendingText:'正在建立訂單…',onConfirm:async()=>{if(busy)return;busy=true;const submitted=cart.map(x=>({...x}));try{await auth.hubRequest('checkout_711',{confirm_test_only:true,destination:{...destination},items:submitted.map(x=>({product_id:x.id,command_id:x.command}))},owner);cart=cart.filter(c=>!submitted.some(x=>x.id===c.id));saveCart();$('originalCartStatus').textContent='下單成功！職人將備貨交騎手，總部收齊後寄至指定7-ELEVEN門市，取貨付款。';await refresh();}catch(e){$('originalCartStatus').textContent=(window.LX_HUB?.error(e)||api.errorText(e))+' 購物車已保留。';}finally{busy=false;renderCart();}}});
 let badge=document.querySelector('.market-cart-badge');if(!badge){badge=document.createElement('small');badge.className='market-cart-badge';document.querySelector('.bottom [data-go="cart"]').append(badge);}badge.textContent=cart.length?String(cart.length):'';badge.hidden=!cart.length;
 }
 async function refresh(){if(loading)return;const version=++epoch;loading=true;message('正在讀取商品…');try{const s=await auth.getSession();if(version!==epoch)return;if(!s){owner=null;cart=[];products=[];orders=[];message('請先到會員中心使用 Google 登入，讀取測試商品。');renderProducts();renderCart();return;}if(owner!==s.user.id){owner=s.user.id;cart=cartRead();}const [m,o]=await Promise.all([api.request('market'),api.request('my_orders')]);if(version!==epoch)return;products=m.products;orders=o.orders;const placed=new Set(orders.flatMap(o=>(o.items||[]).map(i=>i.product_id)));cart=cart.filter(c=>!placed.has(c.id));saveCart();renderProducts();message('已連接測試資料庫・總部集貨・7-ELEVEN取貨付款');}catch(e){products=[];orders=[];renderProducts();message(api.errorText(e));}finally{if(version===epoch){loading=false;renderCart();}}}
 document.addEventListener('input',e=>{const k=e.target.dataset?.hubDestination;if(k&&Object.hasOwn(destination,k)){destination[k]=e.target.value;checkout?.refresh();}});
 document.querySelector('.top-search input').addEventListener('input',renderProducts);
 document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||b.disabled)return;
 if(b.id==='chooseStore'&&owner&&!busy){chooseStore();return;}
 if(b.dataset.go==='home'||b.dataset.go==='cart'){if(!busy)refresh();}
 if(b.id==='originalMarketReload'){await refresh();return;}
 if(b.id==='originalSync'){if(busy)return;busy=true;b.disabled=true;try{const n=await api.syncSaved(message);message('已同步 '+n+' 件既有商品；原存檔已保留。');await refresh();}catch(e){message(api.errorText(e));}finally{busy=false;b.disabled=false;}return;}
 if(b.dataset.cartAdd){if(busy||loading)return;const p=products.find(p=>p.id===b.dataset.cartAdd);if(!p||cart.some(c=>c.id===p.id))return;if(cart.length>=10){message('每次最多測試 10 件商品。');return;}cart.push({id:p.id,command:crypto.randomUUID()});saveCart();freshCartAdds.add(p.id);renderProducts();freshCartAdds.delete(p.id);renderCart();message('已加入購物車，請點下方「購物車」確認下單。');return;}
 if(b.dataset.cartRemove){if(busy)return;cart=cart.filter(c=>c.id!==b.dataset.cartRemove);saveCart();renderProducts();renderCart();return;}
 if(b.dataset.galleryIndex!==undefined){const gallery=b.closest('.market-gallery'),image=b.querySelector('img');if(!gallery||!image)return;gallery.querySelector('[data-gallery-main]').src=image.getAttribute('src');gallery.querySelector('[data-gallery-main]').alt=b.dataset.galleryView;gallery.querySelector('[data-gallery-caption]').textContent=b.dataset.galleryView;gallery.querySelectorAll('[data-gallery-index]').forEach(button=>button.setAttribute('aria-pressed',String(button===b)));return;}
 if(b.dataset.item){const p=products.find(x=>x.id===b.dataset.item);if(!p)return;api.confirmDialog(p.name,galleryMarkup(p.photos)+'<p>胸寬 '+esc(p.chest)+' cm・衣長 '+esc(p.length_cm)+' cm</p><p>衣況：'+esc(p.condition)+'</p><p>核定價 NT$'+esc(p.price)+'・貨到付款</p><p>向右滑動加入購物車，尚不會下單。</p>',async()=>{if(!cart.some(c=>c.id===p.id)){if(cart.length>=10)throw Error('購物車最多 10 件。');cart.push({id:p.id,command:crypto.randomUUID()});saveCart();renderProducts();renderCart();message('已加入購物車。');}});}
 });
 const memberOrders=[...document.querySelectorAll('.member-item')].find(n=>n.textContent.includes('我的訂單'));if(memberOrders){memberOrders.setAttribute('role','button');memberOrders.tabIndex=0;const open=()=>{go('cart');$('originalOrders').scrollIntoView({block:'start',behavior:'smooth'});};memberOrders.addEventListener('click',open);memberOrders.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});}
 window.addEventListener('lx-share-session-changed',()=>{epoch++;owner=null;cart=[];products=[];orders=[];checkout?.destroy();checkout=null;renderProducts();renderCart();loading=false;refresh();});
 refresh();
})();
