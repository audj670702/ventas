const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),decodeQR=require('../vendor/jsQR-1.4.0.js');
const commercial='021-0234-AKJ';
const code=fs.readFileSync(__dirname+'/../app.js','utf8').replace(/\bboot\(\);\s*$/,'');
const css=fs.readFileSync(__dirname+'/../styles.css','utf8'),idx=fs.readFileSync(__dirname+'/../index.html','utf8');
const item={id:'p1',titulo:'Artículo de prueba',tipo:'PRODUCTO',descripcion:'**Artículo de prueba**\n\nDescripción completa de prueba\n\n**Información nutricional:**\n- Proteína: 30 g\n<script>no ejecutar</script>',precioCentavos:10000,existencia:10,activo:true},item2={...item,id:'p2',titulo:'Segundo artículo'};
let favoriteIds=new Set(),calls=[];
const delivery={modalidad:'RECOLECCION',fecha:'2027-01-04',hora:'10:00',zonaHoraria:'America/Mexico_City',tarifaCentavos:0,requiereConfirmacion:true,lugar:{nombre:'Local de prueba',direccion:'Dirección simulada'}},slot={hora:'10:00',entrega:delivery,totalCentavos:10000};
async function make(token,eo='EO021',shared=new Map(),options={}){
  let loc=new URL('https://ventas.scad.mx/'+(eo?'?eo='+eo:'')+(options.logoutDone?(eo?'&':'?')+'logoutDone=1':'')+(token?'#t='+token:'')),destination='',reloaded=false;
  loc.reload=()=>{reloaded=true};
  loc.assign=u=>destination=u;
  const storage=options.sessionStorage||new Map(),nodes=new Map(),events={},docEvents={},timers=new Map();let timerId=0;const cls=()=>({toggle(){},add(){},remove(){}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:id==='#identityMenu',innerHTML:'',style:{},classList:cls(),setAttribute(){},removeAttribute(){},close(){this.open=false},showModal(){this.open=true}});return nodes.get(id)};
  const document={querySelector:get,querySelectorAll:()=>[],documentElement:{clientWidth:1000},addEventListener:(k,f)=>docEvents[k]=f,visibilityState:'visible'};
  const fetch=async (url,opts)=>{const u=new URL(url),p=u.pathname.split('/').pop();let status=200,data;
    if(p==='venTiendas')data=[{codigoEO:'EO021',nombre:'MR. LEAN MEALS'},{codigoEO:'EO022',nombre:'Otro'}];
    if(p==='venCatalogo')data={codigoEO:'EO021',config:{nombreComercial:'MR. LEAN MEALS',logoUrl:'https://example.org/logo.png',pedidosHabilitados:options.pedidosHabilitados!==false},items:options.catalogItems||[item,item2]};
    if(p==='venContexto'){
      const presented=opts.headers.Authorization?.replace('Bearer ','');
      options.contextCalls=(options.contextCalls||0)+1;
      assert.equal(u.searchParams.get('renovar'),'1');
      if(options.offline)throw Error('offline');
      if(presented==='wrong'||presented==='revoked'){status=403;data=null}
      else if(presented==='expired'){status=401;data=null}
      else data={codigoEO:'EO021',nombre:'Test Usuario',avatarUrl:'https://static.wixstatic.com/media/test.jpg',loginEmail:'test@example.invalid',puedeAdministrar:presented==='adm'||presented==='adm-pdv',puedeVender:presented==='pdv'||presented==='adm-pdv',codigoCliente:'CLI-ABCDEF1234',codigoComercial:options.noCommercial?'':commercial,favoritos:[...favoriteIds],exp:Math.floor(Date.now()/1000)+28800,...(presented==='renewable'?{sessionToken:'renewed'}:{})};
      if(options.logoutDuring&&options.contextCalls===1)shared.delete('scad_ven_session_v1');
    }
    if(p==='venFavoritos'){const b=JSON.parse(opts.body);assert.equal(b.codigoEO,'EO021');if(b.marcado)favoriteIds.add(b.articuloId);else favoriteIds.delete(b.articuloId);data={articuloId:b.articuloId,marcado:b.marcado}}
    if(p==='venPedidos')data=[];
    if(p==='venVentaDirecta'){
      const b=JSON.parse(opts.body);assert.equal(b.codigoEO,'EO021');calls.push({p,b});
      if(b.operacion==='inicio'){if(options.onInicio)await options.onInicio();data={iniciado:true,puntos:[{id:'PDV_test',nombre:'Mi PDV',activo:true,ventaGeneral:true,ventaRegistrado:true}],stock:[{pdvId:'PDV_test',articuloId:'p1',cantidad:3}],productos:[item,item2],mediosPagoDirecto:options.methods||['EFECTIVO']};if(options.point)Object.assign(data.puntos[0],options.point);}
      if(b.operacion==='identificar')data={nombre:'Cliente prueba',codigoCliente:b.codigoCliente.startsWith('V1.')?'CLI-ABCDEF1234':b.codigoCliente,codigoComercial:commercial};
      if(b.operacion==='miQR'){if(options.onQR)await options.onQR();data={codigo:'V1.ABCDEF1234.t7y2no.AbCdEf0123456789',expira:Date.now()+(options.expiredQR?-1000:180000)};}
      if(b.operacion==='venta'){if(options.failSale){options.failSale=false;throw Error('Simulated connection failure');}assert.equal(b.medio,'EFECTIVO');assert.equal(b.confirmado,true);assert.equal(b.totalEsperado,10000);data={venta:{folio:'PDV-TEST',modo:b.modo,estado:'CONFIRMADA',medio:b.medio,lineas:[{titulo:item.titulo,cantidad:1,importeCentavos:10000}],totalCentavos:10000,fecha:new Date().toISOString(),fidelidad:{puntos:b.modo==='REGISTRADO'?10:0,avances:[]}},contexto:{iniciado:true,puntos:[{id:'PDV_test',nombre:'Mi PDV',activo:true,ventaGeneral:true,ventaRegistrado:true}],stock:[{pdvId:'PDV_test',articuloId:'p1',cantidad:2}],productos:[item,item2],mediosPagoDirecto:['EFECTIVO']}};}
      if(['historial','misCompras'].includes(b.operacion)){if(b.operacion==='historial'&&options.onHistory)await options.onHistory();data={ventas:[],siguiente:null};}
    }
    if(p==='venEntregaOpciones'){const b=JSON.parse(opts.body);calls.push({p,b});assert.equal(b.codigoEO,'EO021');data={modalidades:['RECOLECCION'],lugares:[{id:'L1',nombre:'Local de prueba',direccion:'Dirección simulada',latitud:20,longitud:-100}],minFecha:'2027-01-04',maxFecha:'2027-02-03',zonaHoraria:'America/Mexico_City'};}
    if(p==='venDisponibilidad'){const b=JSON.parse(opts.body);calls.push({p,b});assert.equal(b.entrega.lugarId,'L1');assert.equal(b.entrega.fecha,delivery.fecha);data={franjas:[slot]};}
    if(p==='venReservarEntrega'){const b=JSON.parse(opts.body);calls.push({p,b});assert.equal(b.entrega.hora,'10:00');data={reservaId:'reserva-123',expiraUtc:'2027-01-04T15:10:00Z',entrega:delivery,subtotalCentavos:10000,totalCentavos:10000};}
    if(p==='venCrearPedido'){const b=JSON.parse(opts.body);calls.push({p,b});assert.equal(b.reservaId,'reserva-123');assert.equal(b.requestId,calls.filter(x=>x.p==='venReservarEntrega').at(-1).b.requestId);data={folio:'VEN-TEST'};}
    if(p==='venLiberarEntrega'){calls.push({p,b:JSON.parse(opts.body)});data={liberada:true};}
    if(p==='venReservaEstado'){calls.push({p,b:JSON.parse(opts.body)});data=options.recoveredOrder?{pedido:{folio:'VEN-RECUPERADO'}}:{reservaId:'reserva-123',expiraUtc:'2027-01-04T15:10:00Z',entrega:delivery,subtotalCentavos:10000,totalCentavos:10000};}

    return {ok:status===200,status,json:async()=>status===200?{ok:true,data}:{ok:false,code:status===401?'SESSION_EXPIRED':'EO_MISMATCH',mensaje:'Otra EO'}}};
  const localStorage={setItem:(k,v)=>shared.set(k,v),getItem:k=>shared.get(k)||null,removeItem:k=>shared.delete(k)};
  if(options.camera){
    const video=get('#scanVideo');Object.assign(video,{videoWidth:options.camera.width,videoHeight:options.camera.height,readyState:2,play:async()=>{}});
    document.createElement=tag=>{assert.equal(tag,'canvas');return {getContext:()=>({drawImage(){},getImageData:()=>options.camera})}};
  }
  const context={document,URL,URLSearchParams,Intl,location:loc,history:{replaceState(){}},localStorage,sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k)},fetch,crypto:require('node:crypto').webcrypto,setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId},clearTimeout:id=>timers.delete(id),navigator:options.camera?{mediaDevices:{getUserMedia:options.getStream}}:{},window:{jsQR:options.camera?decodeQR:undefined,localStorage,innerHeight:700,addEventListener:(k,f)=>events[k]=f,removeEventListener(){}},console};
  vm.createContext(context);vm.runInContext(code+'\n;globalThis.test={boot,cards,openDetail,articleDescription,descriptionMarkup,descriptionButton,openDescription,closeDescription,setFavorite,setView,searchCatalog,toggleFavorite,canOperate,identity:()=>identity,eo:()=>eo,add,showCart,startBuy,showBuy,changeBuyQty,closeCart,releaseSlot,checkoutLines,cartLines,startCheckout,modeChanged,querySlots,showQuote,reserveSlot,submitOrder,cartCount,login,refreshContext,api,token:()=>token,go,canSell,qrMatrix,showMyQR,closeBuyerQR,loadDirect,changeDirectView,newDirectSale,addDirectLine,setDirectMode,verifyDirectBuyer,invalidateDirectBuyer,scanBuyerQR,confirmDirectSale,sendDirectSale,loadDirectHistory};',context);
  await context.test.boot();return {t:context.test,get,storage,shared,events,docEvents,timers,reloaded:()=>reloaded,destination:()=>destination};
}
(async()=>{
assert(/\.photo \.favorite\{position:absolute;right:8px;top:8px/.test(css));
const nav=idx.match(/<nav>([\s\S]*?)<\/nav>/)[1],menu=idx.match(/<div id="identityMenu"[\s\S]*?<\/header>/)[0];
assert(!nav.includes('adminPanel')&&!nav.includes('data-page="cuenta"'));assert(menu.includes('id="adminPanel"')&&menu.includes('id="identityAccount"')&&menu.includes('id="identityLogout"'));assert(!menu.includes('identityMenuName'));assert.equal((menu.match(/<svg /g)||[]).length,3);assert(nav.includes('id="identityQR"'));assert(!menu.includes('id="identityQR"'));assert(css.includes('#identityMenu #identityEmail{font-size:11px'));
let x=await make('');assert.equal(x.get('#brandName').textContent,'MR. LEAN MEALS');assert.equal(x.get('#brandLogo').src,'https://example.org/logo.png');assert.equal(x.get('#adminPanel').hidden,true);
assert(!x.get('#app').innerHTML.includes('<select'));assert(!x.get('#app').innerHTML.includes('class="hero"'));assert(x.t.cards().includes('class="description"'));assert(x.t.cards().includes('aria-haspopup="dialog"'));assert(x.t.cards().includes('Descripción completa de prueba'));assert(!x.t.descriptionButton(item).includes('**Artículo de prueba**'));assert(!x.t.descriptionButton(item).includes('Información nutricional'));assert(x.t.articleDescription(item).startsWith('Descripción completa'));assert(x.t.articleDescription({...item,descripcion:'Texto sin encabezado'}).includes('Texto sin encabezado'));assert(!x.t.descriptionButton({...item,descripcion:''}).includes('<button'));assert(x.t.descriptionMarkup(item.descripcion).includes('<strong>Información nutricional:</strong>'));assert(x.t.descriptionMarkup(item.descripcion).includes('&lt;script&gt;'));assert(/id="descriptionModal" aria-labelledby="descriptionTitle"/.test(idx));assert(x.t.cards().includes('♡'));assert(x.t.cards().includes('data-id="p1"'));
const d=x.get('#descriptionModal');d.getBoundingClientRect=()=>({width:400,height:300});const attrs={};const trigger={setAttribute:(k,v)=>attrs[k]=v,closest:()=>({getBoundingClientRect:()=>({left:800,top:500,width:180})})};x.t.openDescription('p1',trigger);assert(d.open);assert.equal(attrs['aria-expanded'],'true');assert.equal(d.style.left,'588px');assert.equal(d.style.top,'388px');assert(d.innerHTML.includes('Descripción completa de prueba'));assert(d.innerHTML.includes('<strong>Información nutricional:</strong>'));assert(d.innerHTML.includes('&lt;script&gt;no ejecutar&lt;/script&gt;'));assert(!x.get('#modal').open);x.t.closeDescription();assert(!d.open);assert.equal(attrs['aria-expanded'],'false');x.t.openDetail('p1');assert(x.get('#modal').innerHTML.includes('Descripción completa de prueba'));await x.t.toggleFavorite('p1');assert(x.destination().includes('/sys-autenticacion?'));assert(x.destination().includes('EO021'));
x=await make('usu');assert.equal(x.get('#adminPanel').hidden,true);await x.t.setFavorite('p1',true);assert(favoriteIds.has('p1'));assert(x.t.cards().includes('♥'));
x.t.setView(true);assert(!x.t.cards().includes('Segundo artículo'));x.t.searchCatalog('Segundo');assert(x.t.cards().includes('No hay favoritos'));x.t.searchCatalog('');x.t.setView(false);assert(x.t.cards().includes('Segundo artículo'));
x=await make('usu');assert(x.t.cards().includes('♥'));await x.t.setFavorite('p1',false);assert(!favoriteIds.has('p1'));
x=await make('adm');assert.equal(x.get('#adminPanel').hidden,false);x.get('#adminPanel').onclick();assert.equal(x.destination(),'https://www.scad.mx/panel-ventas?scadEO=EO021');
x=await make('wrong');assert.equal(x.t.identity(),null);assert.equal(x.t.eo(),'EO021');assert.equal(x.get('#adminPanel').hidden,true);
x=await make('','');assert(x.get('#app').innerHTML.includes('Abre el enlace de tu comercio'));assert(!x.get('#app').innerHTML.includes('<select'));
x=await make('usu');x.t.add('p1');x.t.showCart();assert(x.get('#modal').innerHTML.includes('Seleccionar entrega'));await x.t.startCheckout();
assert(x.get('#checkout').innerHTML.includes('Recolección'));assert(!x.get('#checkout').innerHTML.includes('Entrega a domicilio'));
x.get('#delivery-mode').value='RECOLECCION';x.t.modeChanged();assert(x.get('#delivery-location').innerHTML.includes('Local de prueba'));x.get('#delivery-place').value='L1';x.get('#delivery-date').value=delivery.fecha;await x.t.querySlots();assert(x.get('#delivery-slots').innerHTML.includes('10:00'));
x.get('#delivery-hour').value='10:00';x.t.showQuote();assert(x.get('#delivery-quote').innerHTML.includes('Reservar horario'));await x.t.reserveSlot();assert(x.get('#modal').innerHTML.includes('La EO debe confirmar'));assert(x.storage.get('scad_ven_hold')&&!x.storage.get('scad_ven_hold').includes('Dirección'));await x.t.submitOrder();assert.equal(x.t.cartCount(),0);assert.equal(x.storage.has('scad_ven_hold'),false);
// Comprar usa su propia selección, incluso si coincide con un artículo que ya está en el carrito.
const lastCall=(p)=>calls.filter(c=>c.p===p).at(-1).b;
const lineCheck=(actual,id,n)=>assert.deepEqual(JSON.parse(JSON.stringify(actual)),[{id,cantidad:n}]);
async function selectAndReserve(x,id,n){
  x.get('#delivery-mode').value='RECOLECCION';x.t.modeChanged();x.get('#delivery-place').value='L1';x.get('#delivery-date').value=delivery.fecha;await x.t.querySlots();
  lineCheck(lastCall('venDisponibilidad').lineas,id,n);x.get('#delivery-hour').value='10:00';x.t.showQuote();await x.t.reserveSlot();
  lineCheck(lastCall('venReservarEntrega').lineas,id,n);assert.match(x.get('#modal').innerHTML,/Confirmar compra/);
}
x=await make('usu');assert.match(x.t.cards(),/onclick="startBuy\(this.dataset.id\)">Comprar/);assert.match(x.t.cards(),/Agregar al carrito/);
x.t.add('p1');x.t.add('p1');x.t.add('p2');await x.t.startBuy('p1');lineCheck(lastCall('venEntregaOpciones').lineas,'p1',1);assert.equal(x.t.cartCount(),3);
assert.match(x.get('#modal').innerHTML,/<h2>Comprar<\/h2>/);assert.doesNotMatch(x.get('#modal').innerHTML,/Segundo artículo/);
await x.t.changeBuyQty(1);lineCheck(lastCall('venEntregaOpciones').lineas,'p1',2);assert.equal(x.t.cartCount(),3);
x.t.closeCart();assert.equal(x.t.cartCount(),3);x.t.showCart();assert.match(x.get('#modal').innerHTML,/Segundo artículo/);x.t.closeCart();
await x.t.startBuy('p1');await selectAndReserve(x,'p1',1);assert.equal(JSON.parse(x.storage.get('scad_ven_hold')).origen,'comprar');assert(!x.storage.get('scad_ven_hold').includes('Dirección'));
await x.t.startBuy('p2');assert.match(x.get('#modal').innerHTML,/Confirmar compra/);assert.doesNotMatch(x.get('#modal').innerHTML,/Segundo artículo/);
await x.t.releaseSlot();assert.match(x.get('#modal').innerHTML,/<h2>Comprar<\/h2>/);lineCheck(lastCall('venEntregaOpciones').lineas,'p1',1);assert.equal(x.t.cartCount(),3);
await selectAndReserve(x,'p1',1);await x.t.submitOrder();assert.equal(x.t.cartCount(),3);assert.equal(x.storage.has('scad_ven_hold'),false);x.t.showCart();assert.match(x.get('#modal').innerHTML,/Segundo artículo/);
// Tras autenticación, reanuda el producto seleccionado sin meterlo al carrito.
const pendingBuyStorage=new Map();x=await make('','EO021',new Map(),{sessionStorage:pendingBuyStorage});await x.t.startBuy('p2');assert.match(x.destination(),/sys-autenticacion/);assert.equal(JSON.parse(pendingBuyStorage.get('scad_ven_pending_buy')).linea.id,'p2');assert.equal(x.t.cartCount(),0);
x=await make('usu','EO021',new Map(),{sessionStorage:pendingBuyStorage});assert.equal(x.storage.has('scad_ven_pending_buy'),false);lineCheck(lastCall('venEntregaOpciones').lineas,'p2',1);assert.equal(x.t.cartCount(),0);assert.match(x.get('#modal').innerHTML,/Segundo artículo/);
// Recuperación de reserva individual tras recargar: mantiene el carrito ajeno al pedido.
const heldStorage=new Map(),heldAuth=new Map();
x=await make('usu','EO021',heldAuth,{sessionStorage:heldStorage});x.t.add('p2');await x.t.startBuy('p1');await selectAndReserve(x,'p1',1);assert.equal(x.t.cartCount(),1);
x=await make('','EO021',heldAuth,{sessionStorage:heldStorage});assert.equal(x.t.cartCount(),1);await x.t.showCart();assert.match(x.get('#modal').innerHTML,/Confirmar compra/);await x.t.submitOrder();assert.equal(x.t.cartCount(),1);assert.equal(heldStorage.has('scad_ven_hold'),false);
x=await make('usu','EO021',heldAuth,{sessionStorage:heldStorage});x.t.add('p2');await x.t.startBuy('p1');await selectAndReserve(x,'p1',1);
x=await make('','EO021',heldAuth,{sessionStorage:heldStorage,recoveredOrder:true});await x.t.showCart();assert.equal(x.t.cartCount(),1);assert.equal(heldStorage.has('scad_ven_hold'),false);
// Indisponibilidad: no abre checkout ni produce una llamada de entrega.
const unavailableItem={...item,existencia:0};x=await make('usu','EO021',new Map(),{catalogItems:[unavailableItem,item2]});const beforeCalls=calls.length;
await x.t.startBuy('p1');assert.equal(calls.length,beforeCalls);assert(!x.get('#modal').open);assert.match(x.t.cards(),/Sin disponibilidad/);
x=await make('usu','EO021',new Map(),{pedidosHabilitados:false});assert.doesNotMatch(x.t.cards(),/startBuy/);await x.t.startBuy('p1');assert(!x.get('#modal').open);
x=await make('usu');await x.t.startBuy('p1',10);await x.t.changeBuyQty(1);lineCheck(x.t.checkoutLines(),'p1',10);
// Sesión persistente entre aperturas sin almacenar correo, avatar ni identidad de cliente.
const persistent=new Map();
x=await make('usu','EO021',persistent);const saved=JSON.parse(persistent.get('scad_ven_session_v1'));
assert.deepEqual(saved,{v:1,eo:'EO021',token:'usu'});assert(!persistent.get('scad_ven_session_v1').includes('example.invalid'));
assert.equal(x.get('#identityPhoto').src,'https://static.wixstatic.com/media/test.jpg');assert.equal(x.get('#identityEmail').textContent,'test@example.invalid');
x.get('#identity').onclick();assert.equal(x.get('#identityMenu').hidden,false);x.docEvents.keydown({key:'Escape',preventDefault(){}});assert.equal(x.get('#identityMenu').hidden,true);
x=await make('','EO021',persistent);assert(x.t.canOperate());assert.equal(x.get('#identityName').textContent,'Test Usuario');
x=await make('','EO022',persistent);assert(!x.t.canOperate());assert.equal(JSON.parse(persistent.get('scad_ven_session_v1')).eo,'EO021');
x=await make('','EO021',persistent,{offline:true});assert(!x.t.canOperate());assert(persistent.has('scad_ven_session_v1'));
x=await make('renewable','EO021',persistent);assert.equal(JSON.parse(persistent.get('scad_ven_session_v1')).token,'renewed');assert.equal(x.t.identity().sessionToken,undefined);
x=await make('','EO021',persistent);assert(x.t.canOperate());x.get('#identity').onclick();x.get('#identityLogout').onclick();assert(!persistent.has('scad_ven_session_v1'));assert(!x.t.canOperate());assert(x.destination().includes('logout=1'));assert.equal(x.get('#identityEmail').textContent,'');
x=await make('usu','EO021',persistent);x.events.storage({key:'scad_ven_session_v1',newValue:null});assert(!x.t.canOperate());assert(x.reloaded());
x=await make('','EO021',persistent,{logoutDone:true});assert(!x.t.canOperate());assert(!persistent.has('scad_ven_session_v1'));
x=await make('expired','EO021');assert(!x.t.canOperate());assert(x.destination().includes('/sys-autenticacion?'));assert(!x.shared.has('scad_ven_session_v1'));
const race=new Map([['scad_ven_session_v1',JSON.stringify({v:1,eo:'EO021',token:'usu'})]]);
x=await make('','EO021',race,{logoutDuring:true});assert(!x.t.canOperate());assert(!race.has('scad_ven_session_v1'));
// PDV visible sólo con rol nativo; QR permanente directamente en la navegación.
const saleCalls=()=>calls.filter(x=>x.p==='venVentaDirecta'&&x.b.operacion==='venta');
x=await make('');assert(x.get('#identityQR').hidden);assert(x.get('#directSaleTab').hidden);const guestCalls=calls.length;await x.t.showMyQR();await x.t.go('venta');assert.equal(calls.length,guestCalls);assert(!x.get('#buyerQRModal').open);
x=await make('usu');assert(x.get('#directSaleTab').hidden);assert.equal(x.t.canSell(),false);assert(!x.get('#identityQR').hidden);
const catalogHTML=x.get('#app').innerHTML,beforeQR=calls.length;await x.get('#identityQR').onclick();assert(x.get('#buyerQRModal').open);assert(x.get('#identityMenu').hidden);assert.match(x.get('#buyerQRModal').innerHTML,/QR de identificación/);assert.match(x.get('#buyerQRModal').innerHTML,/021-0234-AKJ/);assert.doesNotMatch(x.get('#buyerQRModal').innerHTML,/Generar nuevo|3 minutos|venció|CLI-/);assert.equal(x.get('#app').innerHTML,catalogHTML);assert(!x.get('#modal').open);
const qrHTML=x.get('#buyerQRModal').innerHTML;x.t.closeBuyerQR();await x.get('#identityQR').onclick();assert.equal(x.get('#buyerQRModal').innerHTML,qrHTML);assert.equal(calls.length,beforeQR);assert(![...x.timers.values()].some(o=>o.ms>170000));
x.get('#buyerQRModal').oncancel({preventDefault(){}});assert(!x.get('#buyerQRModal').open);assert.equal(x.get('#buyerQRModal').innerHTML,'');
await x.t.go('cuenta');assert.match(x.get('#app').innerHTML,/021-0234-AKJ/);assert.doesNotMatch(x.get('#app').innerHTML,/CLI-/);await x.t.showMyQR();assert(x.get('#buyerQRModal').open);x.events.storage({key:'scad_ven_session_v1',newValue:null});assert(!x.get('#buyerQRModal').open);assert(x.get('#identityQR').hidden);
x=await make('usu','EO021',new Map(),{noCommercial:true});assert(x.get('#identityQR').hidden);await x.t.showMyQR();assert(!x.get('#buyerQRModal').open);
// Decodificación independiente real de la matriz generada por el cliente.
function pixels(matrix,scale=8){const size=(matrix.length+8)*scale,data=new Uint8ClampedArray(size*size*4).fill(255);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const mx=Math.floor(x/scale)-4,my=Math.floor(y/scale)-4;if(matrix[my]?.[mx])data.fill(0,(y*size+x)*4,(y*size+x)*4+3);}return {data,width:size,height:size};}
const frame=pixels(x.t.qrMatrix(commercial));assert.equal(decodeQR(frame.data,frame.width,frame.height).data,commercial);
const longer='1234-12345-AKJ',frame2=pixels(x.t.qrMatrix(longer));assert.equal(decodeQR(frame2.data,frame2.width,frame2.height).data,longer);
// Simula Safari (sin BarcodeDetector): cámara, canvas, jsQR real, cierre de stream y verificación backend.
let stopped=0;const stream={getTracks:()=>[{stop(){stopped++;}}]};
x=await make('pdv','EO021',new Map(),{camera:frame,getStream:async()=>stream});await x.t.go('venta');x.t.setDirectMode('REGISTRADO');await x.t.scanBuyerQR();await new Promise(setImmediate);
assert.match(x.get('#app').innerHTML,/Identificado: Cliente prueba/);assert.equal(calls.filter(c=>c.b?.operacion==='identificar').at(-1).b.codigoCliente,commercial);assert.equal(stopped,1);
let releaseCamera;const cameraWait=new Promise(r=>releaseCamera=r);stopped=0;x=await make('pdv','EO021',new Map(),{camera:frame,getStream:()=>cameraWait});await x.t.go('venta');x.t.setDirectMode('REGISTRADO');const scanTask=x.t.scanBuyerQR();await new Promise(setImmediate);await x.t.go('catalogo');releaseCamera(stream);await scanTask;assert.equal(stopped,1);
x=await make('adm');assert(x.get('#directSaleTab').hidden);assert(!x.get('#adminPanel').hidden);
x=await make('pdv');assert(!x.get('#directSaleTab').hidden);assert(x.get('#adminPanel').hidden);
await x.t.go('venta');assert.match(x.get('#app').innerHTML,/Mi PDV/);assert.match(x.get('#app').innerHTML,/Nueva venta/);assert.match(x.get('#app').innerHTML,/3 disp\./);assert.doesNotMatch(x.get('#app').innerHTML,/Segundo artículo/);assert.doesNotMatch(x.get('#app').innerHTML,/Transferencia bancaria/);
assert.doesNotMatch(x.get('#app').innerHTML,/id="pdvHistory"/);
// Sin elegir comprador no se registra ni agrega; primero debe elegir explícitamente.
x.get('#directItem').value='p1';x.get('#directCount').value='1';x.t.addDirectLine({preventDefault(){}});assert.doesNotMatch(x.get('#app').innerHTML,/Quitar/);
x.t.setDirectMode('REGISTRADO');await x.t.scanBuyerQR();assert.match(x.get('#app').innerHTML,/código manual/);
await x.t.verifyDirectBuyer(commercial);assert.match(x.get('#app').innerHTML,/Identificado: Cliente prueba/);assert.equal(lastCall('venVentaDirecta').codigoCliente,commercial);
x.get('#directItem').value='p1';x.get('#directCount').value='1';x.t.addDirectLine({preventDefault(){}});assert.match(x.get('#app').innerHTML,/Quitar/);
// Existencias aisladas y sección de historial separada, al volver se conserva venta en preparación.
await x.t.changeDirectView('stock');assert.match(x.get('#app').innerHTML,/3 unidades/);assert.match(x.get('#app').innerHTML,/0 unidades/);assert.doesNotMatch(x.get('#app').innerHTML,/Pago recibido/);
await x.t.changeDirectView('history');assert.match(x.get('#app').innerHTML,/id="pdvHistory"/);assert.equal(lastCall('venVentaDirecta').operacion,'historial');
await x.t.changeDirectView('venta');assert.match(x.get('#app').innerHTML,/Identificado: Cliente prueba/);assert.match(x.get('#app').innerHTML,/Quitar/);
x.t.invalidateDirectBuyer('codigo-incorrecto');const nBefore=saleCalls().length;x.get('#directMethod').value='EFECTIVO';x.get('#directPaid').checked=true;await x.t.confirmDirectSale({preventDefault(){}});assert.equal(saleCalls().length,nBefore);
await x.t.verifyDirectBuyer(commercial);x.get('#directMethod').value='EFECTIVO';x.get('#directPaid').checked=true;await x.t.confirmDirectSale({preventDefault(){}});assert.match(x.get('#app').innerHTML,/PDV-TEST/);assert.match(x.get('#app').innerHTML,/10 puntos registrados/);assert.equal(saleCalls().at(-1).b.codigoCliente,commercial);assert.equal(saleCalls().at(-1).b.modo,'REGISTRADO');assert(!x.storage.has('scad_ven_pdv_pending'));
x.t.newDirectSale();assert.doesNotMatch(x.get('#app').innerHTML,/Cliente prueba/);x.t.setDirectMode('GENERAL');x.get('#directItem').value='p1';x.get('#directCount').value='1';x.t.addDirectLine({preventDefault(){}});x.get('#directMethod').value='EFECTIVO';x.get('#directPaid').checked=true;await x.t.confirmDirectSale({preventDefault(){}});assert.match(x.get('#app').innerHTML,/PDV-TEST/);assert.doesNotMatch(x.get('#app').innerHTML,/puntos registrados/);assert.equal(saleCalls().at(-1).b.codigoCliente,'');assert.equal(saleCalls().at(-1).b.modo,'GENERAL');
x=await make('pdv','EO021',new Map(),{point:{ventaGeneral:false}});await x.t.go('venta');x.t.setDirectMode('GENERAL');assert.doesNotMatch(x.get('#app').innerHTML,/Sin historial personal/);
x=await make('pdv','EO021',new Map(),{methods:[]});await x.t.go('venta');assert.match(x.get('#app').innerHTML,/EO debe habilitar medios/);
// Confirmación ambigua: mantiene requestId y no permite una segunda venta.
x=await make('pdv','EO021',new Map(),{failSale:true});await x.t.go('venta');x.t.setDirectMode('GENERAL');x.get('#directItem').value='p1';x.get('#directCount').value='1';x.t.addDirectLine({preventDefault(){}});x.get('#directMethod').value='EFECTIVO';x.get('#directPaid').checked=true;await x.t.confirmDirectSale({preventDefault(){}});assert.match(x.get('#app').innerHTML,/Confirmación pendiente/);const failed=saleCalls().at(-1).b.requestId;assert(x.storage.has('scad_ven_pdv_pending'));await x.t.changeDirectView('stock');assert.match(x.get('#app').innerHTML,/venta pendiente/);await x.t.changeDirectView('venta');await x.t.sendDirectSale();assert.equal(saleCalls().at(-1).b.requestId,failed);assert(!x.storage.has('scad_ven_pdv_pending'));
// Respuesta de historial atrasada no reemplaza la vista activa.
let releaseHistory;const delayedHistory=new Promise(r=>releaseHistory=r);x=await make('pdv','EO021',new Map(),{onHistory:()=>delayedHistory});await x.t.go('venta');const histTask=x.t.changeDirectView('history');await x.t.changeDirectView('venta');const currentHTML=x.get('#app').innerHTML;releaseHistory();await histTask;assert.equal(x.get('#app').innerHTML,currentHTML);
x=await make('adm-pdv');assert(!x.get('#directSaleTab').hidden);assert(!x.get('#adminPanel').hidden);
console.log('Pruebas cliente simuladas OK: catálogo, descripción, sesión, registro USU, ADM/PDV, checkout, compra individual, QR modal, comprador registrado y general, existencias, historial y reintento idempotente');
})().catch(e=>{console.error(e);process.exit(1);});
