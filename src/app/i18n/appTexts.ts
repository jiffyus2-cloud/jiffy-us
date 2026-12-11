// ============================================================================
// App Texts
// ============================================================================
// Textos que antes estaban escritos a mano dentro de cada componente
// (descripciones, avisos, alertas, y títulos y botones de la tienda). Viven
// aquí para que salgan en el panel "Textos de la Tienda" y se puedan cambiar
// sin tocar código.
//
// Solo en español: la app no ofrece hoy otro idioma y `t()` usa el español
// cuando una clave no existe en inglés.
//
// Variables: `{nombre}` se rellena desde el código (no se puede quitar al
// editar). `**texto**` sale en negrilla donde el componente usa <RichText>.
// ============================================================================

export const APP_TEXTS_ES: Record<string, string> = {

  // ── Títulos y botones de la tienda ──────────────────────────────────────
  'landing.cardAlbum': 'Álbumes de fotos',
  'landing.cardCalendar': 'Calendarios',
  'product.customAlbum': 'Álbum Personalizado',
  'details.album.style1': 'Carátula Pasta Dura con foto',
  'details.album.style2': 'Carátula Pasta Dura en Tela (solo texto)',
  'details.album.coverTypesLabel': 'Tipos de carátula',
  'details.album.coverTypesValue': 'Pasta Dura en Tela o Papel',
  'details.album.sizesLabel': 'Tamaños',
  'details.album.pagesLabel': 'Cantidad de páginas',
  'details.album.pagesValue': 'Mínimo 40, máximo 250 (incrementos de 2)',
  'details.album.paperLabel': 'Tipo de papel',
  'details.album.paperValue': 'Opalina Mate',
  'details.album.galleryTitle': 'Clientes Felices',
  'details.calendar.formatLabel': 'Formato',
  'details.calendar.formatValue': '12 meses con tus fotos',
  'details.calendar.typeLabel': 'Tipo',
  'details.calendar.typeValue': 'Escritorio (12,5 x 17,5 cm) o Pared (30 x 22 cm)',
  'details.calendar.designLabel': 'Diseño',
  'details.calendar.designValue': '1 o 4 fotos por mes',
  'details.calendar.paperLabel': 'Papel',
  'details.calendar.paperValue': 'Opalina premium',
  'customAlbum.title': 'Álbum Personalizado',
  'customAlbum.step1.title': 'Contacta a una curadora',
  'customAlbum.step2.title': 'Comparte tus fotos',
  'customAlbum.step3.title': 'Selección y diseño',
  'customAlbum.step4.title': 'Revisión del borrador',
  'customAlbum.step5.title': 'Impresión y envío',
  'customAlbum.sizeTitle': 'Elige un tamaño de referencia',
  'customAlbum.submit': 'Quiero mi Álbum Personalizado',
  'customAlbum.submitting': 'Creando tu solicitud...',
  'albumSetup.basicTitle': 'Configuración Básica del Álbum',
  'albumSetup.coverTitle': 'Personaliza tu Portada',
  'albumSetup.layoutsTitle': 'Diseños Disponibles',
  'albumSetup.coverAdd': 'Haz clic para añadir foto y texto',
  'albumSetup.coverEdit': 'Modificar portada',
  'albumSetup.designFirst': 'Diseña tu portada para continuar',
  'albumSetup.textOverflow': 'Tus textos no caben en este diseño — edita la portada',
  'calendarSetup.typeTitle': 'Tipo de Calendario',
  'calendarSetup.desk': 'De Escritorio',
  'calendarSetup.deskDesc': 'Formato vertical compacto (12,5 x 17,5 cm)',
  'calendarSetup.wall': 'De Pared',
  'calendarSetup.wallDesc': 'Formato horizontal (30 x 22 cm)',
  'calendarSetup.designTitle': 'Diseño',
  'calendarSetup.designClassic': 'Clásico',
  'calendarSetup.designClassicDesc': 'Número grande del mes y hoja final de notas',
  'calendarSetup.designLabel': 'Etiqueta',
  'calendarSetup.designLabelDesc': 'El mes en una etiqueta negra, sin hoja de notas',
  'calendarSetup.perMonthTitle': 'Imágenes por Mes',
  'calendarSetup.onePhoto': '1 Foto',
  'calendarSetup.onePhotoDesc': 'Una imagen grande por mes',
  'calendarSetup.fourPhotos': '4 Fotos',
  'calendarSetup.fourPhotosDesc': 'Un collage de 4 imágenes',
  'calendarSetup.startMonthTitle': 'Mes de inicio',
  'calendarSetup.holidaysTitle': 'Festivos del país',

  // ── Preguntas frecuentes (landing) ──────────────────────────────────────
  'faq.1.q': '1. ¿Cómo creo mi álbum Jiffy?',
  'faq.1.a': 'Crear tu álbum es muy fácil:\n- Elige el tipo de álbum que más te guste.\n- Personaliza tu portada con título, colores y detalles.\n- Selecciona tus fotos desde el celular o computador.\n- Aprueba el diseño digital.\n- ¡Recibe tu álbum en casa!',
  'faq.2.q': '2. ¿Qué tipos de álbumes ofrecen?',
  'faq.2.a': 'Contamos con 4 formatos:\n- 20x20 cm\n- 30x30 cm\n- Vertical 21x28 cm\n- Horizontal 28x21 cm',
  'faq.3.q': '3. ¿Cuánto tiempo tarda la entrega?',
  'faq.3.a': 'El tiempo de producción es de 10 días hábiles después de que apruebes el diseño. El envío depende de tu ciudad, pero normalmente llega en 2 a 5 días hábiles adicionales.',
  'faq.4.q': '4. ¿Hacen envíos a todo el país?',
  'faq.4.a': 'Sí. Enviamos a cualquier ciudad de Colombia mediante transportadoras confiables.',
  'faq.5.q': '5. ¿Cómo se realiza el pago?',
  'faq.5.a': 'Puedes pagar por tarjeta de crédito o débito (link de pago).',
  'faq.6.q': '6. ¿Puedo regalar un álbum Jiffy?',
  'faq.6.a': '¡Claro! 🎁 Tenemos bonos de regalo para que la persona que quieras pueda crear su álbum con sus propias fotos y estilo.',
  'faq.7.q': '7. ¿Cuántas fotos puedo incluir?',
  'faq.7.a': 'Generalmente recomendamos entre 40 y 120 fotos para que el álbum quede bien organizado y visualmente equilibrado. Si tienes más, puedes agregar páginas hasta un total de 250 páginas por álbum.',
  'faq.8.q': '8. ¿Puedo hacer cambios en el diseño?',
  'faq.8.a': 'Sí. Después de terminar tu álbum lo puedes revisar en vista previa y ahí podrás realizar ajustes en portada, orden de fotos o textos.',
  'faq.9.q': '9. ¿Las fotos pierden calidad al imprimirse?',
  'faq.9.a': 'Trabajamos con impresión de alta resolución. Recomendamos subir las fotos en la mejor calidad posible (evita capturas de pantalla o fotos descargadas de WhatsApp, porque suelen perder nitidez).',
  'faq.10.q': '10. ¿Qué otros productos ofrece Jiffy además de álbumes?',
  'faq.10.a': 'Además de álbumes, tenemos calendarios personalizados y el servicio de Álbum Personalizado, en el que una curadora diseña cada página por ti.',
  'faq.11.q': '11. Política de calidad de imagen e impresión',
  'faq.11.a': 'En Jiffy cuidamos cada detalle para que tus recuerdos se vean lo mejor posible. Sin embargo, es importante tener en cuenta que los colores pueden variar ligeramente entre lo que ves en pantalla y el resultado impreso. Esto se debe a que las pantallas emiten luz, mientras que la impresión se realiza con tinta sobre papel, lo que puede generar pequeñas diferencias en tonos y brillo. Trabajamos con estándares de impresión profesional para lograr la mayor fidelidad posible en cada álbum.',
  'faq.12.q': '12. ¿Qué formatos de archivos aceptan para las fotos?',
  'faq.12.a': 'Aceptamos formatos JPG, PNG y HEIC. Para obtener la mejor calidad, recomendamos imágenes con una resolución mayor a 300 dpi.',

  // ── Elige tu producto ─────────────────────────────────────────────────────
  'product.albumCardDesc': 'Cada recuerdo es único y merece ser contado. Álbumes con páginas en papel opalina para tus momentos más importantes.',
  'product.customAlbumCardDesc': 'Una curadora selecciona tus mejores fotos y diseña cada página por ti, de principio a fin.',
  'product.calendarCardDesc': 'Tus días merecen la mejor sonrisa. Calendarios personalizados para recibir el día con la mejor actitud.',

  // ── Álbum Personalizado (pantalla de solicitud) ───────────────────────────
  'customAlbum.intro': 'Un curador te acompaña de principio a fin: tú solo compartes tus fotos, nosotros hacemos el resto.',
  'customAlbum.step1.desc': 'Al confirmar, te redirigimos a WhatsApp para hablar directamente con una de nuestras curadoras.',
  'customAlbum.step2.desc': 'Le envías todas las fotos que quieras incluir en tu álbum.',
  'customAlbum.step3.desc': 'La curadora escoge las mejores fotos y crea la disposición de cada página por ti.',
  'customAlbum.step4.desc': 'Te mostramos el diseño final antes de imprimir, para que apruebes cualquier ajuste.',
  'customAlbum.step5.desc': 'Una vez aprobado, enviamos tu álbum a producción y lo despachamos a tu dirección.',
  'customAlbum.sizeDesc': 'Precios estimados — la curadora confirmará el valor final según la cantidad de fotos y páginas de tu álbum.',
  'customAlbum.extrasTitle': 'Servicios adicionales',
  'customAlbum.extrasIntro': 'Si prefieres que nosotras lo hagamos por ti, contamos con dos servicios adicionales:',
  'customAlbum.designService': 'Diseño de álbum',
  'customAlbum.designPrice': '$50.000',
  'customAlbum.curationService': 'Curaduría de fotos (selección y organización)',
  'customAlbum.optional': 'Opcional',
  'customAlbum.curationDesc': 'El valor varía según la cantidad de fotos que nos envíes:',
  'customAlbum.curationTier1': 'Hasta 350 fotos',
  'customAlbum.curationTier1Price': '$50.000',
  'customAlbum.curationTier2': '351 a 700 fotos',
  'customAlbum.curationTier2Price': '$70.000',
  'customAlbum.curationTier3': '701 a 1000 fotos',
  'customAlbum.curationTier3Price': '$90.000',
  'customAlbum.curationTier4': '1001 a 1350 fotos',
  'customAlbum.curationTier4Price': '$110.000',
  'customAlbum.curationOptionalNote': '**La curaduría es opcional:** si ya tienes tus fotos seleccionadas, no necesitas tomarla. Puedes decidirlo cuando hables con la curadora.',

  // ── Ficha de producto (modal de detalles) ─────────────────────────────────
  'details.album.gallerySubtitle': 'Historias reales, recuerdos que hoy se pueden volver a sentir',

  // ── Instalar la app (aviso emergente) ─────────────────────────────────────
  'install.iosSteps': 'Toca **Compartir** (⬆) y luego **"Añadir a pantalla de inicio"** para instalar Jiffy Photos como app.',

  // ── Pago (checkout) ───────────────────────────────────────────────────────
  'checkout.pickupPointDesc': 'Te contactaremos por correo o teléfono para coordinar la entrega',
  'checkout.pickupHowItWorks': '**¿Cómo funciona?** Una vez confirmado tu pedido, te contactaremos al correo o teléfono que nos dejaste para coordinar el punto y horario de entrega.',
  'checkout.deliveryTime': '**Tiempo de entrega de los álbumes:** 12 días hábiles a partir de la confirmación de la compra.',

  // ── Configurar álbum y portada ────────────────────────────────────────────
  'albumSetup.basicDesc': 'Ajusta los materiales y dimensiones antes de diseñar la portada.',
  'albumSetup.coverDesc': 'Elige el diseño que más te guste y luego haz clic en la portada para añadir tus textos y fotos.',

  // ── Configurar calendario ─────────────────────────────────────────────────
  'calendarSetup.range': 'Tu calendario irá desde **{from}** hasta **{to}**.',
  'calendarSetup.holidaysDesc': 'Se marcarán en rojo **{count} festivos** de **{country}**.',
  'calendarSetup.noHolidaysDesc': 'El calendario no marcará ningún festivo.',

  // ── Editor de portada ─────────────────────────────────────────────────────
  'cover.fixRedTexts': 'Ajusta los textos marcados en rojo para poder guardar.',

  // ── Mi cuenta y borradores ────────────────────────────────────────────────
  'dashboard.customAlbumPending': 'Un curador se pondrá en contacto contigo por WhatsApp para continuar con tu solicitud.',
  'dashboard.customAlbumWhatsApp': 'Hola, quiero hacer un Álbum Personalizado. Mi solicitud fue registrada con el código {code}.',

  // ── Visor del pedido (detalle) ────────────────────────────────────────────
  'orderView.noPreview': 'No hay una vista previa disponible para este tipo de producto.',
  'orderView.brokenPhotosTitle': '{count} foto(s) no se pueden cargar',
  'orderView.brokenPhotosDesc': 'Están en {where}. Saldrían en blanco al imprimir, así que hay que reemplazarlas antes de producir el pedido.',
  'orderView.checkingPhotos': 'Comprobando que todas las fotos carguen…',

  // ── Fotos (avisos comunes de álbum y calendario) ──────────────────────────
  'photos.checkingQualityDesc': 'Asegurando la mejor resolución para tu impresión',

  // ── Organizador del calendario ────────────────────────────────────────────
  'calendarOrg.pickLimit': 'Puedes elegir hasta **{count} fotos** (las que caben en tu calendario).',
  'calendarOrg.full': 'Ya elegiste todas las fotos que caben en tu calendario.',
  'calendarOrg.chooseTitle': 'Elige cuáles descartar',
  'calendarOrg.chooseDesc': 'Elegiste **{selected} fotos** y en tu calendario caben **{max}**. Toca las fotos que quieres **descartar**.',
  'calendarOrg.chooseConfirm': 'Usar {count} fotos',
  'calendarOrg.chooseCancel': 'Cancelar',
  'calendarOrg.chooseRemaining': 'Descarta {count} más',
  'calendarOrg.chooseReady': '¡Listo! Caben todas',
  'calendarOrg.chooseDiscardLast': 'Descartar las últimas {count}',
  'calendarOrg.longPressHint': 'Mantén presionado un mes para cambiar sus fotos de lugar',
  'calendarOrg.monthModalDesc': 'Arrastra una foto sobre otra para **intercambiarlas**, o suéltala abajo para cambiarla por una de **otro mes**.',
  'calendarOrg.monthSendZone': 'Arrastra aquí para cambiarla con otro mes',
  'calendarOrg.monthSwapTitle': '¿Con cuál foto la cambias?',
  'calendarOrg.monthSwapDesc': 'Cada mes tiene 4 fotos fijas, así que se intercambian: la foto que toques pasa a este mes.',
  'calendarOrg.duplicateDesc': 'La foto **"{name}"** ya fue añadida anteriormente al calendario.',

  // ── Avisos generales de la página ─────────────────────────────────────────
  'app.chunkUpdateTitle': 'Hay una versión nueva de Jiffy',
  'app.chunkUpdateDesc': 'La publicamos mientras tenías esta página abierta y una parte no se pudo cargar: puede que las fotos HEIC no se vean o que falten los festivos de otros países. Tu diseño está guardado en este dispositivo: cierra esta página, vuelve a abrirla para seguir donde estabas y añade otra vez las fotos que no cargaron.',
  'app.chunkOfflineTitle': 'No hay conexión a internet',
  'app.chunkOfflineDesc': 'Una parte de la página no se pudo cargar: puede que las fotos HEIC no se vean. Tu diseño sigue aquí. Cuando tengas conexión, añade otra vez las fotos que no cargaron.',
  'app.chunkDismiss': 'Entendido',

  // ── Creador (guardado y avisos) ───────────────────────────────────────────
  'creator.photoLossZero': 'No guardamos: el diseño se quedaría sin ninguna de tus {count} fotos. Recarga la página y vuelve a abrir el borrador; el guardado anterior sigue intacto.',
  'creator.photoLossConfirm': 'Tu diseño pasaría de {before} a {after} fotos guardadas.\n\nSi no borraste fotos a propósito, cancela y avísanos.\n\n¿Continuar de todos modos?',
  'creator.photoLossAutoSave': 'No guardamos automáticamente: el diseño tenía menos fotos de lo esperado.',
  'creator.autoSaveFailed': 'No pudimos guardar automáticamente. Usa "Guardar borrador".',
  'creator.saveOffline': 'No hay conexión a internet, así que no pudimos guardar. Tu diseño sigue aquí: vuelve a intentarlo cuando tengas conexión.',
  'creator.saveTimeout': 'El guardado tardó demasiado y lo cancelamos. Tu diseño sigue aquí y no se perdió nada: revisa tu conexión y vuelve a intentarlo.',
  'creator.sessionRecovered': 'Recuperamos tu diseño tal como lo dejaste.',
  'creator.resumeAlbumTitle': 'Tienes un álbum sin terminar',
  'creator.resumeCalendarTitle': 'Tienes un calendario sin terminar',
  'creator.resumeDesc': 'Guardamos tus últimos cambios en este dispositivo. ¿Quieres seguir donde lo dejaste?',
  'creator.resumeContinue': 'Seguir editando',
  'creator.resumeLater': 'Ahora no',
  'creator.leaveTitle': '¿Salir del editor?',
  'creator.leaveKept': 'Tu diseño queda guardado en este dispositivo y podrás seguir después.',
  'creator.leaveLost': 'Los cambios que no hayas guardado se perderán.',
  'creator.leaveConfirm': 'Salir',
  'creator.crashTitle': 'Algo salió mal en esta pantalla',
  'creator.crashDesc': 'Tu diseño está guardado en este dispositivo. Vuelve a abrir la página para seguir donde estabas.',
  'creator.crashReload': 'Volver a abrir',
  'creator.waitingPreviousSave': 'Terminando guardado anterior…',
  'creator.uploadFailedDesc': 'Tus fotos siguen aquí, no se perdió nada y tu diseño no cambió. Revisa tu conexión e inténtalo otra vez.',
  'creator.unreadablePhotosDesc': '{count} de ellas no se pueden leer (archivo vacío, dañado o en un formato no compatible). Reintentar no lo soluciona: pulsa "Ver fotos afectadas" y reemplázalas por otra copia.',
  'creator.brokenPhotosTitle': '{count} foto(s) no se pueden cargar',
  'creator.brokenPhotosWhere': 'Están en {where}.',
  'creator.brokenPhotosSaved': 'Guardamos tu borrador, pero estas fotos no se ven y saldrían en blanco al imprimir. Reemplázalas antes de hacer tu pedido.',
  'creator.brokenPhotosCheckout': 'Guardamos tu borrador, pero no puedes continuar al pago todavía: estas fotos saldrían en blanco al imprimir. Reemplázalas y vuelve a intentarlo.',
  'creator.brokenPhotosAdmin': 'El borrador se guardó, pero estas fotos no cargan: el PDF de impresión no podrá generarse completo hasta reemplazarlas.',

  // ── Editor del álbum: avisos de reparto y páginas ─────────────────────────
  'organizer.feasTooFewPhotos': 'Tienes {photos} foto(s) para {pages} páginas con foto. Cada página necesita al menos una: quita páginas hasta {maxPages} o añade {missing} foto(s) más.',
  'organizer.feasTooManyPhotos': '{photos} foto(s) no caben en {pages} páginas: en este formato cada página admite como mucho {perPage}. Necesitas al menos {minPages} páginas.',
  'organizer.feasMinPhotos': 'Necesitas mínimo 40 fotos para crear el álbum (llevas {photos}).',
  'organizer.feasMaxPhotos': 'El máximo en este formato es {max} fotos (llevas {photos}).',
  'organizer.feasPagesRange': 'El álbum debe tener entre 40 y {max} páginas con foto.',
  'organizer.feasUnreachable': '{photos} foto(s) no se pueden repartir exactamente en {pages} páginas usando páginas de {sizes} fotos.',
  'organizer.appendAlbumFull': 'El álbum ya está en el máximo de {max} páginas: no hay sitio para páginas nuevas.',
  'organizer.appendNoRoom': '{photos} foto(s) no caben en las {free} páginas que quedan libres.',
  'organizer.appendUnreachable': '{photos} foto(s) no se pueden repartir exactamente en {pages} páginas nuevas usando páginas de {sizes} fotos. Prueba con otro número.',
  'organizer.appendDone': 'Añadimos {photos} foto(s) en {pages} página(s) nueva(s) al final (páginas {from} a {to}). Lo que ya tenías no cambió.',
  'organizer.fillNoEmpty': 'La página {page} ya no tiene huecos vacíos.',
  'organizer.fillDone': 'Colocamos {photos} foto(s) en los huecos de la página {page}.',
  'organizer.fillLeftOut': '{photos} foto(s) se quedaron fuera porque la página solo tenía {slots} hueco(s).',
  'organizer.pageMaxPhotos': 'Has alcanzado el límite máximo de {max} fotos para esta página en este formato.',
  'organizer.redistributed': 'Álbum reorganizado: {photos} foto(s) repartidas en {pages} páginas.',
  'organizer.redistributedReverse': 'Álbum reorganizado en orden inverso (Z → A): {photos} foto(s) repartidas en {pages} páginas.',
  'organizer.sendNoRoom': 'No hay espacio disponible en la página {page}.',
  'organizer.sendFailed': 'No se pudo enviar la foto a esa página. Intenta de nuevo.',
  'organizer.warnMaxPages': 'No hay espacio para {photos} foto(s): el álbum ya está en el máximo de {max} páginas. No se movió ninguna foto.',
  'organizer.warnRefusedDeletion': 'No borramos la(s) página(s) {pages} porque tienen contenido.',
  'organizer.warnMoved': 'Movimos {photos} foto(s) a la página {page}.',
  'organizer.recovered': 'Recuperamos {photos} foto(s) desde la copia guardada en este dispositivo.',
  'organizer.noCompanionPage': 'No encontramos una página compañera que se pueda eliminar.',
  'organizer.wouldGoBelowMin': 'No se puede completar la acción porque el álbum quedaría con menos de 40 páginas.',

  // ── Editor del álbum: fotos, ajustes de página y carga ────────────────────
  'organizer.duplicateDesc': 'La foto **"{name}"** ya fue añadida anteriormente al álbum.',
  'organizer.sendDropZone': 'Arrastra una foto aquí para enviarla o intercambiarla con otra página',
  'organizer.swapTitle': 'Página {page}: ¿con cuál la cambias?',
  'organizer.swapDesc': 'Toca la foto de esta página que quieres **intercambiar**, o un hueco vacío para ponerla ahí.',
  'organizer.swapAddInstead': 'Agregarla sin quitar ninguna',
  'organizer.emptySlotsDesc': 'Esta página tiene **{count} hueco(s)** sin foto. Puedes elegir las {count} de una vez y se colocan en orden.',
  'organizer.pickerDesc': 'El carrete se cerrará solo cuando iOS termine y la app continuará automáticamente.',
  'organizer.pickerAccept': 'Entendido — esperaré sin cerrar la app hasta que el carrete se cierre solo.',
  'organizer.transferMenuHint': '👆 Hay un menú en pantalla, selecciona la opción de dónde quieres seleccionar tus fotos',
  'organizer.transferWait': 'Cuando ya hayas elegido, por favor espera sin cerrar la app',

  // ── Editor del álbum: fotos en la nube (ayuda según el dispositivo) ──────
  'organizer.cloudHint.ios': '¿Tus fotos están en **iCloud**? Elige **Fototeca**: ahí aparecen también las guardadas en iCloud. Para iCloud Drive u otras nubes, elige **Elegir archivo**.',
  'organizer.cloudHint.samsung': '¿Tus fotos están en la nube? En el menú que se abre puedes elegir **Galería**, **Google Fotos** u **OneDrive** (donde la Galería de Samsung guarda su copia en la nube).',
  'organizer.cloudHint.android': '¿Tus fotos están en la nube? En el menú que se abre puedes elegir **Google Fotos**, **Drive** u otra app de nube que tengas instalada.',
  'organizer.cloudHint.mac': '¿Tus fotos están en **iCloud**? En la ventana que se abre, busca **Fotos** en la barra lateral (Multimedia) o tu carpeta de **iCloud Drive**.',
  'organizer.cloudHint.desktop': '¿Tus fotos están en **iCloud**, **OneDrive** o Google Drive? Si tienes su app instalada, aparecen como una carpeta en la ventana que se abre; si no, descárgalas primero a tu computador.',
  'photos.source.title': '¿De dónde quieres traer tus fotos?',
  'photos.source.titleOne': '¿De dónde quieres traer la foto?',
  'photos.source.device': 'Fotos de este dispositivo',
  'photos.source.google': 'Google Fotos',
  'organizer.googlePhotosWaiting': 'Elige tus fotos en la ventana de **Google Fotos** y toca **Listo**. Luego vuelve aquí: la importación empieza sola.',
  'organizer.googlePhotosFailed': 'No se pudieron traer {failed} de las fotos elegidas en Google Fotos. Las demás se importaron bien; puedes intentar de nuevo con las que faltan.',

  // ── Editor del álbum: subida y número de páginas ──────────────────────────
  'organizer.recoveredDesc': 'La app se reinició, pero tus fotos seguían guardadas en este dispositivo. Puedes seguir añadiendo más.',
  'organizer.dontCloseTab': '⚠️ Por favor, no cierres ni recargues esta pestaña',
  'organizer.uploadTimeHint': 'Según la cantidad de fotos seleccionadas, el tiempo de carga puede variar',
  'organizer.photosGiveForPages': 'Con **{photos} fotos** y 1 foto por página como mínimo, tus fotos dan para **{pages} páginas**. Si quieres más páginas, podrás añadirlas después en el editor.',
  'organizer.recommendDesc': 'Con esta cantidad tus fotos se reparten en páginas de **1, 2 y 4 fotos** en proporciones parecidas y sin repetir el mismo diseño en páginas seguidas.',
  'organizer.recommendDescFallback': 'Es la cantidad con la que tus fotos quedan repartidas de la forma más variada posible, usando sobre todo páginas de 1, 2 y 4 fotos.',
  'organizer.appendDesc': 'Se crearán páginas nuevas después de la página {page}. Las que ya tienes no cambian.',
  'organizer.appendKeep': 'Tus páginas actuales, con sus fotos, recortes, textos y diseños, **quedan igual**.',
  'organizer.appendRules': 'Las fotos nuevas se reparten con las mismas reglas de la carga inicial: la primera sola, sin repetir tamaños seguidos y con las menos páginas de 3 posibles.',

  // ── Editor del álbum: modales (añadir, formato, páginas vacías, eliminar) ───
  'organizer.appendResult': 'El álbum pasará de **{from}** a **{to} páginas** (las nuevas serán de la {first} a la {to}).',
  'organizer.appendExtraPrice': 'Cada página por encima de las 40 base cuesta {price}.',
  'organizer.skippedFiles': 'No pudimos procesar {count} archivo(s): {files}',
  'organizer.formatChangedMax': 'En **{size}** caben como máximo **{max} fotos por página**.',
  'organizer.formatChangedAtRisk': 'Tienes **{photos} foto(s)** en {pages} página(s) que ya no caben. No se perderá ninguna: las moveremos a las páginas siguientes.',
  'organizer.formatKeepHint': 'Si prefieres conservar el diseño actual, vuelve atrás y elige de nuevo un tamaño cuadrado.',
  'organizer.emptyPagesDesc': 'Tienes **{count} página(s) vacía(s)** en tu diseño (Págs: {pages}). ¿Qué deseas hacer antes de enviar a imprimir?',
  'organizer.emptyPagesCantDelete': 'No puedes eliminar páginas porque el álbum debe mantener un mínimo de 40 páginas.',
  'organizer.emptyPagesOddDesc': 'Los álbumes requieren páginas en pares. Elige cómo ajustar:',
  'organizer.deletePageHasPhotos': 'Contiene **{count} foto(s)** que se perderán permanentemente.',
  'organizer.companionAlsoDeleted': 'Los álbumes requieren páginas en pares, por lo que esta página también será eliminada.',
  'organizer.chooseCompanion': 'Los álbumes requieren páginas en pares. Elige qué otra página eliminar junto con esta:',
  'organizer.companionPhotosLost': '**{count} foto(s)** se perderán permanentemente.',

  // ── Editor del álbum: reorganizar, ayuda y cuadrícula ─────────────────────
  'organizer.redistributeDesc': 'Reparte otra vez tus {photos} fotos desde cero, como cuando se cargaron al principio.',
  'organizer.redistributeWarnOrder': 'El orden en que colocaste las fotos **se pierde**: se reparten de nuevo de la primera a la última página.',
  'organizer.redistributeWarnCounts': 'Se borrarán **{crops} recorte(s)** y **{texts} caja(s) de texto**.',
  'organizer.redistributeWarnAll': 'Se borrarán los recortes y las cajas de texto de todas las páginas.',
  'organizer.redistributeWarnLayouts': 'Los diseños de cada página y las páginas en blanco que hayas insertado vuelven al reparto automático.',
  'organizer.redistributeWarnUndo': '**No se puede deshacer.** Ninguna foto se borra: las {photos} siguen en el álbum.',
  'organizer.redistributeRules': 'Tus **{photos} fotos** se repartirán entre las **{pages} páginas** con las mismas reglas de la carga inicial: la primera sola, sin repetir tamaños seguidos y con las menos páginas de 3 posibles.',
  'organizer.redistributeConfirm': 'Entiendo que se reiniciará el orden de mis fotos y que se perderán los recortes, los textos y los diseños de página.',
  'organizer.helpReorderDesc': 'Toca **Mover páginas** (o mantén presionada una página hasta que vibre) y marca las páginas que quieres mover: una o varias. Luego toca **Mover** y elige la página junto a la que van: **antes** o **después** de ella. Las páginas marcadas se mueven juntas, en el orden que tenían. Con una sola página marcada también puedes **eliminarla** con la papelera.',
  'organizer.helpEditDesc': 'Toca el botón **Ajustes** de cualquier página para abrir el panel de edición: añade, elimina o recorta fotos, cambia el diseño y el número de imágenes por página.',
  'organizer.helpMoveDesc': 'Dentro del panel de ajustes, **toca y arrastra** cualquier foto para cambiar su posición con otra dentro de la misma página. Para pasar **varias fotos a otra página**, toca **Enviar varias fotos a otra página**, márcalas y elige la página destino (solo aparecen disponibles las páginas donde caben todas).',
  'organizer.layoutDecreaseDesc': 'Al reducir el diseño, te quedan **{count} foto(s)** por fuera. ¿Qué deseas hacer con ellas?',
  'organizer.layoutIncreaseDesc': 'El nuevo diseño quedó con espacios en blanco. ¿Quieres que organicemos las fotos automáticamente para llenarlos?',
  'organizer.longPressHint': 'Mantén presionada una página para reorganizarla',

};
