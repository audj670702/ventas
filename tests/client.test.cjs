const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(__dirname+'/../app.js','utf8').replace(/\bboot\(\);\s*$/,'');
const css=fs.readFileSync(__dirname+'/../styles.css','utf8'),idx=fs.readFileSync(__dirname+'/../index.html','utf8');
const item={id:'p1',titulo:'Artículo de prueba',tipo:'PRODUCTO',descripcion:'**Artículo de prueba**\n\nDescripción completa de prueba\n\n**Información nutricional:**\n- Proteína: 30 g\n<script>no ejecutar</script>',precioCentavos:10000,existencia:10,activo:true},item2={...item,id:'p2',titulo:'Segundo artículo'};
let favoriteIds=new Set(),calls=[];
const delivery={modalidad:'RECOLECCION',fecha:'2027-01-04',hora:'10:00',zonaHoraria:'America/Mexico_City',tarifaCentavos:0,requiereConfirmacion:true,lugar:{nombre:'Local de prueba',direccion:'Dirección simulada'}},slot={hora:'10:00',entrega:delivery,totalCentavos:10000};
async function make(token,eo='EO021',shared=new Map(),options={}){
  let loc=new URL('https://ventas.scad.mx/'+(eo?'?eo='+eo:'')+(options.logoutDone?(eo?'&':'?')+'logoutDone=1':'')+(token?'#t='+token:'')),destination='',reloaded=false;
  loc.reload=()=>{reloaded=true};
  loc.assign=u=>destination=u;
  const storage=new Map(),nodes=new Map(),events={},docEvents={},cls=()=>({toggle(){},add(){},remove(){}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:id==='#identityMenu',innerHTML:'',style:{},classList:cls(),setAttribute(){},removeAttribute(){},close(){this.open=false},showModal(){this.open=true}});return nodes.get(id)};
  const document={querySelector:get,querySelectorAll:()=>[],documentElement:{clientWidth:1000},addEventListener:(k,f)=>docEvents[k]=f,visibilityState:'visible'};
  const fetch=async (url,opts)=>{const u=new URL(url),p=u.pathname.split('/').pop();let status=200,data;
    if(p==='venTiendas')data=[{codigoEO:'EO021',nombre:'MR. LEAN MEALS'},{codigoEO:'EO022',nombre:'Otro'}];
    if(p==='venCatalogo')data={codigoEO:'EO021',config:{nombreComercial:'MR. LEAN MEALS',logoUrl:'https://example.org/logo.png',pedidosHabilitados:true},items:[item,item2]};
    if(p==='venContexto'){
      const presented=opts.headers.Authorization?.replace('Bearer ','');
      options.contextCalls=(options.contextCalls||0)+1;
      assert.equal(u.searchParams.get('renovar'),'1');
      if(options.offline)throw Error('offline');
      if(presented==='wrong'||presented==='revoked'){status=403;data=null}
      else if(presented==='expired'){status=401;data=null}
      else data={codigoEO:'EO021',nombre:'Test Usuario',avatarUrl:'https://static.wixstatic.com/media/test.jpg',loginEmail:'test@example.invalid',puedeAdministrar:presented==='adm'||presented==='adm-pdv',puedeVender:presented==='pdv'||presented==='adm-pdv',codigoCliente:'CLI-ABCDEF1234',favoritos:[...favoriteIds],exp:Math.floor(Date.now()/1000)+28800,...(presented==='renewable'?{sessionToken:'renewed'}:{})};
      if(options.logoutDuring&&options.contextCalls===1)shared.delete('scad_ven_session_v1');
    }
    if(p==='venFavoritos'){const b=JSON.parse(opts.body);assert.equal(b.codigoEO,'EO021');if(b.marcado)favoriteIds.add(b.articuloId);else favoriteIds.delete(b.articuloId);data={articuloId:b.articuloId,marcado:b.marcado}}
    if(p==='venPedidos')data=[];
    if(p==='venVentaDirecta'){
      const b=JSON.parse(opts.body);assert.equal(b.codigoEO,'EO021');calls.push({p,b});
      if(b.operacion==='inicio')data={iniciado:true,puntos:[{id:'PDV_test',nombre:'Mi PDV',activo:true,ventaGeneral:true,ventaRegistrado:true}],stock:[{pdvId:'PDV_test',articuloId:'p1',cantidad:3}],productos:[item,item2],mediosPagoDirecto:['EFECTIVO']};
      if(b.operacion==='identificar')data={nombre:'Cliente prueba',codigoCliente:'CLI-ABCDEF1234'};
      if(b.operacion==='miQR')data={codigo:'V1.ABCDEF1234.t7y2no.AbCdEf0123456789',expira:Date.now()+180000};
      if(b.operacion==='venta'){assert.equal(b.medio,'EFECTIVO');assert.equal(b.confirmado,true);assert.equal(b.totalEsperado,10000);data={venta:{folio:'PDV-TEST',modo:b.modo,estado:'CONFIRMADA',medio:b.medio,lineas:[{titulo:item.titulo,cantidad:1,importeCentavos:10000}],totalCentavos:10000,fecha:new Date().toISOString(),fidelidad:{puntos:0,avances:[]}},contexto:{iniciado:true,puntos:[{id:'PDV_test',nombre:'Mi PDV',activo:true,ventaGeneral:true,ventaRegistrado:true}],stock:[{pdvId:'PDV_test',articuloId:'p1',cantidad:2}],productos:[item,item2],mediosPagoDirecto:['EFECTIVO']}};}
      if(['historial','misCompras'].includes(b.operacion))data={ventas:[],siguiente:null};
    }
    if(p==='venEntregaOpciones'){assert.equal(JSON.parse(opts.body).codigoEO,'EO021');data={modalidades:['RECOLECCION'],lugares:[{id:'L1',nombre:'Local de prueba',direccion:'Dirección simulada',latitud:20,longitud:-100}],minFecha:'2027-01-04',maxFecha:'2027-02-03',zonaHoraria:'America/Mexico_City'};}
    if(p==='venDisponibilidad'){const b=JSON.parse(opts.body);assert.equal(b.entrega.lugarId,'L1');assert.equal(b.entrega.fecha,delivery.fecha);data={franjas:[slot]};}
    if(p==='venReservarEntrega'){const b=JSON.parse(opts.body);calls.push({p,b});assert.equal(b.entrega.hora,'10:00');data={reservaId:'reserva-123',expiraUtc:'2027-01-04T15:10:00Z',entrega:delivery,subtotalCentavos:10000,totalCentavos:10000};}
    if(p==='venCrearPedido'){const b=JSON.parse(opts.body);calls.push({p,b});assert.equal(b.reservaId,'reserva-123');assert.equal(b.requestId,calls.find(x=>x.p==='venReservarEntrega').b.requestId);data={folio:'VEN-TEST'};}
    if(p==='venLiberarEntrega')data={liberada:true};

    return {ok:status===200,status,json:async()=>status===200?{ok:true,data}:{ok:false,code:status===401?'SESSION_EXPIRED':'EO_MISMATCH',mensaje:'Otra EO'}}};
  const localStorage={setItem:(k,v)=>shared.set(k,v),getItem:k=>shared.get(k)||null,removeItem:k=>shared.delete(k)};
  const context={document,URL,URLSearchParams,Intl,location:loc,history:{replaceState(){}},localStorage,sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k)},fetch,crypto:require('node:crypto').webcrypto,setTimeout:()=>0,clearTimeout:()=>{},window:{localStorage,innerHeight:700,addEventListener:(k,f)=>events[k]=f,removeEventListener(){}},console};
  vm.createContext(context);vm.runInContext(code+'\n;globalThis.test={boot,cards,openDetail,articleDescription,descriptionMarkup,descriptionButton,openDescription,closeDescription,setFavorite,setView,searchCatalog,toggleFavorite,canOperate,identity:()=>identity,eo:()=>eo,add,showCart,startCheckout,modeChanged,querySlots,showQuote,reserveSlot,submitOrder,cartCount,login,refreshContext,api,token:()=>token,go,canSell,qrMatrix,showMyQR,loadDirect,addDirectLine,setDirectMode,verifyDirectBuyer,confirmDirectSale,sendDirectSale,loadDirectHistory};',context);
  await context.test.boot();return {t:context.test,get,storage,shared,events,docEvents,reloaded:()=>reloaded,destination:()=>destination};
}
(async()=>{
assert(/\.photo \.favorite\{position:absolute;right:8px;top:8px/.test(css));
assert(/id="adminPanel" hidden>Panel<\/button>/.test(idx));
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
x=await make('usu');assert.equal(x.get('#directSaleTab').hidden,true);assert.equal(x.t.canSell(),false);await x.t.go('cuenta');await x.t.showMyQR();assert.match(x.get('#buyerQR').innerHTML,/QR de identificación/);assert.equal(x.t.qrMatrix('V1.ABCDEF1234.t7y2no.AbCdEf0123456789').length,29);
x=await make('adm');assert.equal(x.get('#directSaleTab').hidden,true);
x=await make('pdv');assert.equal(x.get('#directSaleTab').hidden,false);assert.equal(x.get('#adminPanel').hidden,true);await x.t.go('venta');assert.match(x.get('#app').innerHTML,/Mi PDV/);assert.match(x.get('#app').innerHTML,/3 disp\./);assert.doesNotMatch(x.get('#app').innerHTML,/Segundo artículo/);assert.doesNotMatch(x.get('#app').innerHTML,/Transferencia bancaria/);
x.t.setDirectMode('REGISTRADO');await x.t.verifyDirectBuyer('CLI-ABCDEF1234');assert.match(x.get('#app').innerHTML,/Cliente prueba/);
x.t.setDirectMode('GENERAL');x.get('#directItem').value='p1';x.get('#directCount').value='1';x.t.addDirectLine({preventDefault(){}});x.get('#directMethod').value='EFECTIVO';x.get('#directPaid').checked=true;await x.t.confirmDirectSale({preventDefault(){}});assert.match(x.get('#app').innerHTML,/PDV-TEST/);assert.equal(x.storage.has('scad_ven_pdv_pending'),false);assert.equal(calls.filter(x=>x.p==='venVentaDirecta'&&x.b.operacion==='venta').at(-1).b.codigoCliente,'');
x=await make('adm-pdv');assert.equal(x.get('#directSaleTab').hidden,false);assert.equal(x.get('#adminPanel').hidden,false);
console.log('Pruebas cliente simuladas OK: identidad, ausencia de selector/banner, corazón en esquina, descripción, detalle, USU/ADM, filtro, persistencia, aislamiento por EO, checkout, reserva y creación de pedido');
})().catch(e=>{console.error(e);process.exit(1)});
