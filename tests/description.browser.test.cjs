const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const long='Primera línea extensa de descripción que debe truncarse visualmente en la tarjeta, pero presentarse completa en el modal.\n\n**Información nutricional:**\n- Proteína: 38 g\n- Carbohidratos: 52 g\n'+Array.from({length:40},(_,i)=>'Detalle adicional '+(i+1)+': contenido de prueba.').join('\n')+'\n<script>window.inyectado=true</script>\nÚltima línea.';
const products=Array.from({length:12},(_,i)=>({id:'p'+i,titulo:'ARTÍCULO '+(i+1),descripcion:i===2?'':'**ARTÍCULO '+(i+1)+'**\n\n'+long,tipo:'PRODUCTO',precioCentavos:15000,existencia:4,activo:true}));
const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  if(!['index.html','app.js','styles.css'].includes(name)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');
  res.end(fs.readFileSync(path.join(root,name)));
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:780},hasTouch:true});
    await page.route('https://www.scad.mx/_functions/**',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({ok:true,data:{codigoEO:'EO021',config:{nombreComercial:'Comercio simulado',pedidosHabilitados:true},items:products}})}));
    await page.goto('http://127.0.0.1:'+server.address().port+'/?eo=EO021');
    await page.locator('.card').first().waitFor();
    assert.equal(await page.locator('.description-empty').count(),1);
    assert.equal(await page.locator('.description-preview').first().textContent(),long.split('\n')[0]);
    assert(await page.locator('.description-preview').first().evaluate(e=>e.scrollWidth>e.clientWidth));
    const trigger=page.locator('.card').nth(3).locator('.description'),dialog=page.locator('#descriptionModal'),content=dialog.locator('.description-content');
    async function verify(){
      assert(await dialog.isVisible());
      const r=await dialog.boundingBox(),v=page.viewportSize(),card=await trigger.locator('..').locator('..').boundingBox();
      assert(r.x>=11&&r.x+r.width<=v.width-11&&r.y>=11&&r.y+r.height<=v.height-11,JSON.stringify({r,v}));
      assert(r.x<card.x+card.width&&r.x+r.width>card.x,'modal fuera de la tarjeta');
      assert(await content.evaluate(e=>e.scrollHeight>e.clientHeight));
      assert((await content.textContent()).includes('Última línea.'));
      assert.equal(await content.locator('strong').first().textContent(),'Información nutricional:');
      assert.equal(await content.locator('script').count(),0);
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    }
    await trigger.click();await verify();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    await trigger.click();await page.mouse.click(5,5);await dialog.waitFor({state:'hidden'});assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    await page.setViewportSize({width:390,height:720});await trigger.scrollIntoViewIfNeeded();await trigger.tap();await verify();
    await content.evaluate(e=>e.scrollTop=e.scrollHeight);assert(await content.evaluate(e=>e.scrollTop>0));
    await dialog.getByRole('button',{name:'Cerrar descripción'}).click();await dialog.waitFor({state:'hidden'});assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    await page.locator('.product-title').first().click();assert(await page.locator('#modal').isVisible());assert(!(await dialog.isVisible()));await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    assert.equal(await page.locator('.favorite').count(),12);
    await page.locator('input[type=search]').fill('ARTÍCULO 1');assert(await page.locator('.card').count()<products.length);
    console.log('Prueba navegador OK: línea truncada, modal anclado en escritorio y móvil, contenido completo desplazable, cierre exterior/Escape/botón, detalle original, búsqueda y XSS.');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
