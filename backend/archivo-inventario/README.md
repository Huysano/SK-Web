# Histórico de inventario

El servicio central guarda el estado operativo en JSON y archiva los registros anteriores en SQLite. Las consultas del histórico se hacen desde SK Web; la sincronización ordinaria no inicia el motor SQL.

## Instalación

1. Descarga `SK-Web-Apps-Script.zip` y abre el proyecto de Apps Script que ya atiende las aplicaciones.
2. Reemplaza `Code.gs` y agrega los archivos `OperacionHistorial.gs`, `Historial.gs` y `MotorHistorial.gs` del paquete. Usa también su `appsscript.json`; incluye el permiso necesario para programar el archivo automático.
3. Guarda el proyecto y actualiza la versión de la implementación web existente. Conserva la URL que utilizan las apps. Abre las apps actualizadas y comprueba que sincronizan antes de activar el recorte.
4. Selecciona `activarHistorialInventario` y ejecútala. Concede los permisos solicitados. Esta función hace el primer archivo y programa las siguientes ejecuciones cada hora. Puede ejecutarse de nuevo sin duplicar el activador.

Para una ejecución manual posterior usa `archivarHistorialInventario`. No crees otro proyecto para esta versión. Publicar los archivos web en GitHub no instala ni activa Apps Script.

Si una ronda alcanza su presupuesto de ejecución, guarda las fuentes pendientes y programa una continuación. La siguiente ejecución retoma esa lista; una fuente grande no obliga a comenzar siempre por la misma bodega. No se recorta una fuente que haya quedado sin verificar.

## Archivos y consultas

Cada fuente tiene su archivo SQLite: central, Producción, DESMIN, Sostenimiento y Selectivos. La carpeta privada de salida se llama **SK - Histórico operativo**. Las propiedades `SK_HISTORY_SQL_<fuente>` identifican la versión vigente y su huella SHA-256.

El proceso copia las filas presentes en el snapshot, incluso las antiguas sin estado de confirmación. Conserva el contenido completo de cada registro. Después comprueba las filas, la integridad SQLite y la lectura del archivo guardado en Drive. Solo entonces solicita al servicio central el recorte de los registros que cumplen sus reglas de confirmación y conservación. Una fila que cambió después del snapshot no se recorta con un recibo anterior.

Las consultas usan filtros y páginas. Combinan los registros archivados con los operativos; una versión operativa del mismo ID prevalece sin modificar el archivo histórico. El motor se carga únicamente para archivar, consultar o recuperar un registro antiguo para una operación que lo necesite.

Las copias SQLite del proyecto independiente anterior se importan desde **SK - Histórico de inventario SQLite**, siempre que correspondan al mismo JSON de origen. Sus archivos originales se conservan. El servicio nuevo mantiene su versión vigente y la anterior. No borres las copias anteriores ni los JSON manualmente. El proyecto anterior puede desactivar su activador después de verificar la primera ejecución del servicio integrado.

## Comprobación

El registro de ejecución muestra las fuentes procesadas, las filas incorporadas o actualizadas, las copias anteriores importadas y el resultado del recorte. Un fallo de escritura, integridad, versión o lectura impide recortar esa fuente. La ejecución no toma el bloqueo central durante todo el trabajo SQL; el servicio vuelve a validar las versiones bajo bloqueo antes de guardar el JSON.

El empaquetado fija sql.js 1.17.0 y comprueba la huella de su distribución asm.js. Solo adapta su arranque para usarlo de forma síncrona en Apps Script, sin descargas ni evaluación dinámica. No usa WebAssembly. El archivo del motor es generado; sus cambios se hacen en `motor-sincrono.cjs`.

## Desarrollo

Con Node 22.13 o posterior y Python 3:

```sh
npm ci
npm run test:central
npm run build:central
```

`ArchivoInventario.gs`, `empaquetar.cjs` y `Historial-SQLite.zip` conservan el formato del archivador independiente anterior para compatibilidad. El paquete para la instalación integrada es `SK-Web-Apps-Script.zip`.
