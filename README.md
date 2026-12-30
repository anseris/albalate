# Casa Sierra · Albalate de Zorita

Angular 21, Express 5, TypeScript y MongoDB. Probado con Node 22.13 y npm 11. Abre dos terminales de PowerShell desde la raíz. Si ya están instaladas las dependencias, omite npm ci.

## Terminal 1

    Set-Location back
    npm.cmd ci
    npm.cmd run dev

La API escucha en 127.0.0.1 en el puerto 3100. Sin MONGODB_URI, desarrollo inicia MongoDB 8.2.6 y conserva los datos en back/data. El primer arranque puede descargar el ejecutable. Ejecuta una sola instancia. Las sesiones caducan en 24 horas o al reiniciar la API.

## Terminal 2

    Set-Location front
    npm.cmd ci
    npm.cmd start -- --port 4210

Abre http://localhost:4210. Angular reenvía /api al servidor local.

## Administración

El primer arranque en desarrollo genera ADMIN_EMAIL y ADMIN_PASSWORD en back/.env si no has configurado una contraseña. Protege ese archivo. Cambiarlo después no modifica las credenciales ya guardadas en MongoDB.

Entra en http://localhost:4200/admin e inicia sesión con esos datos. Los enlaces Vista pública y Administrador permiten alternar entre la web y /admin. En Reservas puedes consultar y cancelar reservas. Edita el contenido por secciones y pulsa Guardar cambios para publicar todas las modificaciones. Si cambia la sesión al guardar, vuelve a identificarte en el formulario del panel sin recargar la página. Entrar y guardar reintenta la publicación. La portada permite reservar sin cuenta con nombre completo, correo y teléfono. Solo los administradores pueden iniciar sesión y ver los datos de las reservas. El registro público está desactivado. Usa URLs HTTPS o imágenes en front/public referenciadas como /foto.jpg. Para el mapa indica coordenadas o una dirección precisa. WhatsApp necesita el prefijo internacional sin espacios. El enlace público de contacto abre el cliente de correo del visitante.

Las temporadas se repiten cada año. Deben cubrir todos los días una vez, incluido el 29 de febrero. Para una temporada que cruce el fin de año, selecciona el final en un mes anterior al de inicio. Al leer las tarifas anteriores se toma el lunes como referencia entre semana y la mitad del paquete de fin de semana por día, con los precios horarios anteriores. Estos importes iniciales son iguales para todos los tamaños de grupo. Revisa las tablas antes de guardar.

Para reservar por días, elige el primero y el último, ambos incluidos. Para un solo día, pulsa dos veces la misma fecha. Se admiten hasta 366 días completos desde mañana. En Tipo de estancia activa por horas, por días o ambas modalidades y guarda los cambios. Las modalidades desactivadas siguen visibles con el sello «No disponible». Los precios se indican por grupo desde dos huéspedes hasta el aforo. El sábado, el domingo y los festivos usan la tarifa de fin de semana. Por horas también se aplica el viernes desde las 16 h. Se admiten horas de 9 a 22 h de Madrid y hasta las 21 h el domingo. En estancias por días se calcula la duración total y se aplica a cada temporada el mayor descuento alcanzado en su tabla. Se mantienen las reservas anteriores. El calendario y la API comparten el cálculo de back/src/models/pricing.ts.

Adjuntar imagen admite varias fotos JPG, PNG o WebP. Se convierten en el navegador a WebP de hasta 2400 píxeles de lado mayor y se guardan en la colección photos. En fichas existentes, adjuntar publica la galería y coloca la primera foto nueva como principal. En fichas nuevas, o al quitar fotos, añadir URL o cambiar la principal, pulsa Guardar cambios. Quitar una imagen la desvincula sin borrar el archivo original de MongoDB.

## Solicitudes, notificaciones y pagos

Al pulsar Reservar se abre el formulario con el resumen. Una solicitud por formulario crea una prerreserva amarilla durante 3 días por defecto. En Pagos configura el plazo de 1 a 365 días, el teléfono de Bizum, el IBAN y las instrucciones. Sustituye los marcadores ficticios antes de aceptar pagos. El plazo se fija al reservar y cada día equivale a 24 horas. Las solicitudes antiguas sin vencimiento se gestionan manualmente. El panel actualiza las notificaciones cada 15 segundos. Marcar como leída no confirma la solicitud.

El huésped recibe un enlace privado a /instrucciones con una clave en el fragmento de la URL. Solo funciona mientras la prerreserva esté pendiente y dentro del plazo. La página muestra las instrucciones vigentes. En producción configura PUBLIC_URL con el origen HTTPS y sirve index.html también para /instrucciones. El enlace de desarrollo con localhost solo sirve en el equipo local.

En Reservas comprueba el estado del correo y usa Reenviar instrucciones si es necesario. Verifica el ingreso de Bizum o transferencia y pulsa Registrar pago y confirmar antes del vencimiento. El calendario se actualizará en rojo. Al registrar el pago se envía al huésped un correo con un nuevo enlace privado a /reserva. El servidor web debe servir index.html para esa ruta. Si el correo falla, la confirmación se conserva y se puede reenviar desde la ficha. En Listado de pagos, los filtros se aplican a las fechas de entrada y los totales excluyen pruebas, prerreservas vencidas e importes sin registro de pago. Las prerreservas canceladas o caducadas liberan las fechas y sus enlaces dejan de funcionar.

Añade las variables necesarias a back/.env y reinicia el backend. No compartas las claves. El destinatario del aviso administrativo es BOOKING_EMAIL o, si se deja vacío, ADMIN_EMAIL. Usa un buzón real. SMTP_FROM debe ser un remitente autorizado por el proveedor.

    SMTP_HOST=
    SMTP_PORT=587
    SMTP_USER=
    SMTP_PASS=
    SMTP_FROM=
    BOOKING_EMAIL=
    PUBLIC_URL=
    MOLLIE_API_KEY=

El puerto 587 usa STARTTLS y el 465 TLS directo. El correo se envía al administrador al recibir la solicitud, también si se inicia un pago. Si falla, la solicitud permanece en Reservas con su estado de envío.

Los pagos están desactivados de inicio. Configura PUBLIC_URL con el origen HTTPS público de la web sin barra final y MOLLIE_API_KEY con la clave de prueba de Mollie. La web debe reenviar /api al backend, incluido el POST de Mollie a /api/payments/:token. Activa los métodos contratados en Mollie y en Administrador → Pagos. Verifica los métodos en pruebas antes de cambiar a la clave real. Bizum requiere activación comercial con el banco y Mollie. Mientras falte la configuración de pasarela, Tarifas no cambia y los métodos activos en Pagos funcionan en modo simulación. Los pagos de prueba aprobados bloquean las fechas en amarillo y envían correos de prerreserva sin efectuar un cobro. Se identifican como simulaciones y se excluyen del total cobrado. En Reservas puedes confirmarlos o eliminar la prueba para liberar las fechas. Los rechazados o cancelados no se registran. El formulario sin pago sigue generando solicitudes reales.

La pasarela aloja el cobro. El backend consulta el estado y valida importe, divisa y referencia antes de confirmar. Los pagos pendientes bloquean las fechas hasta recibir el resultado. Un rechazo, cancelación o caducidad verificados liberan las fechas. No se gestionan devoluciones desde el panel.

## Verificación y despliegue

Ejecuta npm.cmd test en back y npm.cmd run build en cada carpeta. Para producción configura una base independiente con MONGODB_URI, ADMIN_EMAIL, ADMIN_PASSWORD y NODE_ENV=production. Sirve front/dist/front/browser por HTTPS con redirección interna de /admin a index.html y reenvía /api al proceso npm.cmd start de back. Antes de abrir al público configura copias de seguridad, límites de intentos de acceso y revisa contenidos y datos de contacto.
