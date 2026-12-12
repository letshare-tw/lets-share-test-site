'use strict';
(()=>{
 const selector='input[type="checkbox"]:not([data-elastic="off"])';
 function decorate(input){for(const label of input.labels||[])label.classList.add('lx-check-label');if(input.closest('.lx-check-control')||!input.parentNode)return;
  const wrapper=document.createElement('span');wrapper.className='lx-check-control';
  const symbol=document.createElement('span');symbol.className='lx-check-symbol';symbol.setAttribute('aria-hidden','true');symbol.innerHTML='<svg viewBox="0 0 24 24" focusable="false"><path d="m5 12 4.5 4.5L19 7"/></svg>';
  input.before(wrapper);wrapper.append(input,symbol);input.classList.add('lx-check-native');
  symbol.addEventListener('animationend',e=>{if(e.target===symbol)wrapper.classList.remove('lx-check-on','lx-check-off');});
 }
 function scan(root){if(root.nodeType!==1&&root.nodeType!==9)return;if(root.matches?.(selector))decorate(root);root.querySelectorAll(selector).forEach(decorate);}
 document.addEventListener('change',event=>{const input=event.target;if(!input.matches?.(selector)||input.disabled)return;decorate(input);const wrapper=input.closest('.lx-check-control');if(!wrapper)return;wrapper.classList.remove('lx-check-on','lx-check-off');void wrapper.offsetWidth;wrapper.classList.add(input.checked?'lx-check-on':'lx-check-off');},true);
 Object.defineProperty(window,'LX_ELASTIC_CHECKBOX',{value:Object.freeze({upgrade:scan}),configurable:false});
 function boot(){scan(document);const observer=new MutationObserver(records=>{for(const record of records)for(const added of record.addedNodes)scan(added);});observer.observe(document.body,{childList:true,subtree:true});}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
