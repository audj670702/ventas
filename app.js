// SCaD VENTAS · PWA cliente · v0.1.6-dev · sesión persistente SYS e identidad
'use strict';
const BASE='https://www.scad.mx/_functions/',APP='VEN',$=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100);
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
  for(const k of ['scad_ven_pending_cart','scad_ven_pending_favorite','scad_ven_hold','scad_ven_renew_redirect'])storageRemove(temporary(),k);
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
  const previous=token;sessionEpoch++;token='';identity=null;sessionExp=0;authenticatedAt=0;favoritos.clear();favoritosBusy.clear();vistaFavoritos=false;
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
  if(!logout&&cartCount())storageSet(temporary(),'scad_ven_pending_cart',JSON.stringify({eo,cart}));
  else storageRemove(temporary(),'scad_ven_pending_cart');
  const ret=new URL(location.origin+'/');ret.searchParams.set('eo',eo);
  const u=new URL('https://www.scad.mx/sys-autenticacion');u.searchParams.set('app',APP);u.searchParams.set('returnUrl',ret.href);
  if(logout){
    resetIdentity({remove:true,all:true});
    for(const k of ['scad_ven_pending_favorite','scad_ven_hold','scad_ven_renew_redirect'])storageRemove(temporary(),k);
    cart={};hold=null;requestId=null;count();closeCart();render();
    u.searchParams.set('logout','1');
  }
  location.assign(u.href);
}
$('#identity').onclick=toggleIdentityMenu;
$('#identityAccount').onclick=()=>{closeIdentityMenu();go('cuenta')};
$('#identityLogout').onclick=()=>login(true);
document.addEventListener?.('click',e=>{if(!$('#identityMenu').hidden&&!$('#identityWrap').contains(e.target))closeIdentityMenu();});
document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&!$('#identityMenu').hidden){e.preventDefault();closeIdentityMenu(true);}});
window.addEventListener('storage',e=>{
  if(e.key!==SESSION_KEY&&e.key!==null)return;
  // La cuenta se comparte entre pestañas del mismo origen. Nunca conservar identidad anterior.
  resetIdentity();storageRemove(temporary(),LEGACY_KEY);
  if(!e.newValue)for(const k of ['scad_ven_pending_cart','scad_ven_pending_favorite','scad_ven_hold','scad_ven_renew_redirect'])storageRemove(temporary(),k);
  location.reload?.();
});
document.addEventListener?.('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&token&&Date.now()-authenticatedAt>60000)refreshContext().catch(e=>{if(!e.redirecting&&e.status===401)toast(e.message);});
});
for(const b of document.querySelectorAll('nav [data-page]'))b.onclick=()=>go(b.dataset.page);
$('#cart').onclick=showCart;
$('#adminPanel').onclick=()=>{if(canOperate()&&identity.puedeAdministrar===true){const u=new URL('https://www.scad.mx/panel-ventas');u.searchParams.set('scadEO',eo);location.assign(u.href)}};
const canOperate=()=>Boolean(token&&identity&&eo&&identity.codigoEO===eo);
function requireUSU(){if(canOperate())return true;if(!eo){toast('Abre el enlace de tu comercio.');return false;}toast('Regístrate o inicia sesión en este comercio mediante SYS.');login();return false}
const cartCount=()=>Object.values(cart).reduce((a,b)=>a+b,0),cartTotal=()=>Object.entries(cart).reduce((a,[id,n])=>a+(catalog?.items.find(x=>x.id===id)?.precioCentavos||0)*n,0);
function count(){$('#count').textContent=cartCount()}
function closeCart(){if(busy)return;checkoutOpen=false;mapNonce='';if(mapListener){window.removeEventListener('message',mapListener);mapListener=null;}$('#modal').close()}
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
  $('#identityMenuName').textContent=active?name:'';
  if(!active)closeIdentityMenu();
  $('#adminPanel').hidden=!(active&&identity.puedeAdministrar===true);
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
    try{const pending=JSON.parse(sessionStorage.getItem('scad_ven_hold')||'null');if(canOperate()&&pending?.eo===eo&&pending?.requestId&&pending?.reservaId){requestId=pending.requestId;hold={reservaId:pending.reservaId,recovered:true};}}catch{sessionStorage.removeItem('scad_ven_hold')}
    try{
      const pending=JSON.parse(sessionStorage.getItem('scad_ven_pending_favorite')||'null');
      if(canOperate()&&pending?.eo===eo){
        sessionStorage.removeItem('scad_ven_pending_favorite');
        if(pending.vista===true){vistaFavoritos=true;render()}
        if(pending.articuloId&&catalog.items.some(p=>p.id===pending.articuloId&&p.activo))await setFavorite(pending.articuloId,true);
      }
    }catch{sessionStorage.removeItem('scad_ven_pending_favorite')}
  }catch(e){syncIdentity();error(e)}
}
function go(p){closeDescription();page=p;for(const b of document.querySelectorAll('[data-page]'))b.classList.toggle('sel',b.dataset.page===p);if(p==='pedidos')return orders();render()}
function render(){
  closeDescription();
  if(page==='cuenta')return account();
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
    const unavailable=!catalog.config.pedidosHabilitados||p.tipo==='PRODUCTO'&&p.existencia<=0;
    return '<article class="card"><div class="photo">'+(p.imagenUrl?'<img loading="lazy" alt="'+esc(p.titulo)+'" src="'+esc(p.imagenUrl)+'">':esc(p.tipo==='SERVICIO'?'Servicio':'Producto'))+favoriteButton(p)+'</div><div class="body"><h3><button type="button" class="product-title" data-id="'+esc(p.id)+'" onclick="openDetail(this.dataset.id)" title="Ver detalle">'+esc(p.titulo)+'</button></h3>'+descriptionButton(p)+'<div><span class="price">'+money(p.precioCentavos)+'</span>'+(p.precioAnteriorCentavos>p.precioCentavos?'<span class="old">'+money(p.precioAnteriorCentavos)+'</span>':'')+'</div><button '+(unavailable?'disabled':'')+' data-id="'+esc(p.id)+'" onclick="add(this.dataset.id)">'+(!catalog.config.pedidosHabilitados?'Pedidos no habilitados':p.tipo==='PRODUCTO'&&p.existencia<=0?'Sin disponibilidad':(canOperate()?'+ Agregar al carrito':'Ingresar / registrarme'))+'</button></div></article>'
  }).join(''):'<div class="empty" style="grid-column:1/-1">'+(vistaFavoritos?'No hay favoritos que coincidan.':filter?'No hay artículos que coincidan.':'No hay artículos disponibles.')+'</div>';
}
function openDetail(id){
  const p=catalog?.items.find(x=>x.id===id);if(!p)return;
  $('#modal').innerHTML='<div class="row"><h2>'+esc(p.titulo)+'</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(p.imagenUrl?'<img class="detail-image" alt="'+esc(p.titulo)+'" src="'+esc(p.imagenUrl)+'">':'')+'<p class="detail-description">'+descriptionMarkup(articleDescription(p))+'</p><div class="detail-price"><strong>'+money(p.precioCentavos)+'</strong></div>';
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
let checkout=null,hold=null,mapNonce='',mapListener=null,checkoutOpen=false;
const cartLines=()=>Object.entries(cart).map(([id,cantidad])=>({id,cantidad}));
const fmtTime=(iso,z)=>new Intl.DateTimeFormat('es-MX',{timeZone:z,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
function deliverySummary(e){if(!e)return '';return '<p class="delivery-summary"><b>'+esc(modalidades[e.modalidad]||e.modalidad)+'</b> · '+esc(e.fecha)+' · '+esc(e.hora)+' ('+esc(e.zonaHoraria)+')'+(e.lugar?'<br>'+esc(e.lugar.nombre||'')+' '+esc(e.lugar.direccion):'')+'</p>'; }
function showCart(){
  if(!requireUSU()||busy)return;checkoutOpen=true;
  if(hold){if(hold.recovered){recoverHold();return;}renderHold();return;}
  checkout=null;requestId=null;
  const lines=Object.entries(cart).map(([id,n])=>[catalog?.items.find(p=>p.id===id),n]).filter(([p])=>p);
  $('#modal').innerHTML='<div class="row"><h2>Mi carrito</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(lines.length?lines.map(([p,n])=>'<div class="line"><div><b>'+esc(p.titulo)+'</b><br>'+money(p.precioCentavos)+'</div><div class="qty"><button data-id="'+esc(p.id)+'" onclick="qty(this.dataset.id,-1)">−</button><b>'+n+'</b><button data-id="'+esc(p.id)+'" onclick="qty(this.dataset.id,1)">+</button></div><strong>'+money(p.precioCentavos*n)+'</strong></div>').join('')+'<p style="margin-top:15px"><strong>Subtotal indicativo: '+money(cartTotal())+'</strong></p><div id="checkout" class="checkout"><button onclick="startCheckout()">Seleccionar entrega</button></div>':'<div class="empty">Carrito vacío.</div>');
  if(!$('#modal').open)$('#modal').showModal();
}
function checkoutStatus(t){const n=$('#checkout-status');if(n)n.textContent=t;}
async function startCheckout(){
  if(!requireUSU()||busy||!cartCount())return;
  busy=true;$('#checkout').innerHTML='<p class="note">Consultando modalidades…</p>';
  try{checkout={options:await api('venEntregaOpciones',{codigoEO:eo,lineas:cartLines()},true)};renderDelivery();}
  catch(e){$('#checkout').innerHTML='<p class="error">'+esc(e.message)+'</p><button onclick="startCheckout()">Reintentar</button>';}
  finally{busy=false;}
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
function lockDelivery(locked){for(const n of document.querySelectorAll('#modal input,#modal select,#modal button'))n.disabled=locked;}
async function querySlots(){
  if(busy||!checkout)return;
  let s;try{s=selection();}catch(e){checkoutStatus(e.message);return;}
  invalidateSlots();busy=true;lockDelivery(true);checkoutStatus('Consultando disponibilidad…');
  try{const r=await api('venDisponibilidad',{codigoEO:eo,lineas:cartLines(),entrega:s},true);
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
    hold=await api('venReservarEntrega',{codigoEO:eo,requestId,lineas:cartLines(),entrega:{...checkout.selection,hora:f.hora}},true);
    sessionStorage.setItem('scad_ven_hold',JSON.stringify({eo,requestId,reservaId:hold.reservaId}));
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
    if(v.pedido){hold=null;requestId=null;sessionStorage.removeItem('scad_ven_hold');$('#modal').close();go('pedidos');return;}
    hold=v;renderHold();
  }catch(e){
    if(['RESERVA_VENCIDA','RESERVA','NO_AUTORIZADO','EO_MISMATCH'].includes(e.code)){hold=null;requestId=null;sessionStorage.removeItem('scad_ven_hold');}
    $('#modal').innerHTML='<p class="error">'+esc(e.message)+'</p><div class="actions"><button class="secondary" onclick="closeCart()">Cerrar</button><button onclick="showCart()">Reintentar</button></div>';
  }finally{busy=false;}
}
function renderHold(){
  checkoutOpen=true;mapNonce='';if(mapListener){window.removeEventListener('message',mapListener);mapListener=null;}
  $('#modal').innerHTML='<div class="row"><h2>Confirmar pedido</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+deliverySummary(hold.entrega)+'<div class="line"><span>Subtotal</span><b>'+money(hold.subtotalCentavos)+'</b></div><div class="line"><span>Entrega</span><b>'+money(hold.entrega.tarifaCentavos)+'</b></div><div class="line"><strong>Total</strong><b>'+money(hold.totalCentavos)+'</b></div><p class="note">'+(hold.comprometida?'Horario comprometido. Reintenta registrar el pedido.':'Horario retenido hasta '+esc(fmtTime(hold.expiraUtc,hold.entrega.zonaHoraria))+' (hora de la EO).')+' '+(hold.entrega.requiereConfirmacion?'La EO debe confirmar la entrega.':'Al enviar el pedido se compromete este horario.')+' Sin cobro ni reserva de inventario.</p><p id="checkout-status" role="status"></p><div class="actions">'+(!hold.comprometida?'<button class="secondary" onclick="releaseSlot()">Cambiar entrega</button>':'')+'<button onclick="submitOrder()">Solicitar pedido</button></div>';
  if(!$('#modal').open)$('#modal').showModal();
}
async function releaseSlot(){
  if(busy||!hold)return;busy=true;lockDelivery(true);
  try{await api('venLiberarEntrega',{codigoEO:eo,reservaId:hold.reservaId},true);hold=null;requestId=null;sessionStorage.removeItem('scad_ven_hold');}
  catch(e){checkoutStatus(e.message);}
  finally{busy=false;lockDelivery(false);if(!hold)showCart();}
}
async function submitOrder(){
  if(!requireUSU()||busy||!hold)return;busy=true;lockDelivery(true);
  try{const o=await api('venCrearPedido',{codigoEO:eo,requestId,reservaId:hold.reservaId},true);cart={};hold=null;requestId=null;sessionStorage.removeItem('scad_ven_hold');count();$('#modal').close();go('pedidos');toast('Solicitud '+o.folio+' registrada.');}
  catch(e){checkoutStatus(e.message);if(!e.status||e.status>=500){hold.recovered=true;}}
  finally{busy=false;lockDelivery(false);}
}
async function orders(){if(!canOperate()){$('#app').innerHTML='<h1>Mis pedidos</h1><div class="empty">Inicia sesión o regístrate mediante SYS para continuar.</div><button style="margin-top:12px" onclick="login()">Ingresar / registrarme</button>';return;}$('#app').innerHTML='<p class="note">Consultando pedidos…</p>';try{const os=await api('venPedidos',null,true);if(page!=='pedidos')return;$('#app').innerHTML='<h1>Mis pedidos</h1>'+(os.length?os.map(o=>'<section class="panel"><div class="row"><b>'+esc(o.folio)+'</b><span class="badge">'+esc(o.estado)+'</span></div>'+o.lineas.map(l=>'<div class="line"><span>'+l.cantidad+' × '+esc(l.titulo)+'</span><b>'+money(l.importeCentavos)+'</b></div>').join('')+'<p style="margin-top:13px"><b>Total: '+money(o.totalCentavos)+'</b> · '+esc(modalidades[o.modalidad]||o.modalidad)+'</p>'+deliverySummary(o.entrega)+(o.estadoEntrega?'<p class="badge">'+esc(o.estadoEntrega)+'</p>':'')+'</section>').join(''):'<div class="empty">Sin pedidos registrados.</div>')}catch(e){error(e)}}
function account(){$('#app').innerHTML='<h1>Mi cuenta</h1>'+(canOperate()?'<section class="panel"><h2>'+esc(identity.nombre||'Cliente')+'</h2><p>'+esc(identity.nombreEO)+' · '+esc(identity.codigoCliente)+'</p></section>':'<div class="empty">Utiliza tu cuenta SCaD para registrarte como USU de un comercio.</div><button style="margin-top:13px" onclick="login()">Ingresar / registrarme</button>')+'<div class="note" style="margin-top:14px">Los programas de fidelidad se habilitarán por comercio en una siguiente versión.</div>'}
$('#modal').oncancel=e=>{e.preventDefault();closeCart();};
boot();
