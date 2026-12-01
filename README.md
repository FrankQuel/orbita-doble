# Órbita Doble

Órbita Doble es un arcade de memoria visual para dos pilotos que comparten navegador, pantalla y controles. Cada piloto memoriza una ruta de balizas sobre una cuadrícula de 3 × 3 y la reconstruye en orden. El laboratorio de seguridad se abre por separado desde el pie de página.

## Ejecutar en Windows, macOS o Linux

Requiere Node.js 24 y npm. SQLite viene integrado con Node.js.

```text
npm ci
npm run setup
npm run build
npm start
```

Abre [http://localhost:4173](http://localhost:4173). Crea una cuenta y selecciona **Jugar**. Los pilotos eligen nombres y emblemas distintos. Una sola cuenta administra el duelo y su historial. Para editar con recarga durante el desarrollo, detén el servidor anterior y ejecuta `npm run dev`.

`npm run setup` crea `.env` con una clave aleatoria por instalación. El servidor crea `data/orbita.sqlite` y su esquema en el primer arranque. La aplicación funciona sin conexión a internet una vez instaladas las dependencias. La modalidad de exposición usa HTTP en la interfaz local.

## Reglas del duelo

- Hay 12 turnos alternados, seis por piloto. Cada piloto juega dos rutas de 3, dos de 4 y dos de 5 balizas.
- Cada turno incluye 5 segundos para memorizar, hasta 11 para responder y 2 de cierre. Las balizas numeradas indican el orden. Selecciona las celdas, corrige la selección si hace falta y pulsa **Confirmar**.
- Cada baliza en la posición correcta vale 10 puntos. Una ruta perfecta suma un bono de 20. Si no se confirma una respuesta a tiempo, el turno vale cero.
- Gana la mayor puntuación. Si hay empate, se comparan rutas perfectas y luego el tiempo total de respuesta. Un turno sin respuesta cuenta como 11 segundos. Un sorteo fijado al crear la partida resuelve el empate total.
- El reloj activo suma 3 minutos y 36 segundos. El relevo necesita la confirmación de cada piloto. El historial guarda el resultado y **Revancha** prepara otro duelo con los mismos emblemas.
- Al recargar, vuelve a **Jugar**. La cuenta recupera su partida activa y el último turno guardado. El reloj del turno abierto sigue corriendo. El siguiente espera al piloto.

## Tecnologías

| Capa | Tecnología | Función |
| --- | --- | --- |
| Interfaz | React, Vite, CSS propio, Lucide | Pantallas de juego, controles, formularios, efectos y adaptación móvil. |
| API | Node.js, Express, Zod, Helmet | API del mismo origen, validación estricta y encabezados HTTP. |
| Base de datos | SQLite integrado en Node.js | Persistencia local, transacciones, claves foráneas y copias consistentes. |
| Seguridad | Argon2id, OTPAuth, QRCode y `node:crypto` | Hash de contraseñas, TOTP, cifrado, tokens de sesión y verificación de resultados. |
| Verificación | `node:test` y Playwright | Pruebas del backend real y recorridos del navegador con el frontend compilado. |

Se eligió memoria visual entre trivia, estrategia y memoria porque se explica con una ronda y ambos pilotos pueden competir con el mismo tiempo sin depender de conocimientos previos. El juego local evita coordinar dispositivos. SQLite simplifica la instalación en el equipo de la casa abierta.

## Verificar y respaldar

```text
npm test
npm run build
npm audit --audit-level=moderate
npx playwright install chromium
npm run test:browser
npm run backup
```

Las pruebas de API usan bases aisladas. Las pruebas de navegador usan datos ficticios y guardan capturas en `artifacts/browser/`, con el QR y los códigos de recuperación enmascarados. Para usar un Chrome instalado, define `ORBITA_BROWSER_PATH` con la ruta a su ejecutable. Las copias SQLite se escriben en `backups/`.

- [Arquitectura, base de datos y controles de seguridad](docs/arquitectura.md)
- [Guion y comprobaciones para la casa abierta](docs/casa-abierta.md)

## Git y GitHub

El historial de desarrollo está en la rama `main`. Usa `git log --oneline` para ver los commits y `git status --short` para revisar cambios en tu equipo. Para registrar cambios, añade los archivos correspondientes y ejecuta `git commit -m "Describe el cambio"`. Si vas a conectar este repositorio a un remoto nuevo, crea un repositorio vacío en GitHub y ejecuta lo siguiente con su URL.

```text
git remote add origin https://github.com/TU-USUARIO/TU-REPOSITORIO.git
git push -u origin main
```

En un repositorio conectado, `git pull --ff-only` sincroniza tu rama y `git push` sube tus commits. El repositorio excluye `.env`, bases locales, copias, claves, capturas y dependencias instaladas. GitHub aloja el código. La aplicación requiere un proceso Node.js con SQLite para ejecutarse. [Documentación de repositorios de GitHub](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)

## Identidad visual

La dirección artística parte de carteles serigrafiados de carreras espaciales. Usa fondos ciruela, coral para las acciones principales, menta para los estados positivos y lavanda para las balizas. La composición, el logotipo de órbita, los emblemas interactivos y las animaciones se implementan en React y CSS. Barlow Condensed, DM Sans y Space Mono se sirven desde el proyecto.

La portada `frontend/public/orbita-hero.webp` se generó con la herramienta ImageGen integrada y se optimizó como WebP. Esta fue la instrucción original.

> Use case: stylized-concept. Web videogame hero illustration for an original premium 1970s-inspired lunar arcade called Órbita Doble. Art only, zero letters, numerals, icons or logos. Landscape frame. Two small sleek stylized spacecraft with twin engines sweep diagonally past a vast lavender cratered moon, leaving sharp salmon and mint exhaust trails; nearer ship prominent salmon with dark navy shadows and cream markings around center-right, second ship mint in upper-right. Moon surface lower-right. Controlled geometric screen-printed editorial illustration, a few fine halftone stipples, angular forms, tactile mild paper grain, confident chunky silhouettes. Deep almost black purple navy outer space (#121023); warm peach coral, pale lilac, pastel mint, small cream stars. Left 27 percent very dark and empty to blend into dark navy CSS background and allow website copy overlay if needed. Dramatic, limited ink palette, composed, striking indie game cover, no text, no watermarks, no interface, no ornate futuristic HUD.
