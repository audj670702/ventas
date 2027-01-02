const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname==='/'?'index.html':new URL(req.url,'http://localhost').pathname.slice(1);
 if(!['index.html','app.js','styles.css'].includes(name)){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html;charset=utf-8'});res.end(fs.readFileSync(path.join(root,name)));
});
const items=[{id:'p1',titulo:'Producto uno',tipo:'PRODUCTO',descripcion:'Descripción del producto uno.',precioCentavos:10000,existencia:10,activo:true},{id:'p2',titulo:'Producto dos',tipo:'PRODUCTO',descripcion:'Descripción del producto dos.',precioCentavos:15000,existencia:4,activo:true},{id:'p3',titulo:'Agotado',tipo:'PRODUCTO',descripcion:'Sin stock',precioCentavos:9000,existencia:0,activo:true}];
const entrega={modalidad:'RECOLECCION',fecha:'2027-01-04',hora:'10:00',zonaHoraria:'America/Mexico_City',tarifaCentavos:0,requiereConfirmacion:true,lugar:{nombre:'Recogida',direccion:'Dirección simulada'}};
const reservation={reservaId:'fixture-hold',expiraUtc:'2027-01-04T16:00:00Z',subtotalCentavos:10000,totalCentavos:10000,entrega};
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 try{
  for(const viewport of [{width:1200,height:850},{width:390,height:844}]){
   const ctx=await browser.newContext({viewport}),page=await ctx.newPage(),calls=[],errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===base)return route.continue();
    if(u.origin!=='https://www.scad.mx'||!u.pathname.startsWith('/_functions/'))return route.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type, authorization','content-type':'application/json'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
    const p=u.pathname.split('/').pop(),body=route.request().postData(),b=body?JSON.parse(body):null;let data;
    calls.push({p,b});
    if(p==='venContexto')data={codigoEO:'EO021',nombre:'USUARIO DE PRUEBA',codigoCliente:'CLI-FIXTURE',loginEmail:'fixture@example.invalid',puedeAdministrar:true,puedeVender:false,favoritos:[],exp:Math.floor(Date.now()/1000)+7200};
    else if(p==='venCatalogo')data={codigoEO:'EO021',config:{nombreComercial:'COMERCIO DE PRUEBA',pedidosHabilitados:true},items};
    else if(p==='venEntregaOpciones')data={modalidades:['RECOLECCION'],lugares:[{id:'L1',nombre:'Recogida',direccion:'Dirección simulada',latitud:20,longitud:-100}],minFecha:'2027-01-04',maxFecha:'2027-02-03',zonaHoraria:'America/Mexico_City'};
    else if(p==='venDisponibilidad')data={franjas:[{hora:'10:00',totalCentavos:10000,entrega}]};
    else if(p==='venReservarEntrega')data=reservation;
    else if(p==='venCrearPedido')data={folio:'VEN-FIXTURE'};
    else if(p==='venPedidos')data=[];
    else if(p==='venVentaDirecta'&&b?.operacion==='misCompras')data={ventas:[],siguiente:null};
    else throw Error('Ruta no simulada: '+p);
    return route.fulfill({status:200,headers,body:JSON.stringify({ok:true,data})});
   });
   await page.goto(base+'/?eo=EO021#t=fixture-only');
   await page.getByRole('heading',{name:'Producto uno'}).waitFor();
   assert.equal(await page.locator('nav #adminPanel,nav [data-page="cuenta"]').count(),0);
   await page.getByRole('button',{name:'Menú de cuenta: USUARIO DE PRUEBA'}).click();
   assert.equal(await page.locator('#identityMenu').isVisible(),true);
   assert.equal(await page.locator('#identityMenu').getByRole('button',{name:'Panel',exact:true}).isVisible(),true);
   assert.equal(await page.locator('#identityMenu').getByRole('button',{name:'Mi cuenta',exact:true}).isVisible(),true);
   assert.equal(await page.locator('#identityMenu svg').count(),3);
   assert.equal(await page.locator('#identityEmail').evaluate(el=>getComputedStyle(el).fontSize),'11px');
   assert.equal(await page.locator('#identityMenu').getByText('USUARIO DE PRUEBA',{exact:true}).count(),0);
   await page.locator('#identityMenu').getByRole('button',{name:'Mi cuenta',exact:true}).click();
   await page.getByRole('heading',{name:'Mi cuenta',exact:true}).waitFor();
   assert.equal(await page.locator('#identityMenu').isVisible(),false);
   await page.getByRole('button',{name:'Catálogo',exact:true}).click();
   // The two actions fit horizontally at desktop and stack at narrow width without card overflow.
   const layout=await page.locator('.card .product-actions').evaluateAll(els=>els.map(el=>({width:el.clientWidth,scroll:el.scrollWidth,grid:getComputedStyle(el).gridTemplateColumns})));
   assert(layout.every(x=>x.scroll<=x.width+1));
   const one=page.locator('.card').filter({has:page.getByRole('heading',{name:'Producto uno'})}),two=page.locator('.card').filter({has:page.getByRole('heading',{name:'Producto dos'})});
   assert.equal(await page.locator('.card').filter({has:page.getByRole('heading',{name:'Agotado'})}).getByRole('button',{name:'Comprar',exact:true}).count(),0);
   await two.getByRole('button',{name:'+ Agregar al carrito',exact:true}).click();
   assert.equal(await page.locator('#count').textContent(),'1');
   await one.getByRole('button',{name:'Comprar',exact:true}).click();
   await page.locator('#delivery-mode').waitFor();
   assert.equal(await page.locator('#modal').getByRole('heading',{name:'Comprar',exact:true}).isVisible(),true);
   assert.equal(await page.locator('#modal').getByText('Producto dos',{exact:true}).count(),0);
   assert.deepEqual(calls.filter(c=>c.p==='venEntregaOpciones').at(-1).b.lineas,[{id:'p1',cantidad:1}]);
   await page.getByRole('button',{name:'Aumentar cantidad'}).click();
   await page.locator('#delivery-mode').waitFor();assert.deepEqual(calls.filter(c=>c.p==='venEntregaOpciones').at(-1).b.lineas,[{id:'p1',cantidad:2}]);
   await page.getByRole('button',{name:'Disminuir cantidad'}).click();
   await page.locator('#delivery-mode').waitFor();
   await page.locator('#delivery-mode').selectOption('RECOLECCION');
   await page.locator('#delivery-place').selectOption('L1');
   await page.locator('#delivery-date').fill('2027-01-04');
   await page.getByRole('button',{name:'Consultar horarios'}).click();
   await page.locator('#delivery-hour').selectOption('10:00');
   await page.getByRole('button',{name:'Reservar horario'}).click();
   await page.getByRole('heading',{name:'Confirmar compra'}).waitFor();
   assert.deepEqual(calls.filter(c=>c.p==='venReservarEntrega').at(-1).b.lineas,[{id:'p1',cantidad:1}]);
   await page.getByRole('button',{name:'Solicitar pedido'}).click();
   await page.getByRole('heading',{name:'Mis pedidos'}).waitFor();
   assert.equal(await page.locator('#count').textContent(),'1');
   await page.locator('#cart').click();
   assert.equal(await page.locator('#modal').getByText('Producto dos',{exact:true}).isVisible(),true);
   assert.equal(await page.locator('#modal').getByText('Producto uno',{exact:true}).count(),0);
   assert.deepEqual(errors,[]);
   console.log('Compra individual verificada en Chromium', viewport.width+' × '+viewport.height);
   await ctx.close();
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
