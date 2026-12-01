# Guion para la casa abierta

## Antes de abrir

1. Ejecuta `npm ci`, `npm run setup`, `npm run build` y `npm start`.
2. Abre `http://localhost:4173` y registra una cuenta ficticia para el puesto. Ten disponible un teléfono con un autenticador TOTP para la demostración docente.
3. Deja la pantalla en **Inicio**. Usa otra cuenta ficticia si necesitas mostrar MFA en un segundo momento.

## Para los visitantes

- Presenta la idea en una frase. «Dos pilotos, una consola. Miren la ruta de balizas, repítanla cuando se oculte y pasen el control».
- En **Jugar**, pide nombres y emblemas distintos. Abre el primer turno y explica que los números marcan el orden.
- Al terminar, señala el ganador, las rutas perfectas y la opción **Revancha**. En **Historial** puedes volver a abrir el resultado guardado.

## Para el docente

| Prueba | Qué hacer | Resultado esperado |
| --- | --- | --- |
| Confidencialidad | En el laboratorio, pulsa **Leer recurso propio** y **Leer recurso ajeno**. | HTTP 200 devuelve la bitácora ficticia. HTTP 404 retiene el recurso ajeno con el mismo control de permisos del juego. |
| Integridad | Cambia una baliza en el texto editado y pulsa **Comparar SHA-256**. Repite con textos iguales. | Los hashes cambian al editar. Las huellas son iguales cuando lo son los datos. El resultado del juego también lleva un HMAC que se verifica antes de mostrarse. |
| Disponibilidad | Envía cuatro solicitudes en menos de 12 segundos. Simula el fallo controlado. En una partida, recarga y abre **Jugar**. | La cuarta solicitud devuelve 429 con tiempo de espera. El fallo devuelve 503 y el juego sigue accesible. Una partida abierta conserva su progreso. |
| MFA | Usa la prueba de TOTP ficticio en el laboratorio. En **Mi cuenta**, genera el QR de tu cuenta de prueba, escanéalo y activa MFA. Guarda un código de recuperación y cierra sesión. | La contraseña inicia un acceso pendiente. Un TOTP de una ventana nueva permite entrar. Un código de recuperación sirve una sola vez. |
| Contraseñas | Pulsa **Generar hash Argon2id** dos veces con la misma contraseña ficticia. | Las dos salidas tienen sales distintas. La demostración procesa el texto en memoria. |
| SQLite | Pulsa **Consultar y verificar**. | Aparecen los nombres reales de las tablas. Las comprobaciones Argon2id y AES-256-GCM ejecutan las funciones usadas por la aplicación con datos de prueba. |

Evita proyectar la clave manual de vinculación y los códigos de recuperación. Si el código del autenticador todavía es el mismo que usaste para activar MFA, espera el siguiente intervalo de 30 segundos antes de verificar el inicio de sesión.

## Pruebas de entrega

- **Juego.** Se ejercitan los 12 turnos, alternancia, respuesta fuera de fase, doble envío, puntos calculados por el servidor, ganador, historial y revancha.
- **Autenticación.** Se prueban registro, credenciales incorrectas, cookies, caducidad, segundo factor, código incorrecto, reutilización, recuperación, cambio de autenticador y límites.
- **Confidencialidad.** Se comparan sesiones sin cuenta, titular y cuenta ajena, y se comprueba el alcance del historial.
- **Integridad y base de datos.** Se comprueban hashes conocidos, salt, secretos cifrados, códigos de recuperación almacenados como HMAC y rechazo de un resultado alterado en una base temporal.
- **Disponibilidad.** Se prueban errores de entrada, límites persistentes, pausa entre pilotos, recuperación después de reiniciar y cierre del turno vencido.
- **Interfaz.** Playwright recorre el frontend compilado, comprueba los cambios de fase y toma capturas a 1440 y 390 píxeles. El flujo TOTP automatizado usa una instancia de OTPAuth como autenticador de prueba.
