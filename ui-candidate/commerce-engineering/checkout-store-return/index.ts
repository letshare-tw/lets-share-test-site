const cartURL = 'https://letshare-tw.github.io/lets-share-test-site/ui-candidate/index.html';
export async function reply(request) {
 if(request.method !== 'POST') return new Response('POST required',{status:405});
 const data=await request.formData();
 const url=new URL(cartURL);
 const state=String(data.get('ExtraData')||'');
 url.searchParams.set('storeReturn',state);
 const code=String(data.get('CVSStoreID')||'').trim();
 const name=String(data.get('CVSStoreName')||'').trim();
 const address=String(data.get('CVSAddress')||'').trim();
 if(data.get('MerchantID')==='2000933' && data.get('LogisticsSubType')==='UNIMARTC2C' && /^\d{6}$/.test(code) && name && name.length<=60 && address && address.length<=160 && /^[a-f0-9]{20}$/.test(state)){
  url.searchParams.set('store_code',code);url.searchParams.set('store_name',name);url.searchParams.set('store_address',address);
 }
 return new Response(null,{status:303,headers:{Location:url.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
Deno.serve(reply);