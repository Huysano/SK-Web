# SK Web

## Abrir las aplicaciones

| Aplicación | Acceso directo |
| --- | --- |
| SK Admin | [Abrir SK Admin](https://controlesmineras.github.io/SK-Web/) |
| Análisis de datos | [Abrir Análisis de datos](https://controlesmineras.github.io/SK-Web/analisis/) |
| Plaza Blending | [Abrir Plaza Blending](https://controlesmineras.github.io/SK-Web/plaza/) |
| DESMIN | [Abrir DESMIN](https://controlesmineras.github.io/SK-Web/desmin/) |
| Sostenimiento | [Abrir Sostenimiento](https://controlesmineras.github.io/SK-Web/sostenimiento/) |
| Selectivos | [Abrir Selectivos](https://controlesmineras.github.io/SK-Web/selectivos/) |

Sistema web de inventario y control de activos SK 3.7.

Primera etapa: aplicación local-first para tablet con Personal, registro de activos fijos, novedades administrativas y consumo de repuestos YT/Columnas. La operación se almacena en IndexedDB para funcionar sin conexión; un servicio privado sincroniza automáticamente con Google Drive `appDataFolder` sin solicitar una cuenta de Google al operario.

## Servicio central e historial

La central admite dos configuraciones. Con un solo archivo, `Code.gs` administra los JSON de Drive y el archivador independiente puede generar copias SQLite. Para actualizar una instalación de ese tipo se reemplaza el contenido de `Código.gs` y se actualiza la implementación web existente.

La comprobación `adminWhoAmI` conserva el documento del usuario y el indicador `principal` de la cuenta principal. Esto mantiene la identidad del login durante la validación posterior a la sincronización, sin cambiar las comprobaciones de seguridad del frontend. Para activar esta corrección, actualiza `backend/apps-script/Code.gs` y publica una nueva versión de la implementación existente de Apps Script; publicar GitHub Pages no actualiza el backend.

La configuración con historial integrado utiliza también `OperacionHistorial.gs`, `Historial.gs` y `MotorHistorial.gs`. Para instalar o actualizar ese servicio, usa el [paquete completo](backend/archivo-inventario/SK-Web-Apps-Script.zip) y sus [instrucciones](backend/archivo-inventario/README.md).

Con el historial integrado y el recorte activo, el JSON conserva Personal, catálogo, saldos, fichas de activos con su estado vigente, registros de los últimos siete días y operaciones todavía abiertas. El historial completo se consulta en SQLite por fechas y páginas. Las consultas mantienen los permisos de cada aplicación y no vuelven a guardar el archivo completo en el dispositivo.

El primer corte conserva los saldos registrados. Los conteos físicos y sus diferencias se registran desde **SK Web → Inventario de bodega**, con rol Administrador. El archivado comprueba la copia antes de retirar registros del JSON; mantiene los préstamos abiertos, traslados sin recibir y controles de reintentos. Los pendientes locales se conservan al actualizar.

Publicar las apps en GitHub Pages no instala el servicio de Google ni ejecuta el corte. Con el servicio anterior siguen disponibles las listas locales; las consultas que requieren el módulo nuevo solicitan su actualización. Una vez activado el corte, todas las apps deben usar esta versión o una posterior.

## Estado
- Interfaz inicial: implementada.
- Almacenamiento local IndexedDB: implementado.
- Operación offline entre módulos: implementada.
- Sincronización automática mediante puente Apps Script: implementada; pendiente desplegar el servicio y pegar su URL en `sync-config.js`.
- Prueba alternativa con Google Sheets: prevista posteriormente.

Proyecto estudiado, diseñado y desarrollado por **Nelson Castellanos C.-Huy Sano**.

## Bodega DESMIN

La [aplicación DESMIN](https://controlesmineras.github.io/SK-Web/desmin/) abre directamente la bodega. Comparte Personal, criterios y fichas de activos. Guarda las cantidades y movimientos en `sk-web-desmin.json`, con acceso, cola local y caché propios. Excluye EPP y repuestos de Mecánica (YT y Columna). Los activos fijos se trasladan con su misma ficha.

1. Publicar una nueva versión de la implementación central existente en Apps Script con [Code.gs](backend/apps-script/Code.gs). Conservar la URL y las propiedades de la implementación. Publicar los archivos web por sí solo no cambia el servicio de Google.
2. Actualizar SK Admin y Plaza Blending con el engranaje, sin borrar datos. Sincronizar Plaza. El botón DESMIN verifica que el servicio ya admita este destino.
3. Ingresar con el administrador principal o generar un enlace desde SK Admin → Usuarios de DESMIN. Los roles son Bodeguero/a, Auxiliar y Administrador. La primera descarga requiere internet.
4. Para enviar elementos, usar Plaza Blending → Hacer registros → Traslado a bodegas → DESMIN. Confirmar en Plaza y sincronizar DESMIN. Revisar Consultar movimientos → Ingresos → Desde Plaza B. No registrar un segundo ingreso manual.
5. Para registrar o corregir existencias, el administrador usa SK Web → Hacer registros → Inventario de bodega → DESMIN. Las entregas comunes a empleados de DESMIN no alimentan esta bodega.
6. Para devolver elementos confirmados, usar Enviar a Plaza desde DESMIN. La sincronización descuenta en DESMIN y registra el ingreso en Plaza. Conservar los pendientes hasta recibir la confirmación.

## Plaza Blending

La aplicación operativa independiente vive en `/plaza/` y comparte `sk-web-central.json` con SK Web. El servidor limita Plaza a lectura operativa y escritura exclusiva de ingresos y entregas.


## Enlaces → Documentos de Drive

Con una sesión en línea de SK Web, el administrador maestro y los administradores pueden navegar por las carpetas conectadas, previsualizar PDF, JPG y PNG, descargar y subir archivos. Los documentos, hojas, presentaciones y dibujos de Google se descargan como PDF. El límite por archivo es de 8 MB. No se sobrescriben ni se eliminan archivos. Las cargas se guardan con la cuenta que ejecuta la central.

1. Actualiza la implementación web existente de Apps Script con `backend/apps-script/Code.gs`, ejecutada como su titular. Se utiliza el permiso de Drive que ya requiere la central.
2. En la cuenta propietaria, comparte solo las carpetas de documentos con esa cuenta central como **Editor**. Mantén el acceso general **Restringido**.
3. El administrador maestro puede seleccionar **Configuración → Buscar carpetas compartidas** para ACTAS, OFICIOS, Formatos e INFORMES DE GESTIÓN. También puede pegar enlaces de carpetas, uno por línea. Verifica la cuenta propietaria y pulsa **Guardar carpetas**.
4. Para desconectar, desmarca las carpetas y guarda. La operación conserva los documentos originales. El permiso de Google Drive se retira por separado desde la cuenta propietaria.

Las carpetas quedan en las propiedades privadas del proyecto. El servidor verifica la sesión y la ruta en cada operación. No sigue accesos directos ni permite navegar fuera de las carpetas seleccionadas. El explorador no guarda documentos en la cola offline. Pruebas locales con datos simulados mediante `node --test scripts/test-admin-drive.cjs`.

## Consulta de documentos en Admin

Hacer consultas → Consultar documentos · Actas y oficios muestra los registros existentes en una pantalla de solo lectura. Incluye un selector ACTAS/OFICIOS, con ACTAS seleccionado inicialmente, búsqueda por número (exacto), área, motivo, asunto o destinatario, y fechas desde/hasta opcionales e inclusivas. Las actas se ordenan por consecutivo de mayor a menor; los oficios, por fecha de origen del más antiguo al más reciente (los que no tienen fecha aparecen al final). Se usa la fecha del documento, no la de carga o sincronización. Limpiar filtros conserva el tipo seleccionado. Las actas anteriores sin campo tipo siguen apareciendo como actas.

Cada resultado muestra número, fecha y los datos propios del tipo, además de Abrir acta/oficio cuando tiene un enlace HTTP(S) válido. Sin enlace o con enlace inválido se informa claramente. La consulta no permite editar ni crear documentos; el registro existente permanece en Hacer registros. Está disponible para el administrador principal y los auxiliares, con la sesión habitual. Lee la misma base local y se actualiza tras sincronizar; consultar registros funciona sin conexión, pero abrir enlaces externos puede requerir internet. No cambia la numeración, el almacenamiento ni Code.gs.


## Corrección de Consultar personal

La consulta crea su pantalla al cargar el módulo por primera vez, incluso si el evento de carga de la página ya ocurrió. Usa la conexión local declarada por app.js, conserva búsqueda por nombre/documento y los demás datos del colaborador, excluye registros eliminados y sigue siendo de solo lectura. Muestra el estado de carga o un error con posibilidad de reintento; se actualiza al quedar lista la base o terminar la sincronización. Un fallo de descarga del módulo permite reintentar desde el menú. No requiere cambios en Code.gs ni modifica fichas.


## Sincronización de colaboradores entre dispositivos

Plaza envía automáticamente los colaboradores después de guardarlos localmente. Conserva las ediciones pendientes ante fallas de red y las sincroniza antes de enviar entregas o ingresos. Las consultas de personal y la pantalla de inicio comprueban cambios cada minuto mientras la aplicación está visible, al volver a ella y al abrir la consulta (con un mínimo de 30 segundos entre intentos). La actualización periódica no interrumpe formularios de entrega, ingreso o edición de colaboradores. Admin también vuelve a consultar al regresar a la pestaña.

Los clientes solicitan una copia completa mientras el servicio no anuncie `collaboratorRevisionsV1`. Esto evita el antiguo «sin cambios» cuando una edición desde Plaza actualizaba una ficha sin cambiar la fecha global. La sincronización manual siempre solicita una copia completa. Por ello, la corrección del cliente funciona con el servicio Apps Script anterior.

`backend/apps-script/Code.gs` incluye una mejora adicional: cada modificación de un colaborador o de su acceso incrementa la revisión compartida y devuelve su fecha de modificación. Admin y Plaza pueden entonces reutilizar revisiones de forma segura. Publicar GitHub Pages **no despliega Apps Script**: para activar esta optimización del servidor hay que actualizar Code.gs y su implementación web por separado. No se necesita ese despliegue para que los clientes corregidos vuelvan a recibir las fichas.

Validación: pruebas automatizadas con bases sintéticas, ediciones desde dos Plazas, recepción en otra Plaza/Admin, compatibilidad con revisiones antiguas, revisión monotónica, conexión fallida, reintentos sin duplicar movimientos y edición local durante un envío. No se modificaron registros de producción para estas pruebas.

## Inventarios y ajustes de saldos

Los inventarios y ajustes directos se realizan únicamente con rol Administrador en SK Web.
Plaza Blending, Producción, DESMIN, Sostenimiento y Selectivos conservan sus movimientos y consultas.

- **Hacer registros → Inventario de bodega:** elegir bodega, consultar saldos y registrar la cantidad física o una diferencia positiva o negativa. Las filas vacías no se cuentan; cero sí es un conteo.
- **Criterios de inventario → Bodega:** ajuste individual por cantidad física o diferencia.
- **Historial:** saldo anterior, conteo, diferencia, fecha y administrador. Los activos fijos se controlan por ficha; no admiten cantidades manuales.
- El borrador se conserva en el equipo. Consultar saldos y confirmar el inventario requiere conexión. Si otro movimiento cambia un saldo, revisar el conteo antes de volver a guardar.
- Los reintentos usan el mismo recibo. Un inventario se confirma completo en su bodega.
- Un conteo completo de un inventario de repuestos genera una referencia para **Entre inventarios** en Producción. Los ajustes parciales no cierran ese período.
- Los ajustes anteriores pendientes se conservan para revisión. Producción permite consultar y exportar aperturas, borradores y conteos anteriores.

**Activación:** actualizar `backend/apps-script/Code.gs` y publicar una nueva versión de la implementación existente, conservando la URL y las propiedades. Después, pulsar **Actualizar app** en cada aplicación. GitHub Pages no actualiza el servicio de Apps Script.

## Activos cuyo criterio no usa serial

En Admin, si el criterio de la clase tiene «Usa serial» desactivado, el alta y la edición permiten dejar vacíos serial y marca anterior. Se mantienen el ID del registro, el número de clase y la identificación interna correspondiente. Si se proporciona un serial, sigue comprobándose que no esté duplicado.

La misma condición se aplica al validar las altas del administrador y del auxiliar en el servidor. Para aceptar estos registros al sincronizar es necesario copiar la versión actual de `backend/apps-script/Code.gs` a Apps Script y actualizar su implementación web; la publicación de GitHub Pages por sí sola no despliega ese servidor. Las pruebas cubren criterios con/sin serial, el cambio de criterio y alta en un mismo envío, duplicados y rechazo de un criterio ajeno a la clase.

## Accesorios opcionales de activos fijos

En Criterios de inventario, «Permite registrar accesorios» aparece solo al activar «Es activo fijo». Se deja desactivado inicialmente. Para una clase habilitada, la ficha de cada activo muestra «¿Trae accesorios?» con Sin especificar / Sí / No. Responder y describir accesorios es opcional. Sí permite añadir descripciones independientes con «+ Agregar accesorio» y quitarlas. Las filas vacías se omiten. Cada descripción conserva un ID propio dentro del activo; no crea activos ni saldos adicionales.

Funciona al crear y al editar activos existentes y se guarda en la misma operación local del activo. Consultar activos fijos muestra los accesorios registrados. Desactivar la opción del criterio oculta la captura sin borrar accesorios existentes; siguen disponibles en la consulta. Se mantienen los permisos actuales de edición de activos.

Code.gs incluye los accesorios en la comprobación de reintentos de altas de auxiliares y admite huellas anteriores solo cuando las descripciones no cambiaron. Debe actualizarse la implementación web de Apps Script para activar esta comprobación; la publicación de Admin no despliega ese servidor.

## Serial obligatorio y ayuda en la ficha

Cuando el criterio usa serial, Admin exige completar Serial aunque se ingrese marca anterior. Admite el serial real o, como únicas descripciones de ausencia o ilegibilidad, «No trae» y «No visible». No acepta dejarlo vacío, espacios, «No aplica» ni las descripciones anteriores como «Sin serial» o «Serial ilegible». Los seriales reales conservan su formato libre y el control de duplicados; los dos textos permitidos pueden repetirse entre equipos. Mayúsculas y espacios de esos dos textos se normalizan al guardar desde Admin.

La “i” junto al campo despliega la explicación. «No trae» indica ausencia de serial; «No visible» incluye que no se vea o no se pueda leer. La marca anterior es opcional y no sustituye el serial. Las columnas y las clases cuyo criterio no usa serial pueden dejar ambos campos vacíos.

No se modifican los registros almacenados automáticamente. Al editar una ficha con la antigua excepción serialStatus, el formulario presenta «No trae» o «No visible» para guardarlo como texto. Los registros históricos permanecen consultables; las altas y ediciones deben cumplir la regla vigente.

Code.gs aplica la misma validación para administrador, auxiliar e ingresos de Plaza. Para activarla en el servidor hay que copiar `backend/apps-script/Code.gs` a Apps Script y actualizar la implementación web existente; publicar GitHub Pages no despliega ese servidor.

## Confirmación de marca anterior

La ficha incluye «¿Tiene marca anterior?», desmarcada al crear un activo. Al marcarla muestra MARCA ANTERIOR y exige un valor no vacío; al desmarcarla oculta el campo y permite guardar sin marca anterior. Desmarcar y volver a marcar conserva el texto en curso; guardar desmarcado elimina ese valor de la ficha. Al editar, una marca anterior existente activa la casilla automáticamente. Los auxiliares conservan la consulta sin edición.

Se utiliza el campo existente `marcaPrevia`; el estado de la casilla se deduce de su contenido y no agrega campos al servidor. No altera el número de marca actual de YT/columnas ni la regla del serial. Esta casilla no requiere otro cambio en Code.gs; sigue pendiente aplicar la versión del servidor indicada en el ajuste anterior de serial.

## Permisos de auxiliares en Activos fijos

Administrador y auxiliares pueden crear, editar y eliminar fichas, corregir la fecha de ingreso, gestionar accesorios, solicitar marca nueva y corregir marcas duplicadas. Las validaciones de seriales, marcas, duplicados y conservación de historial se mantienen. Los permisos de otros módulos y la administración de usuarios siguen siendo los existentes.

Para activar los permisos centrales, reemplazar `backend/apps-script/Code.gs` y publicar una nueva versión de la implementación existente de Apps Script, conservando la URL. Publicar GitHub Pages solo actualiza el cliente. Después, usar **Actualizar app** en los dispositivos.
## Rol Administrador en SK Web Admin

En **Usuarios Web Admin → Nuevo acceso**, selecciona el funcionario y el rol
**Auxiliar administrativo** o **Administrador** antes de generar el enlace.
En **Gestionar accesos** también puedes cambiar el rol; se aplica cuando el
funcionario usa el nuevo enlace. La cuenta conserva su identidad y los tokens
del rol anterior dejan de ser válidos en el servidor.

Administrador tiene los permisos administrativos de módulos y usuarios.
La cuenta principal sigue siendo independiente y no puede ser reemplazada,
modificada ni desactivada desde la administración de accesos. Se conserva el
requisito de pertenecer a Seguridad física para conceder acceso a Web Admin.

Para activar este cambio, reemplaza `backend/apps-script/Code.gs` en el servicio
central y publica una **nueva versión de la implementación existente**,
conservando la misma URL. Después pulsa **Actualizar app** en SK Web Admin.
GitHub Pages no despliega Apps Script. Si el servidor todavía no anuncia soporte
del nuevo rol, la interfaz muestra la instrucción de actualizar y no genera un
enlace de administrador.

## Bodega Sostenimiento

Usa los mismos flujos de DESMIN, sin EPP ni repuestos de YT/Columna. Conserva su propio
archivo (`sk-web-obras.json`), existencias, turnos, cuentas, caché y movimientos pendientes.
No se copian inventarios ni accesos de DESMIN. Comparte Personal, criterios y la ficha de cada activo.

1. Actualizar el proyecto central con `backend/apps-script/Code.gs` y publicar una nueva
   versión en la **misma implementación**. La app no activa traslados al detectar un servicio antiguo.
2. Actualizar SK Admin y Plaza Blending sin borrar datos. En SK Admin → **Usuarios de Sostenimiento**,
   generar los accesos necesarios (Bodeguero/a, Auxiliar o Administrador); el administrador principal
   puede iniciar sesión directamente. El primer ingreso necesita internet.
3. En Plaza Blending → **Hacer registros → Traslado a bodegas → Sostenimiento**, registrar la salida.
   Al sincronizar Sostenimiento, verificarla en **Consultar movimientos → Ingresos → Desde Plaza B**.
   No registrar un ingreso manual para ese mismo traslado.
4. Usar **Enviar a Plaza** en Sostenimiento para devolver lo recibido. Los inventarios y ajustes
   se realizan en SK Web → Hacer registros → Inventario de bodega → Sostenimiento.

## Selectivos y ajustes por bodega

[Selectivos](https://controlesmineras.github.io/SK-Web/selectivos/) comparte los flujos de Sostenimiento y mantiene su inventario en `sk-web-selectivos.json`. Usa cuentas, turnos, movimientos, caché y pendientes propios. Comparte Personal, criterios y fichas de activos.

1. En la implementación central de Apps Script, publicar una nueva versión de [Code.gs](backend/apps-script/Code.gs) conservando la URL y las propiedades. Actualizar SK Web Admin y Plaza Blending con el engranaje y sincronizar Plaza. Conservar los datos locales.
2. Desde **Usuarios de Selectivos**, generar los accesos de Administrador, Auxiliar o Bodeguero/a. El primer ingreso necesita internet.
3. En Plaza Blending, elegir **Hacer registros → Traslado a bodegas** y el destino. La sincronización de la bodega recibe el movimiento una sola vez. Para devolverlo, usar **Enviar a Plaza** en la bodega de origen.
4. En **Hacer registros → Inventario de bodega**, el administrador elige la bodega y registra cantidades físicas o diferencias. Los activos fijos se cuentan por ficha y ubicación. Los EPP se gestionan en Plaza y los repuestos YT/Columna en Plaza y Producción.

Al abrir DESMIN, Sostenimiento o Selectivos en Cantidades, Admin pide solo los saldos de esa bodega. Tras la primera consulta se pueden guardar cambios sin conexión. La sincronización comprueba la revisión del saldo y evita repetir ajustes. Si otro movimiento cambió la cantidad, revisar el ajuste pendiente, consultar de nuevo la bodega y confirmar el conteo antes de volver a guardar.

## Sesiones y accesos otorgados

En el inicio de SK Admin, los administradores pueden tocar **En línea** para ver la actividad de SK Admin, Plaza Blending, Producción, DESMIN, Sostenimiento, Selectivos y Labor. El número cuenta personas distintas. Si alguien abre varias apps se muestra una fila por aplicación. Las horas corresponden a Colombia.

- **En línea** indica que llegó una señal en los últimos cinco minutos y la sesión sigue vigente. Una app visible con conexión envía una señal aproximadamente cada dos minutos. El contador del inicio se consulta cada minuto.
- **Historial · 72 h** muestra los ingresos, la última señal o el cierre confirmado al pulsar Salir. Una pestaña cerrada, un equipo sin cobertura o una app en segundo plano pueden dejar de enviar señales. El historial describe la actividad confirmada por la central. Las señales no renuevan las credenciales ni intervienen en la sincronización de pendientes.
- **Accesos** es exclusivo del administrador maestro. Identifica al administrador delegado, el funcionario, la app, el momento y los roles. La generación del enlace y su activación son eventos distintos. También se anotan las habilitaciones directas, las reactivaciones, los cambios de rol y las actualizaciones de credenciales. La atribución se obtiene de la cuenta verificada que emitió el enlace, incluso cuando se acepta más tarde. Los enlaces anteriores al cambio carecen de ese dato.

La central elimina sesiones desde las 72 horas del ingreso al consultar, al iniciar sesión y durante la actividad regular. Si se desea mantener la limpieza física durante cierres prolongados sin actividad, se puede programar la función **limpiarSesionesSK** con un activador horario en Apps Script. Cada evento de acceso delegado se borra a los 30 días de su registro, con la misma rutina de limpieza. La eliminación de una entrada de la bitácora no revoca el acceso concedido. Estos datos quedan fuera de los inventarios, las descargas de sincronización y las colas locales.

Para activar el cambio, copiar el archivo completo `backend/apps-script/Code.gs` a SK Web Base Central y publicar una nueva versión de la implementación web actual conservando la URL. Después usar **Actualizar app** con internet en cada aplicación. No se requiere reinstalar ni borrar almacenamiento.

## Activos de prueba

En SK Web, el administrador maestro puede marcar **Activo de prueba** al crear una ficha en **Hacer registros → Activos fijos**. Al sincronizar, las clases con marcación automática reciben una marca de la serie de su mina. Plaza Blending y las bodegas permiten elegir la ficha para entregas y traslados. Las consultas de existencias y el conteo físico excluyen estos activos.

Para terminar, abre la ficha sincronizada en el mismo módulo, con internet, y pulsa **Eliminar prueba y liberar marca**. La central comprueba las referencias en las bodegas, retira los movimientos propios y libera la marca al completar el cierre. Los dispositivos reconcilian sus pendientes en la siguiente sincronización. El cierre se puede reintentar si se interrumpe.

Antes de crear la primera prueba, actualiza el archivador independiente si está activo. En la central de un solo archivo, actualiza `Código.gs` y su implementación web. En la central con historial integrado, actualiza el paquete completo. La opción se habilita tras sincronizar. Una instalación parcial o una base ya recortada requiere sus módulos de historial para comprobar el cierre.
