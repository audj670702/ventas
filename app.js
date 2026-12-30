// SCaD VENTAS · PWA cliente · v0.1.3 · identidad EO, favoritos y acceso ADM
'use strict';
const BASE='https://www.scad.mx/_functions/',APP='VEN',$=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100);
const q=new URL(location.href),fragment=new URLSearchParams(q.hash.slice(1));let token=fragment.get('t')||sessionStorage.getItem('scad_ven_token')||'';
if(fragment.get('t')){sessionStorage.setItem('scad_ven_token',token);q.hash='';history.replaceState(null,'',q.pathname+q.search)}
if(q.searchParams.get('logoutDone')==='1'){token='';sessionStorage.removeItem('scad_ven_token');q.searchParams.delete('logoutDone');history.replaceState(null,'',q.pathname+q.search)}
let eo=q.searchParams.get('eo')||'',identity=null,catalog=null,page='catalogo',cart={},filter='',vistaFavoritos=false,favoritos=new Set(),favoritosBusy=new Set(),requestId=null,busy=false,toastTimer;
async function api(path,body,auth=false){const headers={Accept:'application/json'};if(body)headers['Content-Type']='application/json';if(auth&&token)headers.Authorization='Bearer '+token;let r;try{r=await fetch(BASE+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});}catch{throw Error('No se pudo conectar con SCaD.');}let j;try{j=await r.json()}catch{throw Error('VENTAS aún no está disponible en el servidor.');}if(!r.ok||!j.ok){const e=Error(j.mensaje||'La operación no está disponible.');e.code=j.code;e.status=r.status;throw e;}return j.data;}
function toast(t){$('#toast').textContent=t;$('#toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').style.display='none',3600)}
function login(logout=false){if(!eo){toast('Abre el enlace de tu comercio.');return;}if(!logout&&eo&&cartCount())sessionStorage.setItem('scad_ven_pending_cart',JSON.stringify({eo,cart}));else sessionStorage.removeItem('scad_ven_pending_cart');const ret=new URL(location.origin+'/');if(eo)ret.searchParams.set('eo',eo);const u=new URL('https://www.scad.mx/sys-autenticacion');u.searchParams.set('app',APP);u.searchParams.set('returnUrl',ret.href);if(logout){sessionStorage.removeItem('scad_ven_pending_favorite');sessionStorage.removeItem('scad_ven_token');u.searchParams.set('logout','1')}location.assign(u.href)}
$('#identity').onclick=()=>identity?go('cuenta'):login();
for(const b of document.querySelectorAll('nav [data-page]'))b.onclick=()=>go(b.dataset.page);
$('#cart').onclick=showCart;
$('#adminPanel').onclick=()=>{if(canOperate()&&identity.puedeAdministrar===true){const u=new URL('https://www.scad.mx/panel-ventas');u.searchParams.set('scadEO',eo);location.assign(u.href)}};
const canOperate=()=>Boolean(identity&&eo&&identity.codigoEO===eo);
function requireUSU(){if(canOperate())return true;if(!eo){toast('Abre el enlace de tu comercio.');return false;}toast('Regístrate o inicia sesión en este comercio mediante SYS.');login();return false}
const cartCount=()=>Object.values(cart).reduce((a,b)=>a+b,0),cartTotal=()=>Object.entries(cart).reduce((a,[id,n])=>a+(catalog?.items.find(x=>x.id===id)?.precioCentavos||0)*n,0);
function count(){$('#count').textContent=cartCount()}
function closeCart(){$('#modal').close()}
function error(e){$('#app').innerHTML='<div class="error">'+esc(e.message)+'</div><button style="margin-top:13px" onclick="boot()">Reintentar</button>'}
function syncIdentity(){
  $('#identity').textContent=identity?identity.nombre||'Mi cuenta':'Ingresar / registrarme';
  $('#identity').hidden=!eo;
  $('#adminPanel').hidden=!(canOperate()&&identity.puedeAdministrar===true);
  $('#brandName').textContent=catalog?.config?.nombreComercial||'SCaD VENTAS';
  const logo=$('#brandLogo'),url=catalog?.config?.logoUrl||'';
  logo.onerror=()=>{logo.hidden=true};logo.hidden=!url;if(url)logo.src=url;else logo.removeAttribute('src');
}
async function boot(){
  try{
    if(token){
      try{
        identity=await api('venContexto'+(eo?'?eo='+encodeURIComponent(eo):''),null,true);
        if(eo&&identity.codigoEO!==eo)throw Object.assign(Error('La sesión corresponde a otro comercio.'),{status:403});
        if(!eo)eo=identity.codigoEO;
        favoritos=new Set(Array.isArray(identity.favoritos)?identity.favoritos:[]);
      }catch(e){if(e.status===401||e.status===403){token='';identity=null;favoritos.clear();sessionStorage.removeItem('scad_ven_token');if(eo)toast('Inicia sesión en este comercio.')}else throw e;}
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
      const pending=JSON.parse(sessionStorage.getItem('scad_ven_pending_favorite')||'null');
      if(canOperate()&&pending?.eo===eo){
        sessionStorage.removeItem('scad_ven_pending_favorite');
        if(pending.vista===true){vistaFavoritos=true;render()}
        if(pending.articuloId&&catalog.items.some(p=>p.id===pending.articuloId&&p.activo))await setFavorite(pending.articuloId,true);
      }
    }catch{sessionStorage.removeItem('scad_ven_pending_favorite')}
  }catch(e){syncIdentity();error(e)}
}
function go(p){page=p;for(const b of document.querySelectorAll('[data-page]'))b.classList.toggle('sel',b.dataset.page===p);if(p==='pedidos')return orders();render()}
function render(){
  if(page==='cuenta')return account();
  if(page!=='catalogo')return;
  if(!catalog){$('#app').innerHTML='<div class="empty">Abre el enlace de tu comercio para consultar su catálogo.</div>';return}
  $('#app').innerHTML='<div class="catalog-tools"><input type="search" placeholder="Buscar productos o servicios" aria-label="Buscar productos o servicios" value="'+esc(filter)+'" oninput="searchCatalog(this.value)"><div class="catalog-filter" role="group" aria-label="Filtro de catálogo"><button id="allProducts" onclick="setView(false)" aria-pressed="'+(!vistaFavoritos)+'" class="'+(!vistaFavoritos?'sel':'')+'">Todos</button><button id="onlyFavorites" onclick="setView(true)" aria-pressed="'+vistaFavoritos+'" class="'+(vistaFavoritos?'sel':'')+'">Favoritos</button></div></div><div id="cards" class="grid">'+cards()+'</div>';
}
function searchCatalog(s){filter=s;refreshCards()}
function refreshCards(){if($('#cards'))$('#cards').innerHTML=cards()}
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
function cards(){
  const items=(catalog?.items||[]).filter(p=>(!vistaFavoritos||favoritos.has(p.id))&&[p.titulo,p.descripcion,p.tipo].join(' ').toLowerCase().includes(filter.toLowerCase()));
  return items.length?items.map(p=>{
    const unavailable=!catalog.config.pedidosHabilitados||p.tipo==='PRODUCTO'&&p.existencia<=0;
    return '<article class="card"><div class="photo">'+(p.imagenUrl?'<img loading="lazy" alt="'+esc(p.titulo)+'" src="'+esc(p.imagenUrl)+'">':esc(p.tipo==='SERVICIO'?'Servicio':'Producto'))+favoriteButton(p)+'</div><div class="body"><h3><button type="button" class="product-title" data-id="'+esc(p.id)+'" onclick="openDetail(this.dataset.id)" title="Ver detalle">'+esc(p.titulo)+'</button></h3><p class="description">'+esc(p.descripcion)+'</p><div><span class="price">'+money(p.precioCentavos)+'</span>'+(p.precioAnteriorCentavos>p.precioCentavos?'<span class="old">'+money(p.precioAnteriorCentavos)+'</span>':'')+'</div><button '+(unavailable?'disabled':'')+' data-id="'+esc(p.id)+'" onclick="add(this.dataset.id)">'+(!catalog.config.pedidosHabilitados?'Pedidos no habilitados':p.tipo==='PRODUCTO'&&p.existencia<=0?'Sin disponibilidad':(canOperate()?'+ Agregar al carrito':'Ingresar / registrarme'))+'</button></div></article>'
  }).join(''):'<div class="empty" style="grid-column:1/-1">'+(vistaFavoritos?'No hay favoritos que coincidan.':filter?'No hay artículos que coincidan.':'No hay artículos disponibles.')+'</div>';
}
function openDetail(id){
  const p=catalog?.items.find(x=>x.id===id);if(!p)return;
  $('#modal').innerHTML='<div class="row"><h2>'+esc(p.titulo)+'</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(p.imagenUrl?'<img class="detail-image" alt="'+esc(p.titulo)+'" src="'+esc(p.imagenUrl)+'">':'')+'<p class="detail-description">'+esc(p.descripcion)+'</p><div class="detail-price"><strong>'+money(p.precioCentavos)+'</strong></div>';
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
  }catch(e){if(e.status===401||e.status===403){token='';identity=null;favoritos.clear();vistaFavoritos=false;sessionStorage.removeItem('scad_ven_token');syncIdentity();render()}toast(e.message)}
  finally{favoritosBusy.delete(id);refreshCards()}
}
function add(id){if(!requireUSU())return;const p=catalog?.items.find(p=>p.id===id);if(!p||!catalog.config.pedidosHabilitados||!p.activo)return;let n=(cart[id]||0)+1;if(n>100||p.tipo==='PRODUCTO'&&n>p.existencia)return toast('Disponibilidad indicativa insuficiente.');cart[id]=n;requestId=null;count();toast('Artículo agregado')}
function qty(id,delta){if(!requireUSU())return;let n=(cart[id]||0)+delta;if(n<=0)delete cart[id];else{const p=catalog.items.find(p=>p.id===id);if(n>100||p.tipo==='PRODUCTO'&&n>p.existencia)return toast('Disponibilidad insuficiente.');cart[id]=n}requestId=null;count();showCart()}
function showCart(){if(!requireUSU())return;const lines=Object.entries(cart).map(([id,n])=>[catalog?.items.find(p=>p.id===id),n]).filter(([p])=>p);$('#modal').innerHTML='<div class="row"><h2>Mi carrito</h2><button class="secondary" onclick="closeCart()">Cerrar</button></div>'+(lines.length?lines.map(([p,n])=>'<div class="line"><div><b>'+esc(p.titulo)+'</b><br>'+money(p.precioCentavos)+'</div><div class="qty"><button onclick="qty(\''+p.id+'\',-1)">−</button><b>'+n+'</b><button onclick="qty(\''+p.id+'\',1)">+</button></div><strong>'+money(p.precioCentavos*n)+'</strong></div>').join('')+'<p style="margin-top:15px"><strong>Total indicativo: '+money(cartTotal())+'</strong></p><p class="note" style="margin-top:12px">Solicitud de pedido sin cargos ni reserva de existencia. El comercio confirmará disponibilidad.</p><div class="actions"><select id="modalidad"><option value="RECOLECCION">Recolección</option><option value="ENTREGA">Entrega a convenir</option></select><button onclick="submitOrder()" '+(busy?'disabled':'')+'>'+ (identity?'Solicitar pedido':'Ingresar para pedir')+'</button></div>':'<div class="empty">Carrito vacío.</div>');if(!$('#modal').open)$('#modal').showModal()}
async function submitOrder(){if(!requireUSU())return;if(busy||!cartCount())return;busy=true;const modalidad=$('#modalidad').value;try{requestId=requestId||crypto.randomUUID();const o=await api('venCrearPedido',{codigoEO:eo,requestId,modalidad,lineas:Object.entries(cart).map(([id,cantidad])=>({id,cantidad}))},true);cart={};requestId=null;count();closeCart();go('pedidos');toast('Solicitud '+o.folio+' registrada.')}catch(e){toast(e.message)}finally{busy=false}}
async function orders(){if(!canOperate()){$('#app').innerHTML='<h1>Mis pedidos</h1><div class="empty">Inicia sesión o regístrate mediante SYS para continuar.</div><button style="margin-top:12px" onclick="login()">Ingresar / registrarme</button>';return;}$('#app').innerHTML='<p class="note">Consultando pedidos…</p>';try{const os=await api('venPedidos',null,true);if(page!=='pedidos')return;$('#app').innerHTML='<h1>Mis pedidos</h1>'+(os.length?os.map(o=>'<section class="panel"><div class="row"><b>'+esc(o.folio)+'</b><span class="badge">'+esc(o.estado)+'</span></div>'+o.lineas.map(l=>'<div class="line"><span>'+l.cantidad+' × '+esc(l.titulo)+'</span><b>'+money(l.importeCentavos)+'</b></div>').join('')+'<p style="margin-top:13px"><b>Total: '+money(o.totalCentavos)+'</b> · '+esc(o.modalidad)+'</p></section>').join(''):'<div class="empty">Sin pedidos registrados.</div>')}catch(e){error(e)}}
function account(){$('#app').innerHTML='<h1>Mi cuenta</h1>'+(canOperate()?'<section class="panel"><h2>'+esc(identity.nombre||'Cliente')+'</h2><p>'+esc(identity.nombreEO)+' · '+esc(identity.codigoCliente)+'</p><div class="actions"><button class="secondary" onclick="login(true)">Cerrar sesión</button></div></section>':'<div class="empty">Utiliza tu cuenta SCaD para registrarte como USU de un comercio.</div><button style="margin-top:13px" onclick="login()">Ingresar / registrarme</button>')+'<div class="note" style="margin-top:14px">Los programas de fidelidad se habilitarán por comercio en una siguiente versión.</div>'}
boot();
