# Arquitectura y seguridad de Órbita Doble

## Frontend

`frontend/src/App.jsx` maneja navegación y sesión. Las páginas de inicio, autenticación, cuenta, juego, historial y laboratorio viven en `frontend/src/pages/`. Los componentes comunes contienen el logotipo, emblemas, errores y estados de carga. Las hojas CSS separan la base visual de las pantallas de juego y del resto de páginas.

`frontend/src/api.js` usa peticiones JSON al mismo origen y conserva las cookies del navegador. La interfaz estima el reloj a partir del tiempo del servidor y actualiza el desafío al vencer cada fase. El servidor calcula la fase y los puntos. La cuadrícula se puede operar con teclado y tiene etiquetas accesibles. Las animaciones respetan la preferencia por movimiento reducido.

## Backend

- `backend/src/main.js` lee las variables de entorno, abre SQLite y arranca Express. Sirve el frontend compilado o el modo de desarrollo de Vite.
- `backend/src/app.js` configura Helmet, el origen de las escrituras, el tamaño del cuerpo, el control de concurrencia de Argon2id y los errores de la API.
- `backend/src/routes/` contiene los controladores HTTP de autenticación, partidas y laboratorio. Zod declara los formatos aceptados.
- `backend/src/services/game.js` administra el estado, los relojes, los turnos, la puntuación y la huella de resultados.
- `backend/src/middleware.js` implementa sesiones, autorización por propietario, auditoría y límites.
- `backend/src/security/crypto.js` concentra Argon2id, TOTP, SHA-256, HMAC y cifrado autenticado. `backend/src/database/` contiene el esquema y las transacciones.

| Rutas bajo `/api` | Función |
| --- | --- |
| `GET /health` | Comprueba que Express responde y SQLite se puede consultar. |
| `GET /auth/session` | Devuelve la cuenta de la sesión completa o indica que falta el segundo factor. |
| `POST /auth/register`, `/login`, `/logout` | Registro, verificación de contraseña y revocación de sesión. |
| `POST /auth/mfa/enroll`, `/confirm` | Reautentica, crea el secreto y el QR, valida TOTP y activa el factor. |
| `POST /auth/mfa/login`, `/reset` | Completa el inicio de sesión con TOTP o recuperación. Restablece MFA con contraseña y segundo factor. |
| `GET /auth/mfa/status` | Indica si MFA está activo y cuántos códigos quedan. |
| `GET /games/active`, `/history`, `/:id` | Recupera la partida activa, los últimos 50 resultados o un duelo de la cuenta. |
| `POST /games`, `/:id/join`, `/:id/start`, `/:id/answer`, `/:id/abandon` | Crea, añade al segundo piloto, inicia el turno, evalúa o abandona. |
| `/demo/*` | Ejecuta las demostraciones después de autenticar la sesión. |

La columna de rutas abrevia los prefijos repetidos dentro de cada fila. Para cualquier escritura, la API exige `Content-Type: application/json` y un encabezado `Origin` igual a `APP_ORIGIN`.

## Base de datos

| Tabla | Relaciones y datos |
| --- | --- |
| `users` | Una fila por cuenta, correo único, alias, Argon2id, secreto MFA cifrado y último paso TOTP aceptado. |
| `sessions` | Muchas sesiones por cuenta. Guarda la huella del token, etapa y caducidad. |
| `enrollments` | Un secreto de vinculación cifrado por cuenta, con vencimiento. |
| `recovery_codes` | Códigos de recuperación por cuenta. Almacena la huella HMAC y el instante de consumo. |
| `games` | Partidas vinculadas a su propietario. Guarda el turno actual, estado, fechas, ganador, desempate, hash y autenticador del resultado. |
| `players` | Dos puestos por partida con nombre, emblema y puntos. |
| `rounds` | Doce turnos como máximo. Cada turno referencia al puesto correspondiente y conserva ruta, respuesta, tiempos y aciertos. |
| `security_events` | Registro de altas, accesos, rechazos, límites, cambios de MFA y eventos de partida. |
| `rate_windows` | Contadores temporales indexados por ámbito y huella del sujeto. |

SQLite aplica claves foráneas, unicidad, restricciones `CHECK` e índices. Las consultas que reciben valores de una petición usan parámetros enlazados. La aplicación accede al archivo local y el servidor web solo sirve archivos de `dist/`. El sistema operativo controla los permisos de la base, la configuración y las copias. Ejecuta el servicio con una cuenta de usuario dedicada si se instala en un equipo compartido.

## Confidencialidad

El navegador recibe un token aleatorio de 256 bits en una cookie `HttpOnly`, `SameSite=Strict` y de ámbito host. En HTTPS usa además `Secure` y el prefijo `__Host-`. SQLite conserva SHA-256 del token. Las sesiones completas duran 12 horas y las pendientes de MFA cinco minutos. El cierre de sesión revoca el token, la autenticación lo rota y un cambio de MFA invalida las sesiones anteriores.

Las partidas y el historial requieren una sesión completa. El backend obtiene la identidad de la cookie y aplica el filtro por propietario. Una cuenta distinta recibe la misma respuesta 404 que ante un identificador desconocido. El correo de una cuenta solo se incluye en sus propias respuestas de autenticación. La API marca las respuestas como `no-store` y el navegador recibe encabezados de seguridad de Helmet.

## Integridad

El backend define longitudes, tiempos y turnos. La respuesta solo acepta el número de turno y una lista de celdas válidas y distintas. El servidor evalúa cada posición y guarda el resultado con los puntos de manera atómica. Una confirmación idéntica del mismo turno es idempotente mientras ese turno siga vigente.

Al cerrar el duelo, el servidor serializa los campos del resultado, con pilotos y turnos en orden estable. Genera un SHA-256 y autentica el digest con HMAC-SHA-256 bajo una subclave separada. El servidor vuelve a calcular y comparar los dos valores cuando presenta un resultado o arma el historial. Si falla, registra el evento y retiene los datos del resultado. La protección presupone que se conserva la clave del servidor y está orientada a cambios en el contenido de resultados guardados.

## Disponibilidad

Los contadores SQLite persisten durante un reinicio. Como ejemplo, el inicio de sesión admite ocho intentos por cuenta en cinco minutos y MFA admite seis por cuenta en el mismo plazo. Hay límites adicionales por IP y ruta, un límite de 4 KiB por cuerpo JSON y un máximo de cuatro operaciones Argon2id concurrentes. Un bloqueo responde con HTTP 429 y `Retry-After`. Los errores inesperados reciben un mensaje genérico y los rechazos importantes se registran sin contraseña, código temporal ni token.

La posición de la partida y los turnos existen en SQLite. Al reabrir la pantalla o reconectar, el servidor devuelve el estado. Un turno vencido se finaliza o entrega el control al siguiente piloto. La base usa WAL, sincronización completa y transacciones. El diseño está orientado a un servidor local de exposición. El límite por IP usa la IP que recibe Express directamente. Con un proxy inverso, este control se aplica en conjunto a la IP del proxy.

`npm run backup` crea una instantánea consistente mediante la API de copia de SQLite. Para restaurar, detén la instancia, conserva su directorio de datos actual, copia la copia de seguridad a una ruta nueva y configura `DB_PATH` para abrirla. Conserva por separado la misma `APP_KEY` para poder usar los secretos MFA guardados y verificar resultados previos. [API de SQLite en Node.js](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)

## Autenticación multifactor y contraseñas

1. El piloto inicia sesión y confirma su contraseña en **Mi cuenta**. El servidor genera un secreto aleatorio de 160 bits y entrega al titular un QR `otpauth` y una clave manual para configurar su aplicación. La vinculación dura diez minutos.
2. El piloto introduce seis dígitos. La aplicación usa TOTP de 30 segundos, con tolerancia de un paso a cada lado. Solo acepta pasos posteriores al último consumido.
3. Una vez activado, los próximos accesos con contraseña quedan en una etapa pendiente. Verificar un TOTP válido o consumir un código de recuperación completa el acceso y rota la cookie.
4. Ocho códigos aleatorios de 80 bits se muestran una vez. El servidor guarda un HMAC específico de la cuenta y el instante de consumo. Para restablecer MFA, se exige la contraseña y un TOTP o un código de recuperación aún válido. El servidor invalida la configuración anterior y sus sesiones. La recuperación requiere conservar la contraseña y un código o un dispositivo previamente vinculado. [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)

Argon2id genera un salt por operación y aplica 19 MiB de memoria, dos pasadas y un carril. SHA-256 produce huellas rápidas para sesiones aleatorias e integridad. El secreto TOTP sí necesita ser recuperable. Se almacena con AES-256-GCM, un nonce aleatorio por cifrado y el identificador de cuenta como dato asociado. Las subclaves de cifrado, recuperación, límites y resultados se derivan de `APP_KEY` con etiquetas distintas. [Biblioteca node-argon2](https://github.com/ranisalt/node-argon2)

## Entorno de ejecución

La configuración local escucha en `127.0.0.1`. Para habilitar HTTPS, termina TLS en un proxy o servidor de tu infraestructura y define `APP_ORIGIN` con el origen HTTPS exacto y `COOKIE_SECURE=true`. Guarda `.env` y las copias con permisos de la cuenta del servicio. Reemplazar la clave tiene consecuencias sobre resultados históricos y autenticadores ya vinculados.
