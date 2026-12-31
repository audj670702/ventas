# SCaD VENTAS · Cliente web

APP `VEN` · v0.1.3 · Validación operativa. Dominio: `ventas.scad.mx`.

Primera interfaz conectada a los contratos HTTP de Wix y al registro/autenticación SYS. No hay datos de demostración ni pagos. La APP VEN está habilitada en SYS. El catálogo puede consultarse públicamente; el carrito, la solicitud de pedido y el historial requieren registro USU activo y contexto de la EO verificados por el backend. El pago electrónico y la fidelidad aún no son operativos. GitHub Pages publica automáticamente desde main; despliegue autorizado para validar registro y pedidos. No utilizar para cobros reales; manifiesto y distribución PWA común pendientes.

No contiene datos privados, credenciales ni lógica de autorización de backend.
### v0.1.3
Identidad por EO mediante `?eo=EOxxx`; sin selector de comercios ni banner secundario. Favoritos persistentes por USU y EO, filtro combinado con búsqueda; opción Panel para ADM según contexto backend; descripción en tarjeta y detalle. Pruebas del cliente: `node tests/client.test.cjs` (entorno simulado). Backend Wix publicado; catálogo real de EO021 aún sin artículos.

### v0.1.4-dev (no publicado)
Checkout con modalidades configuradas por EO, establecimiento o domicilio georreferenciado, fecha y horas disponibles, cotización del servidor, retención (hasta 10 min) y solicitud de pedido. Mapa aislado compartido con panel; sin cuenta cartográfica del comprador. Recuperación de reserva por ID opaco en sessionStorage, sin domicilio persistido en navegador. Estado de entrega en Mis pedidos. Productos y servicios en pedidos separados durante piloto. No reserva inventario ni habilita cobros. Requiere el backend Wix de checkout y su esquema CMS antes del despliegue; no publicar desde main sin autorización y validación conjunta. Suite simulada: node tests/client.test.cjs.
