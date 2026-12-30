const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(__dirname+'/../app.js','utf8').replace(/\bboot\(\);\s*$/,'');
const css=fs.readFileSync(__dirname+'/../styles.css','utf8'),idx=fs.readFileSync(__dirname+'/../index.html','utf8');
const item={id:'p1',titulo:'Artículo de prueba',tipo:'PRODUCTO',descripcion:'Descripción completa de prueba',precioCentavos:10000,existencia:10,activo:true},item2={...item,id:'p2',titulo:'Segundo artículo'};
let favoriteIds=new Set();
async function make(token,eo='EO021'){
  let loc=new URL('https://ventas.scad.mx/'+(eo?'?eo='+eo:'')+(token?'#t='+token:'')),destination='';
  loc.assign=u=>destination=u;
  const storage=new Map(),nodes=new Map(),cls=()=>({toggle(){},add(){},remove(){}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:false,innerHTML:'',style:{},classList:cls(),setAttribute(){},removeAttribute(){},close(){this.open=false},showModal(){this.open=true}});return nodes.get(id)};
  const document={querySelector:get,querySelectorAll:()=>[]};
  const fetch=async (url,opts)=>{const u=new URL(url),p=u.pathname.split('/').pop();let status=200,data;
    if(p==='venTiendas')data=[{codigoEO:'EO021',nombre:'MR. LEAN MEALS'},{codigoEO:'EO022',nombre:'Otro'}];
    if(p==='venCatalogo')data={codigoEO:'EO021',config:{nombreComercial:'MR. LEAN MEALS',logoUrl:'https://example.org/logo.png',pedidosHabilitados:true},items:[item,item2]};
    if(p==='venContexto'){if(token==='wrong'){status=403;data=null}else data={codigoEO:'EO021',nombre:'Test',puedeAdministrar:token==='adm',favoritos:[...favoriteIds]}}
    if(p==='venFavoritos'){const b=JSON.parse(opts.body);assert.equal(b.codigoEO,'EO021');if(b.marcado)favoriteIds.add(b.articuloId);else favoriteIds.delete(b.articuloId);data={articuloId:b.articuloId,marcado:b.marcado}}
    if(p==='venPedidos')data=[];
    return {ok:status===200,status,json:async()=>status===200?{ok:true,data}:{ok:false,code:'EO_MISMATCH',mensaje:'Otra EO'}}};
  const context={document,URL,URLSearchParams,Intl,location:loc,history:{replaceState(){}},sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k)},fetch,crypto:require('node:crypto').webcrypto,setTimeout:()=>0,clearTimeout:()=>{},console};
  vm.createContext(context);vm.runInContext(code+'\n;globalThis.test={boot,cards,openDetail,setFavorite,setView,searchCatalog,toggleFavorite,canOperate,identity:()=>identity,eo:()=>eo};',context);
  await context.test.boot();return {t:context.test,get,storage,destination:()=>destination};
}
(async()=>{
assert(/\.photo \.favorite\{position:absolute;right:8px;top:8px/.test(css));
assert(/id="adminPanel" hidden>Panel<\/button>/.test(idx));
let x=await make('');assert.equal(x.get('#brandName').textContent,'MR. LEAN MEALS');assert.equal(x.get('#brandLogo').src,'https://example.org/logo.png');assert.equal(x.get('#adminPanel').hidden,true);
assert(!x.get('#app').innerHTML.includes('<select'));assert(!x.get('#app').innerHTML.includes('class="hero"'));assert(x.t.cards().includes('class="description"'));assert(x.t.cards().includes('♡'));assert(x.t.cards().includes('data-id="p1"'));
x.t.openDetail('p1');assert(x.get('#modal').innerHTML.includes(item.descripcion));await x.t.toggleFavorite('p1');assert(x.destination().includes('/sys-autenticacion?'));assert(x.destination().includes('EO021'));
x=await make('usu');assert.equal(x.get('#adminPanel').hidden,true);await x.t.setFavorite('p1',true);assert(favoriteIds.has('p1'));assert(x.t.cards().includes('♥'));
x.t.setView(true);assert(!x.t.cards().includes('Segundo artículo'));x.t.searchCatalog('Segundo');assert(x.t.cards().includes('No hay favoritos'));x.t.searchCatalog('');x.t.setView(false);assert(x.t.cards().includes('Segundo artículo'));
x=await make('usu');assert(x.t.cards().includes('♥'));await x.t.setFavorite('p1',false);assert(!favoriteIds.has('p1'));
x=await make('adm');assert.equal(x.get('#adminPanel').hidden,false);x.get('#adminPanel').onclick();assert.equal(x.destination(),'https://www.scad.mx/panel-ventas?scadEO=EO021');
x=await make('wrong');assert.equal(x.t.identity(),null);assert.equal(x.t.eo(),'EO021');assert.equal(x.get('#adminPanel').hidden,true);
x=await make('','');assert(x.get('#app').innerHTML.includes('Abre el enlace de tu comercio'));assert(!x.get('#app').innerHTML.includes('<select'));
console.log('Pruebas cliente simuladas OK: identidad, ausencia de selector/banner, corazón en esquina, descripción, detalle, USU/ADM, filtro, persistencia, aislamiento por EO');
})().catch(e=>{console.error(e);process.exit(1)});
