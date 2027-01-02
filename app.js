// SCaD VENTAS · PWA cliente · v0.1.10-dev · credencial comercial permanente y lector QR
'use strict';
const BASE='https://www.scad.mx/_functions/',APP='VEN',$=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100);
let direct=null,directCart=[],directMode='',directBuyer=null,directPending=null,directReceipt=null,directBusy=false,directMsg='',scanStream=null,scanGeneration=0,directHistoryCursor=null,buyerHistoryCursor=null,qrOwner='',qrFocus=null,scanTimer=null,decoderPromise=null;
let directView='venta',directContextSequence=0,directHistorySequence=0,directHistoryBusy=false,directBuyerMsg='',directCode='';
const SESSION_KEY='scad_ven_session_v1',LEGACY_KEY='scad_ven_token';
const storageGet=(storage,key)=>{try{return storage.getItem(key)||''}catch{return ''}};
const storageSet=(storage,key,value)=>{try{storage.setItem(key,value);return true}catch{return false}};
const storageRemove=(storage,key)=>{try{storage.removeItem(key)}catch{}};
const local=()=>{try{return window.localStorage||localStorage}catch{return null}};
const temporary=()=>{try{return sessionStorage}catch{return null}};
function savedSession(){
  try{const r=JSON.parse(storageGet(local(),SESSION_KEY));return r?.v===1&&typeof r.token==='string'&&r.token&&typeof r.eo==='string'&&r.eo?r:null}catch{return null;}
}
const q=new URL(location.href),fragment=new URLSearchParams(q.hash.slice(1)),incoming=fragment.get('t')||'';
let eo=q.searchParams.get('eo')||'',identity=null,catalog=null,page='catalogo',cart={},filter='',vistaFavoritos=false,favoritos=new Set(),favoritosBusy=new Set(),requestId=null,busy=false,toastTimer;
let persisted=savedSession();
let token=incoming||((persisted&&(!eo||persisted.eo===eo))?persisted.token:(!persisted?storageGet(temporary(),LEGACY_KEY):''));
if(!incoming&&!eo&&persisted)eo=persisted.eo;
if(incoming){q.hash='';history.replaceState(null,'',q.pathname+q.search);}
if(q.searchParams.get('logoutDone')==='1'){
  token='';storageRemove(local(),SESSION_KEY);storageRemove(temporary(),LEGACY_KEY);
  for(const k of ['scad_ven_pending_cart','scad_ven_pending_favorite','scad_ven_pending_buy','scad_ven_hold','scad_ven_renew_redirect'])storageRemove(temporary(),k);
  q.searchParams.delete('logoutDone');q.searchParams.delete('t');q.hash='';history.replaceState(null,'',q.pathname+q.search);
}
let sessionEpoch=0,refreshing=null,authenticatedAt=0,sessionExp=0,invalidAvatar='';
function saveSession(expected){
  // Solo una respuesta verificada por el backend puede crear la sesión persistente.
  // No sobrescribir una sesión modificada o cerrada en otra pestaña durante la solicitud.
  if(storageGet(local(),SESSION_KEY)!==expected)return false;
  const value=JSON.stringify({v:1,eo,token});
  if(!storageSet(local(),SESSION_KEY,value))storageSet(temporary(),LEGACY_KEY,token);
  else storageRemove(temporary(),LEGACY_KEY);
  return true;
}
function closeIdentityMenu(focus=false){
  $('#identityMenu').hidden=true;$('#identity').setAttribute('aria-expanded','false');
  if(focus)$('#identity').focus?.();
}
function toggleIdentityMenu(){
  if(!canOperate())return login();
  const hidden=$('#identityMenu').hidden;
  if(hidden){$('#identityMenu').hidden=false;$('#identity').setAttribute('aria-expanded','true');}
  else closeIdentityMenu();
}
function resetIdentity({remove=false,all=false}={}){
  const previous=token;closeBuyerQR(false);resetDirectUI();direct=null;directCart=[];directBuyer=null;directPending=null;directReceipt=null;directMode='';directBusy=false;directMsg='';if(page==='venta'){page='catalogo';syncNav();}buyItem=null;checkoutKind='cart';hold=null;checkout=null;requestId=null;clearDeliveryMap();sessionEpoch++;token='';identity=null;sessionExp=0;authenticatedAt=0;favoritos.clear();favoritosBusy.clear();vistaFavoritos=false;
  if(remove){const s=savedSession();if(all||s?.token===previous)storageRemove(local(),SESSION_KEY);storageRemove(temporary(),LEGACY_KEY);}
  closeIdentityMenu();syncIdentity();
}
async function rawApi(path,body,credential=''){
  const headers={Accept:'application/json'};if(body)headers['Content-Type']='application/json';if(credential)headers.Authorization='Bearer '+credential;
  let r;try{r=await fetch(BASE+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});}catch{throw Error('No se pudo conectar con SCaD.');}
  let j;try{j=await r.json()}catch{throw Error('VENTAS aún no está disponible en el servidor.');}
  if(!r.ok||!j.ok){const e=Error(j.mensaje||'La operación no está disponible.');e.code=j.code;e.status=r.status;throw e;}return j.data;
}
async function refreshContext(){
  if(!token)throw Object.assign(Error('Inicia sesión mediante SYS.'),{status:401,code:'AUTH_REQUIRED'});
  if(refreshing)return refreshing;
  const current=token,epoch=sessionEpoch,expected=storageGet(local(),SESSION_KEY);
  const task=(async()=>{
    try{
      const params=new URLSearchParams({renovar:'1'});if(eo)params.set('eo',eo);
      const result=await rawApi('venContexto?'+params.toString(),null,current);
      if(epoch!==sessionEpoch||token!==current||storageGet(local(),SESSION_KEY)!==expected)throw Object.assign(Error('La sesión cambió. Vuelve a abrir la app.'),{code:'SESSION_CHANGED'});
      if(!result?.codigoEO||eo&&result.codigoEO!==eo)throw Object.assign(Error('La sesión corresponde a otro comercio.'),{status:403,code:'EO_MISMATCH'});
      const {sessionToken:renewed,exp,...profile}=result;
      if(renewed!==undefined&&(typeof renewed!=='string'||!renewed))throw Error('Respuesta de sesión inválida.');
      if(!eo)eo=profile.codigoEO;
      token=renewed||current;identity=profile;sessionExp=Number.isSafeInteger(exp)?exp:0;authenticatedAt=Date.now();
      favoritos=new Set(Array.isArray(profile.favoritos)?profile.favoritos:[]);
      if(!saveSession(expected)){resetIdentity();throw Object.assign(Error('La sesión cambió. Vuelve a abrir la app.'),{code:'SESSION_CHANGED'});}
      storageRemove(temporary(),'scad_ven_renew_redirect');
      syncIdentity();return identity;
    }catch(e){
      if(epoch===sessionEpoch&&[401,403].includes(e.status)){
        const previousEO=eo;resetIdentity({remove:true});
        // Tras el límite absoluto, SYS puede emitir una nueva sesión si Wix sigue autenticado.
        // Un intento por navegación; nunca redirigir por una cuenta desactivada o EO ajena.
        if(e.code==='SESSION_EXPIRED'&&previousEO&&!storageGet(temporary(),'scad_ven_renew_redirect')){
          storageSet(temporary(),'scad_ven_renew_redirect','1');login();e.redirecting=true;
        }
        if(catalog){render();count();}
      }
      throw e;
    }
  })();
  refreshing=task;try{return await task;}finally{if(refreshing===task)refreshing=null;}
}
async function api(path,body,auth=false){
  if(!auth)return rawApi(path,body);
  if(!token||!canOperate())throw Object.assign(Error('Inicia sesión mediante SYS.'),{status:401,code:'AUTH_REQUIRED'});
  // Renovar antes de operar si expira pronto. Normalmente no hay red extra.
  if(sessionExp&&sessionExp-Math.floor(Date.now()/1000)<=15*60)await refreshContext();
  const current=token,epoch=sessionEpoch;
  const checkResult=value=>{if(epoch!==sessionEpoch||!canOperate())throw Object.assign(Error('La sesión cambió.'),{code:'SESSION_CHANGED'});return value;};
  try{return checkResult(await rawApi(path,body,current));}
  catch(e){
    if(e.status!==401||e.code!=='AUTH_REQUIRED'||epoch!==sessionEpoch||!token)throw e;
    await refreshContext();
    // El servidor rechazó la autenticación antes de ejecutar la operación; un único reintento.
    if(!canOperate()||epoch!==sessionEpoch)throw e;
    return checkResult(await rawApi(path,body,token));
  }
}
function toast(t){$('#toast').textContent=t;$('#toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').style.display='none',3600)}
function login(logout=false){
  if(!eo){toast('Abre el enlace de tu comercio.');return;}
  if(!logout&&buyItem&&!hold&&checkoutKind==='buy')storageSet(temporary(),'scad_ven_pending_buy',JSON.stringify({eo,linea:buyItem}));
  if(!logout&&cartCount())storageSet(temporary(),'scad_ven_pending_cart',JSON.stringify({eo,cart}));
  else storageRemove(temporary(),'scad_ven_pending_cart');
  const ret=new URL(location.origin+'/');ret.searchParams.set('eo',eo);
  const u=new URL('https://www.scad.mx/sys-autenticacion');u.searchParams.set('app',APP);u.searchParams.set('returnUrl',ret.href);
  if(logout){
    storageRemove(temporary(),'scad_ven_pdv_pending');
    resetIdentity({remove:true,all:true});
    for(const k of ['scad_ven_pending_favorite','scad_ven_pending_buy','scad_ven_hold','scad_ven_renew_redirect'])storageRemove(temporary(),k);
    cart={};hold=null;buyItem=null;checkoutKind='cart';requestId=null;count();closeCart();render();
    u.searchParams.set('logout','1');
  }
  location.assign(u.href);
}
$('#identity').onclick=toggleIdentityMenu;
$('#identityAccount').onclick=()=>{closeIdentityMenu();if(canOperate())go('cuenta');};
$('#identityQR').onclick=()=>{closeIdentityMenu();return showMyQR($('#identityQR'));};
$('#identityLogout').onclick=()=>login(true);
document.addEventListener?.('click',e=>{if(!$('#identityMenu').hidden&&!$('#identityWrap').contains(e.target))closeIdentityMenu();});
document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&!$('#identityMenu').hidden){e.preventDefault();closeIdentityMenu(true);}});
window.addEventListener('storage',e=>{
  if(e.key!==SESSION_KEY&&e.key!==null)return;
  // La cuenta se comparte entre pestañas del mismo origen. Nunca conservar identidad anterior.
  resetIdentity();storageRemove(temporary(),LEGACY_KEY);
  if(!e.newValue)for(const k of ['scad_ven_pending_cart','scad_ven_pending_favorite','scad_ven_pending_buy','scad_ven_hold','scad_ven_renew_redirect'])storageRemove(temporary(),k);
  location.reload?.();
});
document.addEventListener?.('visibilitychange',()=>{
  if(document.hidden||document.visibilityState==='hidden')cancelBuyerQRScan();
  if(document.visibilityState==='visible'&&token&&Date.now()-authenticatedAt>60000)refreshContext().catch(e=>{if(!e.redirecting&&e.status===401)toast(e.message);});
});
window.addEventListener('pagehide',stopQRScanner);
for(const b of document.querySelectorAll('nav [data-page]'))b.onclick=()=>go(b.dataset.page);
$('#cart').onclick=showCart;
$('#adminPanel').onclick=()=>{closeIdentityMenu();if(canOperate()&&identity.puedeAdministrar===true){const u=new URL('https://www.scad.mx/panel-ventas');u.searchParams.set('scadEO',eo);location.assign(u.href)}};
const canOperate=()=>Boolean(token&&identity&&eo&&identity.codigoEO===eo);
function requireUSU(){if(canOperate())return true;if(!eo){toast('Abre el enlace de tu comercio.');return false;}toast('Regístrate o inicia sesión en este comercio mediante SYS.');login();return false}
const cartCount=()=>Object.values(cart).reduce((a,b)=>a+b,0),cartTotal=()=>Object.entries(cart).reduce((a,[id,n])=>a+(catalog?.items.find(x=>x.id===id)?.precioCentavos||0)*n,0);
function count(){$('#count').textContent=cartCount()}
function closeCart(){if(busy)return;checkoutOpen=false;clearDeliveryMap();if(!hold){buyItem=null;checkoutKind='cart';checkout=null;requestId=null;}$('#modal').close()}
function error(e){$('#app').innerHTML='<div class="error">'+esc(e.message)+'</div><button style="margin-top:13px" onclick="boot()">Reintentar</button>'}
function syncIdentity(){
  const active=canOperate(),name=active?(identity.nombre||'Mi cuenta'):'Ingresar / registrarme';
  $('#identityName').textContent=name;
  $('#identity').hidden=!eo;
  $('#identity').setAttribute('aria-label',active?'Menú de cuenta: '+name:name);
  $('#identityCaret').hidden=!active;
  $('#identityAvatar').hidden=!active;
  $('#identityInitials').textContent=active?(name.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]||'').join('').toUpperCase()||'U'):'';
  const photo=$('#identityPhoto');
  let url='';if(active){try{const u=new URL(identity.avatarUrl||'');if(u.protocol==='https:'&&!u.username&&!u.password)url=u.href;}catch{}}
  if(url===invalidAvatar)url='';
  photo.onerror=()=>{invalidAvatar=url;photo.hidden=true;$('#identityInitials').hidden=false;};
  photo.hidden=!url;$('#identityInitials').hidden=!!url;
  if(url){if(photo.getAttribute?.('src')!==url)photo.src=url;}else photo.removeAttribute('src');
  $('#identityEmail').textContent=active?(identity.loginEmail||'Correo no disponible'):'';
  if(!active)closeIdentityMenu();
  $('#adminPanel').hidden=!(active&&identity.puedeAdministrar===true);
  $('#identityQR').hidden=!(active&&commercialCode(identity.codigoComercial));
  if($('#buyerQRModal').open&&(!active||qrOwner!==identity.codigoComercial))closeBuyerQR(false);
  $('#directSaleTab').hidden=!(active&&identity.puedeVender===true);
  if(!canSell()&&(page==='venta'||direct)){resetDirectUI();direct=null;directCart=[];directBuyer=null;directPending=null;directReceipt=null;directMode='';directBusy=false;directMsg='';if(page==='venta'){page='catalogo';syncNav();render();}}
  $('#brandName').textContent=catalog?.config?.nombreComercial||'SCaD VENTAS';
  const logo=$('#brandLogo'),brandUrl=catalog?.config?.logoUrl||'';
  logo.onerror=()=>{logo.hidden=true};logo.hidden=!brandUrl;if(brandUrl)logo.src=brandUrl;else logo.removeAttribute('src');
}
async function boot(){
  try{
    if(token){
      try{await refreshContext();}
      catch(e){if(e.redirecting)return;if(e.status===401||e.status===403){if(eo)toast('Inicia sesión en este comercio.')}else throw e;}
    }
    if(!eo){
      const shops=await api('venTiendas');
      if(shops.length===1)eo=shops[0].codigoEO;
    }
    syncIdentity();
    if(eo)await loadCatalog(eo);else render();
  }catch(e){syncIdentity();error(e)}
}
async function loadCatalog(code){
  try{
    if(!code||code!==eo)throw Error('Abre el enlace de tu comercio.');
    const result=await api('venCatalogo?eo='+encodeURIComponent(code));
    if(result.codigoEO!==eo)throw Error('El catálogo no corresponde al comercio.');
    catalog=result;
    try{
      const pending=JSON.parse(sessionStorage.getItem('scad_ven_pending_cart')||'null');
      if(pending?.eo===code&&canOperate()){
        cart=Object.fromEntries(Object.entries(pending.cart||{}).filter(([i,n])=>Number.isSafeInteger(n)&&n>0&&n<=100&&result.items.some(p=>p.id===i&&p.activo)));
        sessionStorage.removeItem('scad_ven_pending_cart');count();
      }
    }catch{sessionStorage.removeItem('scad_ven_pending_cart')}
    const u=new URL(location.href);u.searchParams.set('eo',eo);history.replaceState(null,'',u.pathname+u.search);
    syncIdentity();render();
    try{
      const pending=JSON.parse(sessionStorage.getItem('scad_ven_hold')||'null');
      if(canOperate()&&pending?.eo===eo&&pending?.requestId&&pending?.reservaId){
        if(pending.cliente&&pending.cliente!==identity.codigoCliente)sessionStorage.removeItem('scad_ven_hold');
        else{
          requestId=pending.requestId;hold={reservaId:pending.reservaId,recovered:true};
          checkoutKind=pending.origen==='comprar'?'buy':'cart';buyItem=checkoutKind==='buy'&&validBuyLine(pending.linea)?pending.linea:null;
          if(checkoutKind==='buy'&&pending.cliente===identity.codigoCliente&&!cartCount()){
            cart=Object.fromEntries(Object.entries(pending.carrito||{}).filter(([i,n])=>Number.isSafeInteger(n)&&n>0&&n<=100&&result.items.some(p=>p.id===i&&p.activo)));count();
          }
        }
      }
    }catch{sessionStorage.removeItem('scad_ven_hold')}
    try{
      const pending=JSON.parse(sessionStorage.getItem('scad_ven_pending_favorite')||'null');
      if(canOperate()&&pending?.eo===eo){
        sessionStorage.removeItem('scad_ven_pending_favorite');
        if(pending.vista===true){vistaFavoritos=true;render()}
        if(pending.articuloId&&catalog.items.some(p=>p.id===pending.articuloId&&p.activo))await setFavorite(pending.articuloId,true);
      }
    }catch{sessionStorage.removeItem('scad_ven_pending_favorite')}
    // Una compra individual iniciada antes del registro vuelve al mismo producto.
    try{
      const pending=JSON.parse(storageGet(temporary(),'scad_ven_pending_buy')||'null');
      if(canOperate()&&pending?.eo===eo){
        storageRemove(temporary(),'scad_ven_pending_buy');
        if(validBuyLine(pending.linea))await startBuy(pending.linea.id,pending.linea.cantidad);
      }
    }catch{storageRemove(temporary(),'scad_ven_pending_buy')}
  }catch(e){syncIdentity();error(e)}
}
function syncNav(){for(const b of document.querySelectorAll('[data-page]'))b.classList.toggle('sel',b.dataset.page===page);}
function go(p){
 if(p==='venta'&&!canSell())return toast('Rol PDV requerido.');
 if(page==='venta'&&directBusy)return toast('Espera a que termine la operación.');
 closeBuyerQR(false);stopQRScanner();directContextSequence++;directHistorySequence++;directHistoryBusy=false;closeDescription();
 page=p;syncNav();if(p==='pedidos')return orders();if(p==='venta'){directView='venta';return loadDirect();}render();
}
function render(){
  closeDescription();
  if(page==='cuenta')return account();
  if(page==='venta')return renderDirect();
  if(page!=='catalogo')return;
  if(!catalog){$('#app').innerHTML='<div class="empty">Abre el enlace de tu comercio para consultar su catálogo.</div>';return}
  $('#app').innerHTML='<div class="catalog-tools"><input type="search" placeholder="Buscar productos o servicios" aria-label="Buscar productos o servicios" value="'+esc(filter)+'" oninput="searchCatalog(this.value)"><div class="catalog-filter" role="group" aria-label="Filtro de catálogo"><button id="allProducts" onclick="setView(false)" aria-pressed="'+(!vistaFavoritos)+'" class="'+(!vistaFavoritos?'sel':'')+'">Todos</button><button id="onlyFavorites" onclick="setView(true)" aria-pressed="'+vistaFavoritos+'" class="'+(vistaFavoritos?'sel':'')+'">Favoritos</button></div></div><div id="cards" class="grid">'+cards()+'</div>';
}
function searchCatalog(s){filter=s;refreshCards()}
function refreshCards(){closeDescription();if($('#cards'))$('#cards').innerHTML=cards()}
function setView(solo){
  if(solo&&!canOperate()){
    if(eo)sessionStorage.setItem('scad_ven_pending_favorite',JSON.stringify({eo,vista:true}));
    requireUSU();return;
  }
  vistaFavoritos=solo;
  for(const [id,selected] of [['#allProducts',!solo],['#onlyFavorites',solo]]){const b=$(id);if(b){b.classList.toggle('sel',selected);b.setAttribute('aria-pressed',String(selected))}}
  refreshCards();
}
function favoriteButton(p){
  const on=favoritos.has(p.id),label=(on?'Quitar de favoritos: ':'Marcar favorito: ')+p.titulo;
  return '<button type="button" class="favorite '+(on?'on':'')+'" aria-pressed="'+on+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" data-id="'+esc(p.id)+'" onclick="toggleFavorite(this.dataset.id)" '+(favoritosBusy.has(p.id)?'disabled':'')+'>'+(on?'♥':'♡')+'</button>';
}
// El título ya aparece en la tarjeta. Omitir exclusivamente una primera línea idéntica,
// incluso si el administrador la copió con negritas Markdown. No alterar el registro CMS.
function articleDescription(p){
  const original=String(p.descripcion??'').trim(),lines=original.split(/\r?\n/);
  const first=lines[0].trim().replace(/^\*\*(.+)\*\*$/,'$1').trim();
  const normalize=t=>String(t??'').trim().replace(/\s+/g,' ').toLocaleUpperCase('es-MX');
  if(normalize(first)===normalize(p.titulo))lines.shift();
  return lines.join('\n').trim();
}
function descriptionMarkup(value){
  // Solo negritas simples; todos los caracteres HTML de origen se escapan.
  return esc(value).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>');
}
function descriptionButton(p){
  const d=articleDescription(p);
  if(!d)return '<span class="description-empty" aria-hidden="true"></span>';
  const firstLine=d.split(/\r?\n/).find(line=>line.trim())||'';
  return '<button type="button" class="description" data-id="'+esc(p.id)+'" aria-haspopup="dialog" aria-expanded="false" aria-controls="descriptionModal" aria-label="Leer descripción completa de '+esc(p.titulo)+'" onclick="openDescription(this.dataset.id,this)"><span class="description-preview">'+descriptionMarkup(firstLine)+'</span><span class="description-chevron" aria-hidden="true">›</span></button>';
}
let descriptionTrigger=null;
function placeDescription(){
  const d=$('#descriptionModal'),anchor=descriptionTrigger?.closest('.card');
  if(!d.open||!anchor)return;
  const card=anchor.getBoundingClientRect(),box=d.getBoundingClientRect(),pad=12;
  const vw=document.documentElement.clientWidth,vh=window.innerHeight;
  const left=Math.max(pad,Math.min(card.left+(card.width-box.width)/2,vw-box.width-pad));
  const top=Math.max(pad,Math.min(card.top+8,vh-box.height-pad));
  d.style.left=left+'px';d.style.top=top+'px';
}
function openDescription(id,trigger){
  const p=catalog?.items.find(x=>x.id===id),d=$('#descriptionModal');
  if(!p||!articleDescription(p)||!trigger||d.open)return;
  descriptionTrigger=trigger;trigger.setAttribute('aria-expanded','true');
  d.innerHTML='<div class="description-head"><h2 id="descriptionTitle">'+esc(p.titulo)+'</h2><button type="button" class="description-close" aria-label="Cerrar descripción" onclick="closeDescription()" autofocus>×</button></div><div class="description-content" tabindex="0" role="region" aria-label="Descripción completa">'+descriptionMarkup(articleDescription(p))+'</div>';
  d.showModal();placeDescription();
}
function closeDescription(){
  const d=$('#descriptionModal');
  if(d?.open)d.close();
  if(descriptionTrigger){descriptionTrigger.setAttribute('aria-expanded','false');descriptionTrigger=null;}
}
const descriptionDialog=$('#descriptionModal');
descriptionDialog.onclose=()=>{if(!descriptionDialog.open&&descriptionTrigger){descriptionTrigger.setAttribute('aria-expanded','false');descriptionTrigger=null;}};
descriptionDialog.onclick=e=>{
  if(e.target!==descriptionDialog)return;
  const r=descriptionDialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDescription();
};
if(typeof window!=='undefined'){window.addEventListener('resize',placeDescription);window.addEventListener('scroll',placeDescription,{passive:true});}
function cards(){
  const items=(catalog?.items||[]).filter(p=>(!vistaFavoritos||favoritos.has(p.id))&&[p.titulo,p.descripcion,p.tipo].join(' ').toLowerCase().includes(filter.toLowerCase()));
  return items.length?items.map(p=>{
    const unavailable=!catalog.config.pedidosHabilitados||!p.activo||p.tipo==='PRODUCTO'&&p.existencia<=0;
    return '<article class="card"><div class="photo">'+(p.imagenUrl?'<img loading="lazy" alt="'+esc(p.titulo)+'" src="'+esc(p.imagenUrl)+'">':esc(p.tipo==='SERVICIO'?'Servicio':'Producto'))+favoriteButton(p)+'</div><div class="body"><h3><button type="button" class="product-title" data-id="'+esc(p.id)+'" onclick="openDetail(this.dataset.id)" title="Ver detalle">'+esc(p.titulo)+'</button></h3>'+descriptionButton(p)+'<div><span class="price">'+money(p.precioCentavos)+'</span>'+(p.precioAnteriorCentavos>p.precioCentavos?'<span class="old">'+money(p.precioAnteriorCentavos)+'</span>':'')+'</div>'+productActions(p,unavailable)+'</div></article>'
  }).join(''):'<div class="empty" style="grid-column:1/-1">'+(vistaFavoritos?'No hay favoritos que coincidan.':filter?'No hay artículos que coincidan.':'No hay artículos disponibles.')+'</div>';
}
function productActions(p,unavailable=!catalog.config.pedidosHabilitados||!p.activo||p.tipo==='PRODUCTO'&&p.existencia<=0){
  if(unavailable)return '<button disabled>'+(!catalog.config.pedidosHabilitados?'Pedidos no habilitados':'Sin disponibilidad')+'</button>';
  return '<div class="product-actions"><button type="button" data-id="'+esc(p.id)+'" onclick="startBuy(this.dataset.id)">Comprar</button><button type="button" class="secondary" data-id="'+esc(p.id)+'" onclick="add(this.dataset.id)">+ Agregar al carrito</button></div>';
}
function openDetail(id){
  const p=catalog?.items.find(x=>x.id===id);if(!p)return;
  $('#modal').innerHTML='<div class="row"><h2>'+esc(p.titulo)+'</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(p.imagenUrl?'<img class="detail-image" alt="'+esc(p.titulo)+'" src="'+esc(p.imagenUrl)+'">':'')+'<p class="detail-description">'+descriptionMarkup(articleDescription(p))+'</p><div class="detail-price"><strong>'+money(p.precioCentavos)+'</strong></div>'+productActions(p);
  if(!$('#modal').open)$('#modal').showModal();
}
async function toggleFavorite(id){
  if(!canOperate()){
    if(eo)sessionStorage.setItem('scad_ven_pending_favorite',JSON.stringify({eo,articuloId:id}));
    requireUSU();return;
  }
  await setFavorite(id,!favoritos.has(id));
}
async function setFavorite(id,marcado){
  if(!canOperate()||favoritosBusy.has(id)||!catalog?.items.some(p=>p.id===id&&p.activo))return;
  favoritosBusy.add(id);refreshCards();
  try{
    const r=await api('venFavoritos',{codigoEO:eo,articuloId:id,marcado},true);
    if(r.articuloId!==id||typeof r.marcado!=='boolean')throw Error('No se pudo confirmar el favorito.');
    if(r.marcado)favoritos.add(id);else favoritos.delete(id);
  }catch(e){if(e.status===401&&e.code==='AUTH_REQUIRED'&&!canOperate()){syncIdentity();render()}toast(e.message)}
  finally{favoritosBusy.delete(id);refreshCards()}
}
function add(id){if(!requireUSU()||busy)return;if(hold)return toast('Confirma o cambia la reserva en tu carrito.');const p=catalog?.items.find(p=>p.id===id);if(!p||!catalog.config.pedidosHabilitados||!p.activo)return;let n=(cart[id]||0)+1;if(n>100||p.tipo==='PRODUCTO'&&n>p.existencia)return toast('Disponibilidad indicativa insuficiente.');cart[id]=n;requestId=null;count();toast('Artículo agregado')}
function qty(id,delta){if(!requireUSU()||busy||hold)return;let n=(cart[id]||0)+delta;if(n<=0)delete cart[id];else{const p=catalog.items.find(p=>p.id===id);if(n>100||p.tipo==='PRODUCTO'&&n>p.existencia)return toast('Disponibilidad insuficiente.');cart[id]=n}requestId=null;count();showCart()}
const modalidades={RECOLECCION:'Recolección',ENTREGA:'Entrega a domicilio',SERVICIO_PRESENCIAL:'Servicio presencial',SERVICIO_DOMICILIO:'Servicio a domicilio',SERVICIO_VIRTUAL:'Servicio virtual'};
let checkout=null,hold=null,mapNonce='',mapListener=null,checkoutOpen=false,checkoutKind='cart',buyItem=null;
const cartLines=()=>Object.entries(cart).map(([id,cantidad])=>({id,cantidad}));
const checkoutLines=()=>checkoutKind==='buy'?(buyItem?[{id:buyItem.id,cantidad:buyItem.cantidad}]:[]):cartLines();
const validBuyLine=l=>Boolean(l&&typeof l.id==='string'&&Number.isSafeInteger(l.cantidad)&&l.cantidad>0&&l.cantidad<=100);
const buyProduct=l=>validBuyLine(l)?catalog?.items.find(p=>p.id===l.id&&p.activo):null;
const buyAvailable=(p,n)=>Boolean(p&&catalog?.config?.pedidosHabilitados&&Number.isSafeInteger(n)&&n>=1&&n<=100&&(p.tipo!=='PRODUCTO'||n<=p.existencia));
function clearDeliveryMap(){mapNonce='';if(mapListener){window.removeEventListener('message',mapListener);mapListener=null;}}
function resetCheckoutView(){checkout=null;requestId=null;clearDeliveryMap();}
async function startBuy(id,cantidad=1){
  if(busy)return;
  const p=buyProduct({id,cantidad});
  if(!buyAvailable(p,cantidad))return toast('Artículo sin disponibilidad para esta cantidad.');
  if(!canOperate()){
    if(eo)storageSet(temporary(),'scad_ven_pending_buy',JSON.stringify({eo,linea:{id,cantidad}}));
    requireUSU();return;
  }
  if(hold){toast('Completa o libera tu reserva pendiente antes de otra compra.');return showCart();}
  buyItem={id,cantidad};checkoutKind='buy';return showBuy();
}
async function showBuy(){
  if(!requireUSU()||busy)return;
  if(hold){if(hold.recovered)return recoverHold();renderHold();return;}
  const p=buyProduct(buyItem),n=buyItem?.cantidad;
  if(!buyAvailable(p,n)){buyItem=null;checkoutKind='cart';closeCart();return toast('El artículo ya no está disponible.');}
  checkoutOpen=true;checkoutKind='buy';resetCheckoutView();
  $('#modal').innerHTML='<div class="row"><h2>Comprar</h2><button type="button" class="secondary" onclick="closeCart()">Cerrar</button></div><div class="line"><div><b>'+esc(p.titulo)+'</b><br>'+money(p.precioCentavos)+'</div><div class="qty"><button type="button" aria-label="Disminuir cantidad" '+(n<=1?'disabled data-limit="1"':'')+' onclick="changeBuyQty(-1)">−</button><b>'+n+'</b><button type="button" aria-label="Aumentar cantidad" '+(!buyAvailable(p,n+1)?'disabled data-limit="1"':'')+' onclick="changeBuyQty(1)">+</button></div><strong>'+money(p.precioCentavos*n)+'</strong></div><p style="margin-top:15px"><strong>Subtotal indicativo: '+money(p.precioCentavos*n)+'</strong></p><div id="checkout" class="checkout"></div>';
  if(!$('#modal').open)$('#modal').showModal();
  return startCheckout();
}
function changeBuyQty(delta){
  if(busy||hold||checkoutKind!=='buy'||!buyItem)return;
  const n=buyItem.cantidad+delta;
  if(!buyAvailable(buyProduct(buyItem),n))return;
  buyItem={id:buyItem.id,cantidad:n};return showBuy();
}
function resumeCheckout(){return checkoutKind==='buy'?showBuy():showCart();}
const fmtTime=(iso,z)=>new Intl.DateTimeFormat('es-MX',{timeZone:z,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
function deliverySummary(e){if(!e)return '';return '<p class="delivery-summary"><b>'+esc(modalidades[e.modalidad]||e.modalidad)+'</b> · '+esc(e.fecha)+' · '+esc(e.hora)+' ('+esc(e.zonaHoraria)+')'+(e.lugar?'<br>'+esc(e.lugar.nombre||'')+' '+esc(e.lugar.direccion):'')+'</p>'; }
function showCart(){
  cancelBuyerQRScan();
  if(!requireUSU()||busy)return;checkoutOpen=true;
  if(hold){if(hold.recovered)return recoverHold();renderHold();return;}
  checkoutKind='cart';buyItem=null;resetCheckoutView();
  const lines=Object.entries(cart).map(([id,n])=>[catalog?.items.find(p=>p.id===id),n]).filter(([p])=>p);
  $('#modal').innerHTML='<div class="row"><h2>Mi carrito</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(lines.length?lines.map(([p,n])=>'<div class="line"><div><b>'+esc(p.titulo)+'</b><br>'+money(p.precioCentavos)+'</div><div class="qty"><button data-id="'+esc(p.id)+'" onclick="qty(this.dataset.id,-1)">−</button><b>'+n+'</b><button data-id="'+esc(p.id)+'" onclick="qty(this.dataset.id,1)">+</button></div><strong>'+money(p.precioCentavos*n)+'</strong></div>').join('')+'<p style="margin-top:15px"><strong>Subtotal indicativo: '+money(cartTotal())+'</strong></p><div id="checkout" class="checkout"><button onclick="startCheckout()">Seleccionar entrega</button></div>':'<div class="empty">Carrito vacío.</div>');
  if(!$('#modal').open)$('#modal').showModal();
}
function checkoutStatus(t){const n=$('#checkout-status');if(n)n.textContent=t;}
async function startCheckout(){
  if(!requireUSU()||busy||!checkoutLines().length)return;
  busy=true;lockDelivery(true);$('#checkout').innerHTML='<p class="note">Consultando modalidades…</p>';
  try{checkout={options:await api('venEntregaOpciones',{codigoEO:eo,lineas:checkoutLines()},true)};renderDelivery();}
  catch(e){$('#checkout').innerHTML='<p class="error">'+esc(e.message)+'</p><button onclick="startCheckout()">Reintentar</button>';}
  finally{busy=false;lockDelivery(false);}
}
function renderDelivery(){
  const o=checkout.options;
  if(!o.modalidades.length){$('#checkout').innerHTML='<p class="note">El comercio aún no ha habilitado modalidades de entrega para estos artículos.</p>';return;}
  $('#checkout').innerHTML='<h2>Entrega</h2><label>Modalidad<select id="delivery-mode" onchange="modeChanged()"><option value="">Selecciona</option>'+o.modalidades.map(m=>'<option value="'+esc(m)+'">'+esc(modalidades[m])+'</option>').join('')+'</select></label><div id="delivery-location"></div><label>Fecha <input type="date" id="delivery-date" min="'+esc(o.minFecha)+'" max="'+esc(o.maxFecha)+'" onchange="invalidateSlots()"></label><p class="delivery-helper">Horario local: '+esc(o.zonaHoraria)+'</p><button id="query-slots" onclick="querySlots()">Consultar horarios</button><div id="delivery-slots"></div><p id="checkout-status" role="status"></p>';
  checkout.slots=[];mapNonce='';
}
function invalidateSlots(){if(busy||!checkout)return;checkout.slots=[];requestId=null;$('#delivery-slots').innerHTML='';checkoutStatus('');}
function modeChanged(){
  if(busy)return;invalidateSlots();mapNonce='';
  if(mapListener){window.removeEventListener('message',mapListener);mapListener=null;}
  const m=$('#delivery-mode').value,box=$('#delivery-location');
  if(['RECOLECCION','SERVICIO_PRESENCIAL'].includes(m)){
    box.innerHTML='<label>Establecimiento<select id="delivery-place" onchange="placeChanged()"><option value="">Selecciona</option>'+checkout.options.lugares.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.nombre)+' — '+esc(p.direccion)+'</option>').join('')+'</select></label><div id="place-map"></div>';return;
  }
  if(!['ENTREGA','SERVICIO_DOMICILIO'].includes(m)){box.innerHTML='';return;}
  mapNonce=crypto.randomUUID();
  box.innerHTML='<label>Domicilio<input id="delivery-address" maxlength="300" placeholder="Calle, número, colonia, municipio" oninput="invalidateSlots()"></label><p class="delivery-helper">Marca la ubicación exacta en el mapa.</p><iframe id="delivery-map" title="Seleccionar ubicación de entrega" sandbox="allow-scripts"></iframe><div class="actions map-actions"><button class="secondary" onclick="locateDelivery()">Usar mi ubicación</button></div><div class="delivery-coords"><label>Latitud<input type="number" id="delivery-lat" min="-90" max="90" step="any" oninput="invalidateSlots()"></label><label>Longitud<input type="number" id="delivery-lng" min="-180" max="180" step="any" oninput="invalidateSlots()"></label></div><p class="delivery-helper">También puedes introducir coordenadas manualmente. El mapa externo recibe la zona visualizada, no el domicilio escrito.</p>';
  const frame=$('#delivery-map'),nonce=mapNonce;
  mapListener=e=>{
    if(e.source!==frame.contentWindow||e.origin!=='null'||e.data?.source!=='SCAD_VEN_MAP'||mapNonce!==nonce)return;
    if(e.data.type==='READY')frame.contentWindow.postMessage({source:'SCAD_VEN_PANEL_MAP',type:'INIT',token:nonce,payload:{point:null,radiusMetros:0}},'*');
    else if(e.data.token===nonce&&e.data.type==='SELECTED'&&!busy)setPoint(e.data.payload,false);
  };
  window.addEventListener('message',mapListener);frame.src='venMapaFrame.html?v=0.1.1';
}
function placeChanged(){
  invalidateSlots();const p=checkout.options.lugares.find(p=>p.id===$('#delivery-place').value);
  $('#place-map').innerHTML=p?'<a target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat='+encodeURIComponent(p.latitud)+'&mlon='+encodeURIComponent(p.longitud)+'#map=17/'+encodeURIComponent(p.latitud)+'/'+encodeURIComponent(p.longitud)+'">Ver ubicación en mapa</a>':'';
}
function setPoint(p,move){
  if(!p||!Number.isFinite(p.latitud)||!Number.isFinite(p.longitud)||Math.abs(p.latitud)>90||Math.abs(p.longitud)>180)return;
  $('#delivery-lat').value=String(p.latitud);$('#delivery-lng').value=String(p.longitud);invalidateSlots();
  if(move)$('#delivery-map').contentWindow.postMessage({source:'SCAD_VEN_PANEL_MAP',type:'POSITION',token:mapNonce,payload:p},'*');
}
function locateDelivery(){
  if(busy)return;const nonce=mapNonce;
  if(!navigator.geolocation){checkoutStatus('Geolocalización no disponible. Selecciona el punto en el mapa.');return;}
  navigator.geolocation.getCurrentPosition(p=>{if(mapNonce===nonce&&!busy)setPoint({latitud:p.coords.latitude,longitud:p.coords.longitude},true)},()=>{if(mapNonce===nonce)checkoutStatus('No se obtuvo ubicación. Selecciona el punto en el mapa.')},{enableHighAccuracy:true,timeout:12000});
}
function selection(){
  const modalidad=$('#delivery-mode').value,fecha=$('#delivery-date').value,s={modalidad,fecha};
  if(!modalidad||!fecha)throw Error('Selecciona modalidad y fecha.');
  if(['RECOLECCION','SERVICIO_PRESENCIAL'].includes(modalidad)){s.lugarId=$('#delivery-place').value;if(!s.lugarId)throw Error('Selecciona el establecimiento.');}
  if(['ENTREGA','SERVICIO_DOMICILIO'].includes(modalidad)){
    const a=$('#delivery-address').value.trim(),lat=$('#delivery-lat').value,lon=$('#delivery-lng').value;
    if(!a||lat===''||lon===''||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||Math.abs(Number(lat))>90||Math.abs(Number(lon))>180)throw Error('Indica el domicilio y la ubicación en el mapa.');
    s.ubicacion={direccion:a,latitud:Number(lat),longitud:Number(lon)};
  }
  return s;
}
function lockDelivery(locked){for(const n of document.querySelectorAll('#modal input,#modal select,#modal button'))n.disabled=locked||n.dataset?.limit==='1';}
async function querySlots(){
  if(busy||!checkout)return;
  let s;try{s=selection();}catch(e){checkoutStatus(e.message);return;}
  invalidateSlots();busy=true;lockDelivery(true);checkoutStatus('Consultando disponibilidad…');
  try{const r=await api('venDisponibilidad',{codigoEO:eo,lineas:checkoutLines(),entrega:s},true);
    checkout.slots=r.franjas;checkout.selection=s;
    $('#delivery-slots').innerHTML=r.franjas.length?'<label>Hora disponible<select id="delivery-hour" onchange="requestId=null;showQuote()"><option value="">Selecciona</option>'+r.franjas.map(f=>'<option value="'+esc(f.hora)+'">'+esc(f.hora)+'</option>').join('')+'</select></label><div id="delivery-quote"></div>':'<p class="note">No hay horarios disponibles para esa fecha y lugar. Prueba otra opción.</p>';
    checkoutStatus('');
  }catch(e){checkoutStatus(e.message);}
  finally{busy=false;lockDelivery(false);}
}
function showQuote(){
  const f=checkout.slots.find(x=>x.hora===$('#delivery-hour').value);
  $('#delivery-quote').innerHTML=f?'<div class="line"><span>Entrega</span><b>'+money(f.entrega.tarifaCentavos)+'</b></div><div class="line"><strong>Total</strong><b>'+money(f.totalCentavos)+'</b></div><p class="delivery-helper">'+(f.entrega.requiereConfirmacion?'La EO debe confirmar la entrega.':'Confirmación por disponibilidad de agenda.')+' Aún no se realiza ningún cargo.</p><button onclick="reserveSlot()">Reservar horario</button>':'';
}
async function reserveSlot(){
  if(!requireUSU()||busy||!checkout)return;
  const f=checkout.slots.find(x=>x.hora===$('#delivery-hour').value);
  if(!f)return;busy=true;lockDelivery(true);checkoutStatus('Reservando horario…');
  try{
    requestId=requestId||crypto.randomUUID();
    hold=await api('venReservarEntrega',{codigoEO:eo,requestId,lineas:checkoutLines(),entrega:{...checkout.selection,hora:f.hora}},true);
    sessionStorage.setItem('scad_ven_hold',JSON.stringify({eo,cliente:identity.codigoCliente,requestId,reservaId:hold.reservaId,origen:checkoutKind==='buy'?'comprar':'carrito',...(checkoutKind==='buy'?{linea:buyItem,carrito:cart}:{})}));
    renderHold();
  }catch(e){checkoutStatus(e.message);if(e.status&&e.status<500&&e.code!=='REINTENTAR'){requestId=null;checkout.slots=[];$('#delivery-slots').innerHTML='';}}
  finally{busy=false;lockDelivery(false);}
}
async function recoverHold(){
  if(busy||!hold)return;busy=true;
  $('#modal').innerHTML='<p class="note">Recuperando reserva…</p>';
  if(!$('#modal').open)$('#modal').showModal();
  try{
    const v=await api('venReservaEstado',{codigoEO:eo,requestId,reservaId:hold.reservaId},true);
    if(v.pedido){finishOrder(v.pedido);return;}
    hold=v;renderHold();
  }catch(e){
    if(['RESERVA_VENCIDA','RESERVA','NO_AUTORIZADO','EO_MISMATCH'].includes(e.code)){hold=null;requestId=null;sessionStorage.removeItem('scad_ven_hold');}
    $('#modal').innerHTML='<p class="error">'+esc(e.message)+'</p><div class="actions"><button class="secondary" onclick="closeCart()">Cerrar</button><button onclick="retryCheckout()">Reintentar</button></div>';
  }finally{busy=false;}
}
function retryCheckout(){return hold?showCart():resumeCheckout();}
function renderHold(){
  checkoutOpen=true;mapNonce='';if(mapListener){window.removeEventListener('message',mapListener);mapListener=null;}
  $('#modal').innerHTML='<div class="row"><h2>'+ (checkoutKind==='buy'?'Confirmar compra':'Confirmar pedido') +'</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(checkoutKind==='buy'&&buyProduct(buyItem)?'<p class="delivery-summary"><b>'+esc(buyProduct(buyItem).titulo)+'</b> · '+esc(buyItem.cantidad)+' unidad(es)</p>':'')+deliverySummary(hold.entrega)+'<div class="line"><span>Subtotal</span><b>'+money(hold.subtotalCentavos)+'</b></div><div class="line"><span>Entrega</span><b>'+money(hold.entrega.tarifaCentavos)+'</b></div><div class="line"><strong>Total</strong><b>'+money(hold.totalCentavos)+'</b></div><p class="note">'+(hold.comprometida?'Horario comprometido. Reintenta registrar el pedido.':'Horario retenido hasta '+esc(fmtTime(hold.expiraUtc,hold.entrega.zonaHoraria))+' (hora de la EO).')+' '+(hold.entrega.requiereConfirmacion?'La EO debe confirmar la entrega.':'Al enviar el pedido se compromete este horario.')+' Sin cobro ni reserva de inventario.</p><p id="checkout-status" role="status"></p><div class="actions">'+(!hold.comprometida?'<button class="secondary" onclick="releaseSlot()">Cambiar entrega</button>':'')+'<button onclick="submitOrder()">Solicitar pedido</button></div>';
  if(!$('#modal').open)$('#modal').showModal();
}
async function releaseSlot(){
  if(busy||!hold)return;busy=true;lockDelivery(true);
  try{await api('venLiberarEntrega',{codigoEO:eo,reservaId:hold.reservaId},true);hold=null;requestId=null;sessionStorage.removeItem('scad_ven_hold');}
  catch(e){checkoutStatus(e.message);}
  finally{busy=false;lockDelivery(false);if(!hold)await resumeCheckout();}
}
function finishOrder(o){
  if(checkoutKind!=='buy')cart={};
  hold=null;buyItem=null;checkoutKind='cart';checkout=null;requestId=null;checkoutOpen=false;clearDeliveryMap();
  sessionStorage.removeItem('scad_ven_hold');count();$('#modal').close();go('pedidos');if(o?.folio)toast('Solicitud '+o.folio+' registrada.');
}
async function submitOrder(){
  if(!requireUSU()||busy||!hold)return;busy=true;lockDelivery(true);
  try{const o=await api('venCrearPedido',{codigoEO:eo,requestId,reservaId:hold.reservaId},true);finishOrder(o);}
  catch(e){checkoutStatus(e.message);if(!e.status||e.status>=500){hold.recovered=true;}}
  finally{busy=false;lockDelivery(false);}
}
async function orders(){if(!canOperate()){$('#app').innerHTML='<h1>Mis pedidos</h1><div class="empty">Inicia sesión o regístrate mediante SYS para continuar.</div><button style="margin-top:12px" onclick="login()">Ingresar / registrarme</button>';return;}$('#app').innerHTML='<p class="note">Consultando pedidos…</p>';try{const os=await api('venPedidos',null,true);if(page!=='pedidos')return;$('#app').innerHTML='<h1>Mis pedidos</h1>'+(os.length?os.map(o=>'<section class="panel"><div class="row"><b>'+esc(o.folio)+'</b><span class="badge">'+esc(o.estado)+'</span></div>'+o.lineas.map(l=>'<div class="line"><span>'+l.cantidad+' × '+esc(l.titulo)+'</span><b>'+money(l.importeCentavos)+'</b></div>').join('')+'<p style="margin-top:13px"><b>Total: '+money(o.totalCentavos)+'</b> · '+esc(modalidades[o.modalidad]||o.modalidad)+'</p>'+deliverySummary(o.entrega)+(o.estadoEntrega?'<p class="badge">'+esc(o.estadoEntrega)+'</p>':'')+'</section>').join(''):'<div class="empty">Sin pedidos registrados.</div>')+'<section class="panel"><h2>Compras directas</h2><div id="buyerHistory"></div><button id="buyerHistoryMore" hidden onclick="loadBuyerHistory(false)">Ver anteriores</button></section>';await loadBuyerHistory(true)}catch(e){error(e)}}
function account(){
 const code=canOperate()&&commercialCode(identity.codigoComercial)?identity.codigoComercial:'';
 $('#app').innerHTML='<h1>Mi cuenta</h1>'+(canOperate()?'<section class="panel"><h2>'+esc(identity.nombre||'Cliente')+'</h2><p>'+esc(identity.nombreEO)+'</p>'+(code?'<p class="buyer-account-code">'+esc(code)+'</p><button onclick="showMyQR(this)" type="button" aria-haspopup="dialog">Mostrar QR de comprador</button>':'<p class="delivery-helper">Código comercial no disponible.</p>')+'</section>':'<div class="empty">Utiliza tu cuenta SCaD para registrarte como USU de un comercio.</div><button style="margin-top:13px" onclick="login()">Ingresar / registrarme</button>')+'<div class="note" style="margin-top:14px">Los beneficios de tus compras directas se consultan en Mis pedidos. El canje de recompensas aún no está habilitado.</div>';
}

$('#modal').oncancel=e=>{e.preventDefault();closeCart();};
// Venta directa: toda autorización y precios se validan de nuevo en el servidor.
const canSell=()=>canOperate()&&identity.puedeVender===true;
const manualMethods={EFECTIVO:'Efectivo',TRANSFERENCIA:'Transferencia bancaria',TARJETA_EXTERNA:'Tarjeta / terminal externa',MERCADO_PAGO_EXTERNO:'Mercado Pago externo'};
const pdvRequest=(operacion,fields={})=>api('venVentaDirecta',{operacion,codigoEO:eo,...fields},true);
const directPoint=()=>direct?.puntos?.[0];
const directQty=id=>direct?.stock?.find(x=>x.pdvId===directPoint()?.id&&x.articuloId===id)?.cantidad||0;
const directItems=()=>direct?.productos?.filter(p=>p.activo&&(p.tipo==='SERVICIO'||directQty(p.id)>0))||[];
const directTotal=()=>directCart.reduce((n,l)=>n+l.cantidad*l.unitario,0);
const saleLines=v=>(v.lineas||[]).map(l=>'<div class="line"><span>'+esc(l.cantidad)+' × '+esc(l.titulo)+'</span><b>'+money(l.importeCentavos)+'</b></div>').join('');
function saleRecord(v,buyer=false){return '<article class="sale-record"><div class="row"><b>'+esc(v.folio)+'</b><span class="badge">'+esc(v.estado)+'</span></div><small>'+esc(new Date(v.fecha).toLocaleString('es-MX'))+' · '+esc(manualMethods[v.medio]||v.medio)+(buyer?'':' · '+(v.modo==='GENERAL'?'Público general':'Comprador registrado'))+'</small>'+saleLines(v)+'<p><b>'+money(v.totalCentavos)+'</b>'+(v.modo==='REGISTRADO'?' · '+esc(v.fidelidad?.puntos||0)+' puntos registrados':'')+'</p>'+((v.fidelidad?.avances||[]).length?'<small>'+esc(v.fidelidad.avances.reduce((n,a)=>n+a.unidades,0))+' unidades participantes en recompensas</small>':'')+'</article>';}
async function loadBuyerHistory(reset){
 if(!canOperate()||!identity.codigoCliente||page!=='pedidos'||!$('#buyerHistory'))return;
 if(reset){buyerHistoryCursor=null;$('#buyerHistory').textContent='Consultando compras directas…';}
 try{const r=await pdvRequest('misCompras',{cursor:buyerHistoryCursor});if(page!=='pedidos')return;if(reset)$('#buyerHistory').innerHTML='';$('#buyerHistory').innerHTML+=r.ventas.map(v=>saleRecord(v,true)).join('')||'<p class="note">No hay compras directas en este tramo del historial.</p>';buyerHistoryCursor=r.siguiente;$('#buyerHistoryMore').hidden=!buyerHistoryCursor;}
 catch(e){if(page==='pedidos')$('#buyerHistory').textContent=e.message;}
}
// Credencial permanente recibida del contexto SYS verificado, no se calcula en cliente.
const commercialCode=value=>typeof value==='string'&&/^[0-9]{3,22}-[0-9]{4,22}-[A-Z]{3}$/.test(value);
const legacyQR=value=>typeof value==='string'&&/^V1[.]([A-F0-9]{10})[.]([0-9a-z]{5,8})[.]([A-Za-z0-9_-]{16})$/.test(value);
function closeBuyerQR(focus=true){
 const d=$('#buyerQRModal');qrOwner='';
 if(d.open)d.close();d.innerHTML='';
 const target=qrFocus;qrFocus=null;if(focus)target?.focus?.();
}
const buyerQRDialog=$('#buyerQRModal');
buyerQRDialog.oncancel=e=>{e.preventDefault();closeBuyerQR();};
buyerQRDialog.onclose=()=>{if(!buyerQRDialog.open&&qrOwner)closeBuyerQR();};
buyerQRDialog.onclick=e=>{
 if(e.target!==buyerQRDialog)return;
 const r=buyerQRDialog.getBoundingClientRect();
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeBuyerQR();
};
function showMyQR(trigger){
 if(!canOperate()||!commercialCode(identity.codigoComercial))return;
 cancelBuyerQRScan();const d=buyerQRDialog;qrOwner=identity.codigoComercial;
 if(!d.open)qrFocus=trigger||$('#identityQR');
 const matrix=qrMatrix(qrOwner);const path=matrix.flatMap((row,y)=>row.map((v,x)=>v?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
 d.innerHTML='<div class="row"><h2 id="buyerQRTitle">Mi QR</h2><button class="secondary" type="button" onclick="closeBuyerQR()" aria-label="Cerrar QR">Cerrar</button></div><div id="buyerQR" class="qr-identity"><svg role="img" aria-label="QR de identificación del comprador" viewBox="0 0 37 37" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges"><rect width="37" height="37" fill="white"/><path d="'+path+'" fill="black"/></svg><strong class="buyer-commercial-code">'+esc(qrOwner)+'</strong><p>Muéstralo al PDV o comparte tu código.</p></div>';
 if(!d.open)d.showModal();
}
// QR Model 2, versión 3-L, modo byte ASCII, máscara 0. 55 datos, 15 Reed–Solomon.
function qrMatrix(value){
 if(!/^[\x20-\x7E]{1,53}$/.test(value))throw Error('Código QR no válido.');
 const bits=[],put=(n,k)=>{for(let i=k-1;i>=0;i--)bits.push((n>>>i)&1);};
 put(4,4);put(value.length,8);for(const c of value)put(c.charCodeAt(0),8);put(0,Math.min(4,440-bits.length));while(bits.length%8)bits.push(0);
 const words=[];for(let i=0;i<bits.length;i+=8)words.push(bits.slice(i,i+8).reduce((n,b)=>n*2+b,0));for(let i=0;words.length<55;i++)words.push(i%2?17:236);
 const mul=(a,b)=>{let c=0;for(let i=0;i<8;i++){if(b&1)c^=a;b>>>=1;a=(a<<1)^((a&128)?285:0);}return c;};
 let gen=[1],root=1;for(let i=0;i<15;i++){const next=Array(gen.length+1).fill(0);gen.forEach((g,j)=>{next[j]^=g;next[j+1]^=mul(g,root);});gen=next;root=mul(root,2);}
 const ecc=Array(15).fill(0);for(const v of words){const k=v^ecc.shift();ecc.push(0);for(let i=0;i<15;i++)ecc[i]^=mul(gen[i+1],k);}
 const data=words.concat(ecc),size=29,m=Array.from({length:size},()=>Array(size).fill(false)),f=m.map(r=>r.slice());
 const set=(x,y,v)=>{if(x>=0&&y>=0&&x<size&&y<size){m[y][x]=!!v;f[y][x]=true;}};
 for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
 for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])for(let y=-4;y<=4;y++)for(let x=-4;x<=4;x++){const d=Math.max(Math.abs(x),Math.abs(y));set(cx+x,cy+y,d!==2&&d!==4);}
 for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)set(22+x,22+y,Math.max(Math.abs(x),Math.abs(y))!==1);
 const format=0x77C4,bit=i=>(format>>>i)&1;
 for(let i=0;i<=5;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));for(let i=0;i<8;i++)set(size-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,size-15+i,bit(i));set(8,size-8,true);
 let k=0;for(let right=size-1;right>=1;right-=2){if(right===6)right=5;for(let z=0;z<size;z++){const y=((right+1)&2)===0?size-1-z:z;for(let j=0;j<2;j++){const x=right-j;if(!f[y][x]){const v=k<data.length*8?((data[k>>>3]>>>(7-(k&7)))&1):0;m[y][x]=!!(v^((x+y)%2===0));k++;}}}}
 return m;
}
function stopQRScanner(){
 scanGeneration++;clearTimeout(scanTimer);scanTimer=null;
 if(scanStream){for(const track of scanStream.getTracks())track.stop();scanStream=null;}
 const video=$('#scanVideo'),cancel=$('#scanCancel');
 if(video){video.srcObject=null;video.hidden=true;}if(cancel)cancel.hidden=true;
}
function cancelBuyerQRScan(){
 const active=!!scanStream||($('#scanCancel')&&!$('#scanCancel').hidden);
 stopQRScanner();if(active&&page==='venta'&&!directBuyer&&$('#buyerVerified'))$('#buyerVerified').textContent='Solicita al comprador su QR o introduce su código manual.';
}
function resetDirectUI(){stopQRScanner();directContextSequence++;directHistorySequence++;directView='venta';directHistoryBusy=false;directHistoryCursor=null;directBuyerMsg='';directCode='';}
const atDirectSale=()=>canSell()&&page==='venta'&&directView==='venta';
const modeAllowed=(mode,p=directPoint())=>!!p&&(mode==='GENERAL'?p.ventaGeneral!==false:mode==='REGISTRADO'?p.ventaRegistrado!==false:false);
const buyerReady=()=>modeAllowed(directMode)&&(directMode==='GENERAL'||!!directBuyer);
// Mismo motor jsQR 1.4.0 y lectura de fotogramas canvas de SCaD RESIDENCIAL.
// Copia local versionada, se carga sólo al escanear; nunca se envían imágenes.
function loadQRDecoder(){
 if(typeof window.jsQR==='function')return Promise.resolve(window.jsQR);
 if(decoderPromise)return decoderPromise;
 decoderPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='vendor/jsQR-1.4.0.js';script.async=true;
  let complete=false;
  const finish=()=>{if(complete)return;complete=true;clearTimeout(timer);if(typeof window.jsQR==='function')resolve(window.jsQR);else{script.remove();reject(Error('El lector QR no pudo cargarse.'));}};
  const timer=setTimeout(finish,12000);script.onload=finish;script.onerror=finish;document.head.appendChild(script);
 }).catch(e=>{decoderPromise=null;throw e;});
 return decoderPromise;
}
async function scanBuyerQR(){
 stopQRScanner();
 if(!atDirectSale()||directMode!=='REGISTRADO'||!modeAllowed(directMode)||directBusy||directPending)return;
 directBuyer=null;directCode='';directBuyerMsg='';renderDirect();
 const current=scanGeneration,valid=()=>current===scanGeneration&&atDirectSale()&&directMode==='REGISTRADO';
 if(typeof navigator==='undefined'||!navigator.mediaDevices?.getUserMedia){directBuyerMsg='Cámara no disponible. Usa el código manual del comprador.';renderDirect();return;}
 const cancel=$('#scanCancel'),status=$('#buyerVerified');cancel.hidden=false;status.textContent='Preparando lector QR…';
 try{
  const decode=await loadQRDecoder();if(!valid())return;
  status.textContent='Solicitando cámara…';
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
  if(!valid()){stream.getTracks().forEach(t=>t.stop());return;}
  scanStream=stream;const video=$('#scanVideo');video.playsInline=true;video.muted=true;video.hidden=false;video.srcObject=stream;await video.play();if(!valid())return;
  status.textContent='Coloca el QR del comprador frente a la cámara.';
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('Lector no disponible.');
  const read=()=>{
   if(!valid()||!scanStream)return;
   try{
    if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
     canvas.width=Math.min(video.videoWidth,640);canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth);
     ctx.drawImage(video,0,0,canvas.width,canvas.height);
     const d=ctx.getImageData(0,0,canvas.width,canvas.height),r=decode(d.data,d.width,d.height),raw=r?.data?.trim()||'';
     if(raw){
      // El nuevo código se comparte en formato humano; los anteriores sólo durante transición.
      const code=legacyQR(raw)?raw:raw.toUpperCase();
      if(commercialCode(code)||legacyQR(code)){stopQRScanner();void verifyDirectBuyer(code);return;}
      status.textContent='QR no reconocido. Utiliza Mi QR del comprador.';
     }
    }
    scanTimer=setTimeout(read,180);
   }catch{if(valid()){stopQRScanner();directBuyerMsg='No fue posible leer el QR. Usa el código manual del comprador.';renderDirect();}}
  };read();
 }catch(e){if(valid()){stopQRScanner();directBuyerMsg=e.name==='NotAllowedError'?'Permiso de cámara denegado. Revisa los permisos de Safari o usa el código manual.':'Cámara o lector QR no disponible. Usa el código manual del comprador.';renderDirect();}}
}
function changeDirectView(view){
 if(!canSell()||page!=='venta'||directBusy||!['venta','stock','history'].includes(view))return;
 stopQRScanner();directContextSequence++;directHistorySequence++;directHistoryBusy=false;directView=view;
 if(view==='stock'||!direct)return loadDirect();
 renderDirect();if(view==='history')return loadDirectHistory(true);
}
async function loadDirect(){
 if(!canSell()||page!=='venta'||directBusy)return;
 stopQRScanner();const epoch=sessionEpoch,sequence=++directContextSequence;directHistorySequence++;directHistoryBusy=false;
 $('#app').innerHTML=directHeading()+'<p class="note">Consultando tu punto de venta…</p>';
 try{
  const r=await pdvRequest('inicio');if(page!=='venta'||epoch!==sessionEpoch||sequence!==directContextSequence||!canSell())return;
  direct=r;
  if(!modeAllowed(directMode)){directMode='';directBuyer=null;directCode='';directBuyerMsg='';}
  try{const p=JSON.parse(storageGet(temporary(),'scad_ven_pdv_pending')||'null');if(p?.eo===eo&&p.pdvId===directPoint()?.id&&p.body?.requestId)directPending=p.body;}catch{}
  renderDirect();if(directView==='history')return loadDirectHistory(true);
 }catch(e){if(page==='venta'&&epoch===sessionEpoch&&sequence===directContextSequence){if(e.code==='PDV_REQUIRED'){await refreshContext().catch(()=>{});if(!canSell())return;}$('#app').innerHTML=directHeading()+'<div class="error">'+esc(e.message)+'</div><button onclick="loadDirect()">Reintentar</button>';}}
}
function directHeading(){
 return '<div class="row pdv-heading"><div><h1>PDV</h1>'+(directPoint()?'<p>'+esc(directPoint().nombre)+'</p>':'')+'</div><button class="secondary" onclick="loadDirect()" '+(directBusy?'disabled':'')+'>Actualizar</button></div><div class="pdv-tabs" role="group" aria-label="Operaciones del punto de venta">'+[['venta','Nueva venta'],['stock','Existencias'],['history','Mis ventas']].map(([id,label])=>'<button type="button" class="'+(directView===id?'sel':'')+'" aria-pressed="'+(directView===id)+'" data-view="'+id+'" onclick="changeDirectView(this.dataset.view)" '+(directBusy?'disabled':'')+'>'+label+'</button>').join('')+'</div>';
}
function renderDirectStock(){
 const p=directPoint();if(!direct.iniciado||!p?.activo)return '<div class="note">La EO debe inicializar el inventario y asignar existencias a tu PDV.</div>';
 const products=(direct.productos||[]).filter(x=>x.tipo==='PRODUCTO'&&x.activo);
 return '<section class="panel pdv-panel"><h2>Existencias de mi PDV</h2>'+(products.length?'<div class="pdv-stock-list">'+products.map(x=>'<div class="line"><span>'+esc(x.titulo)+'</span><b class="badge">'+directQty(x.id)+' unidades</b></div>').join('')+'</div>':'<p class="empty">No hay productos activos.</p>')+'</section>';
}
function renderDirect(){
 stopQRScanner();if(!canSell()||page!=='venta')return;
 const p=directPoint(),heading=directHeading();
 if(!direct){$('#app').innerHTML=heading+'<button onclick="loadDirect()">Consultar PDV</button>';return;}
 const pending=directPending?'<section class="panel pdv-panel"><h2>Confirmación pendiente</h2><p>Verifica la misma solicitud para evitar registrar dos veces el pago.</p><button onclick="sendDirectSale()" '+(directBusy?'disabled':'')+'>Verificar / reintentar venta</button><p role="status">'+esc(directMsg)+'</p></section>':'';
 if(directView!=='venta'){
  const notice=directPending?'<p class="note">Hay una venta pendiente. Resuélvela en Nueva venta antes de registrar otra.</p>':'';
  $('#app').innerHTML=heading+notice+(directView==='stock'?renderDirectStock():'<section class="panel pdv-panel"><h2>Mis ventas</h2><div id="pdvHistory"></div><button id="pdvHistoryMore" class="secondary" hidden onclick="loadDirectHistory(false)">Ver anteriores</button></section>');return;
 }
 if(directPending){$('#app').innerHTML=heading+pending;return;}
 const receipt=directReceipt?'<section class="panel pdv-panel"><h2>Venta registrada</h2>'+saleRecord(directReceipt)+'<button onclick="newDirectSale()">Nueva venta</button></section>':'';
 if(directReceipt){$('#app').innerHTML=heading+receipt;return;}
 if(!direct.iniciado||!p?.activo){$('#app').innerHTML=heading+'<div class="note">El administrador debe inicializar y asignar inventario a tu PDV.</div>';return;}
 if(!modeAllowed('GENERAL',p)&&!modeAllowed('REGISTRADO',p)){$('#app').innerHTML=heading+'<div class="note">La EO no habilitó tipos de venta para este PDV.</div>';return;}
 const methods=direct.mediosPagoDirecto||[],opts=directItems(),locked=directBusy?'disabled':'',ready=buyerReady();
 const buyer='<section class="panel pdv-panel"><h2>Comprador</h2><div class="pdv-buyer-options"><button type="button" onclick="setDirectMode(&quot;REGISTRADO&quot;)" aria-pressed="'+(directMode==='REGISTRADO')+'" class="'+(directMode==='REGISTRADO'?'':'secondary')+'" '+(!modeAllowed('REGISTRADO',p)||directBusy?'disabled':'')+'>Comprador registrado</button><button type="button" onclick="setDirectMode(&quot;GENERAL&quot;)" aria-pressed="'+(directMode==='GENERAL')+'" class="'+(directMode==='GENERAL'?'':'secondary')+'" '+(!modeAllowed('GENERAL',p)||directBusy?'disabled':'')+'>Público general</button></div>'+
 (directMode==='REGISTRADO'?'<div class="direct-buyer"><button class="secondary" type="button" onclick="scanBuyerQR()" '+locked+'>Escanear QR</button><input id="buyerCode" placeholder="021-0234-AKJ" aria-label="Código del comprador" autocomplete="off" value="'+esc(directCode)+'" oninput="invalidateDirectBuyer(this.value)" '+locked+'><button class="secondary" type="button" onclick="verifyDirectBuyer($(&quot;#buyerCode&quot;).value)" '+locked+'>Verificar</button></div><video id="scanVideo" muted playsinline hidden></video><button id="scanCancel" class="secondary" type="button" onclick="cancelBuyerQRScan()" hidden>Cerrar cámara</button><p id="buyerVerified" role="status">'+esc(directBuyer?('Identificado: '+directBuyer.nombre):directBuyerMsg||'Solicita al comprador su QR desde Mi QR.')+'</p>':directMode==='GENERAL'?'<small>Sin historial personal ni beneficios de fidelidad.</small>':'')+'</section>';
 const items='<section class="panel pdv-panel"><h2>Productos y servicios</h2><form class="direct-add" onsubmit="addDirectLine(event)"><select id="directItem" required aria-label="Artículo" '+(!ready||directBusy?'disabled':'')+'><option value="">Selecciona un artículo</option>'+opts.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.titulo)+' · '+money(x.precioCentavos)+(x.tipo==='PRODUCTO'?' · '+directQty(x.id)+' disp.':'')+'</option>').join('')+'</select><input id="directCount" type="number" min="1" max="100" value="1" required aria-label="Cantidad" '+(!ready||directBusy?'disabled':'')+'><button id="directAdd" '+(!opts.length||!ready||directBusy?'disabled':'')+'>Agregar</button></form>'+
 (directCart.length?directCart.map(l=>'<div class="line"><span>'+esc(l.cantidad)+' × '+esc(l.titulo)+'</span><b>'+money(l.unitario*l.cantidad)+'</b><button class="secondary" type="button" data-item="'+esc(l.id)+'" onclick="removeDirectLine(this.dataset.item)" '+locked+'>Quitar</button></div>').join(''):'')+'<h2>Total: '+money(directTotal())+'</h2></section>';
 const pay='<section class="panel pdv-panel"><h2>Pago recibido</h2>'+(methods.length?'<form onsubmit="confirmDirectSale(event)"><label>Medio de pago<select id="directMethod" required '+(!ready||!directCart.length||directBusy?'disabled':'')+'><option value="">Seleccionar</option>'+methods.map(x=>'<option value="'+esc(x)+'">'+esc(manualMethods[x]||x)+'</option>').join('')+'</select></label><label class="direct-check"><input type="checkbox" id="directPaid" required '+(!ready||!directCart.length||directBusy?'disabled':'')+'> Confirmo haber recibido el pago completo.</label><button id="directSubmit" '+(!ready||!directCart.length||directBusy?'disabled':'')+'>Registrar venta</button></form>':'<div class="note">La EO debe habilitar medios de pago recibidos en el panel.</div>')+'<p role="status">'+esc(directMsg)+'</p></section>';
 $('#app').innerHTML=heading+buyer+'<div class="pdv-sale-grid">'+items+pay+'</div>';
}
function newDirectSale(){
 if(!atDirectSale()||directBusy||directPending)return;
 directReceipt=null;directCart=[];directBuyer=null;directCode='';directMode='';directMsg='';directBuyerMsg='';renderDirect();
}
function setDirectMode(mode){
 if(!atDirectSale()||directBusy||directPending||!modeAllowed(mode)||directReceipt||mode===directMode)return;
 directMode=mode;directBuyer=null;directCode='';directBuyerMsg='';directMsg='';renderDirect();
}
function invalidateDirectBuyer(value){
 stopQRScanner();directBuyer=null;directCode=value.startsWith('V1.')?'':value;directBuyerMsg='Identifica al comprador';$('#buyerVerified').textContent=directBuyerMsg;
 for(const id of ['directItem','directCount','directAdd','directMethod','directPaid','directSubmit']){const el=$('#'+id);if(el){el.disabled=true;if(id==='directPaid')el.checked=false;}}
}
async function verifyDirectBuyer(code){
 if(!atDirectSale()||directMode!=='REGISTRADO'||!modeAllowed(directMode)||directBusy||directPending||!code.trim())return;
 stopQRScanner();const epoch=sessionEpoch;directBusy=true;directBuyerMsg='Verificando comprador…';directBuyer=null;
 // Los QR temporales no se conservan en el campo manual.
 code=code.trim();if(!legacyQR(code))code=code.toUpperCase();
 directCode=legacyQR(code)?'':code;renderDirect();
 try{const r=await pdvRequest('identificar',{codigoCliente:code.trim()});if(epoch===sessionEpoch&&atDirectSale()){directBuyer=r;directCode=r.codigoComercial||r.codigoCliente;directBuyerMsg='';}}
 catch(e){if(epoch===sessionEpoch)directBuyerMsg=e.message;}
 finally{if(epoch===sessionEpoch){directBusy=false;if(atDirectSale())renderDirect();}}
}
function addDirectLine(e){e.preventDefault();if(!atDirectSale()||!buyerReady()||directBusy||directPending||directReceipt)return;const id=$('#directItem').value,n=Number($('#directCount').value),p=directItems().find(x=>x.id===id),old=directCart.find(x=>x.id===id),total=n+(old?.cantidad||0);if(!p||!Number.isSafeInteger(n)||n<1||total>100||p.tipo==='PRODUCTO'&&total>directQty(id)){directMsg='Cantidad no disponible.';renderDirect();return;}if(old)old.cantidad=total;else directCart.push({id,titulo:p.titulo,cantidad:n,unitario:p.precioCentavos});directMsg='';renderDirect();}
function removeDirectLine(id){if(!atDirectSale()||directBusy||directPending||directReceipt)return;directCart=directCart.filter(x=>x.id!==id);renderDirect();}
function confirmDirectSale(e){
 e.preventDefault();if(!atDirectSale()||directBusy||directPending||directReceipt||!directCart.length||!modeAllowed(directMode))return;
 if(!buyerReady()){directBuyerMsg='Identifica al comprador antes de registrar el pago.';renderDirect();return;}
 const medio=$('#directMethod').value;if(!direct.mediosPagoDirecto.includes(medio)||!$('#directPaid').checked){directMsg='Selecciona el medio y confirma la recepción del pago.';renderDirect();return;}
 directPending={requestId:crypto.randomUUID(),modo:directMode,codigoCliente:directMode==='REGISTRADO'?directBuyer.codigoCliente:'',medio,confirmado:true,lineas:directCart.map(({id,cantidad})=>({id,cantidad})),totalEsperado:directTotal()};
 storageSet(temporary(),'scad_ven_pdv_pending',JSON.stringify({eo,pdvId:directPoint().id,body:directPending}));return sendDirectSale();
}
async function sendDirectSale(){
 if(!atDirectSale()||!directPending||directBusy)return;
 directBusy=true;directMsg='Registrando…';renderDirect();
 const epoch=sessionEpoch;
 try{const r=await pdvRequest('venta',directPending);if(epoch!==sessionEpoch)return;directReceipt=r.venta;direct=r.contexto;directPending=null;storageRemove(temporary(),'scad_ven_pdv_pending');directCart=[];directBuyer=null;directCode='';directMode='';directBuyerMsg='';directMsg='Venta confirmada.';}
 catch(e){if(epoch!==sessionEpoch)return;directMsg=e.message;if(e.status&&e.status<500&&e.code!=='REINTENTAR'&&e.code!=='AUTH_REQUIRED'&&e.code!=='PDV_REQUIRED'&&e.code!=='SOLICITUD'){directPending=null;storageRemove(temporary(),'scad_ven_pdv_pending');}if(e.code==='PDV_REQUIRED')await refreshContext().catch(()=>{});}
 finally{if(epoch===sessionEpoch){directBusy=false;if(page==='venta')renderDirect();}}
}
async function loadDirectHistory(reset){
 if(!canSell()||page!=='venta'||directView!=='history'||directHistoryBusy)return;
 if(reset){directHistoryCursor=null;$('#pdvHistory').textContent='Consultando ventas…';}
 const epoch=sessionEpoch,sequence=++directHistorySequence;directHistoryBusy=true;$('#pdvHistoryMore').disabled=true;
 const valid=()=>canSell()&&page==='venta'&&directView==='history'&&epoch===sessionEpoch&&sequence===directHistorySequence;
 try{const r=await pdvRequest('historial',{cursor:directHistoryCursor});if(!valid())return;if(reset)$('#pdvHistory').innerHTML='';$('#pdvHistory').innerHTML+=r.ventas.map(v=>saleRecord(v)).join('')||'<p class="note">Sin ventas en este tramo del historial.</p>';directHistoryCursor=r.siguiente;$('#pdvHistoryMore').hidden=!directHistoryCursor;}
 catch(e){if(valid())$('#pdvHistory').textContent=e.message;}
 finally{if(valid()){directHistoryBusy=false;$('#pdvHistoryMore').disabled=false;}}
}

boot();


