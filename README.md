```text
██╗   ██╗ ██████╗ ██╗  ████████╗██████╗ ██╗   ██╗████████╗███████╗
██║   ██║██╔═══██╗██║  ╚══██╔══╝██╔══██╗╚██╗ ██╔╝╚══██╔══╝██╔════╝
██║   ██║██║   ██║██║     ██║   ██████╔╝ ╚████╔╝    ██║   █████╗  
╚██╗ ██╔╝██║   ██║██║     ██║   ██╔══██╗  ╚██╔╝     ██║   ██╔══╝  
 ╚████╔╝ ╚██████╔╝███████╗██║   ██████╔╝   ██║      ██║   ███████╗
  ╚═══╝   ╚═════╝ ╚══════╝╚═╝   ╚═════╝    ╚═╝      ╚═╝   ╚══════╝
```

![Banner de VoltByte](Banner-Disign-VoltByte.jpg)

# VoltByte Sound Rounds

Estación profesional de **audio espacial 3D, mezcla visual, ecualización espectral dinámica y masterización** que funciona 100 % en tu navegador (PWA sin servidor ni cuentas).

## Características principales

- **Espacio 3D completo (hemisferio superior e inferior)**: cabeza binaural HRTF esculpida con audífonos de estudio, posicionamiento cartesiano y polar (±180° azimut, ±90° elevación, hasta 30 m), vistas `3D`, `Superior`, `Lateral`, `Trasera` e `Inferior`, y accesos rápidos (`Frente ab.`, `Atrás ab.`, `Arriba`, `Abajo`, etc.).
- **Pistas ilimitadas y grabación de voz**: importa archivos `WAV`, `MP3`, `FLAC`, `OGG` o `M4A`, o graba directamente desde tu micrófono en **PC, Mac, Android (Chrome/Edge) e iOS (Safari)**.
- **Acústica física y 46 salas**: reflexiones tempranas de 6 paredes (método de fuentes imagen), oclusión, efecto Doppler y 46 salas de reverberación generadas en el dispositivo.
- **Suite de mezcla y masterización**: Mezclador Visual 2D con desenmascaramiento (IPC), EQ Espectral/Dinámica de hasta 24 nodos con EQ Sketch, Masterización con LUFS/stems/reference matching y editor polifónico Tono y Tiempo.
- **Animación y exportación**: línea de tiempo con clips, fundidos, automatización por puntos clave, trayectorias y exportación a `WAV` (Estéreo, Binaural, 5.1, 7.1, 7.1.4, 9.1.6 y Ambisonics orden 1–3).
- **100 % Responsive, instalable sin conexión (PWA) y listo para Capacitor**: controles táctiles ≥ 44×44 px en celular, soporte de áreas seguras (*notch*/barra inferior) y empaquetado nativo `.apk` / iOS.

---

## Opción 1: Ejecutar con Docker (recomendado en cualquier PC o servidor)

Funciona en **Windows, macOS, Linux y servidores ARM64 (como Raspberry Pi)** sin instalar Node.js.

### Paso 0: Instalar Docker (solo la primera vez)

**Windows**

Necesitas Windows 10 (22H2) o Windows 11 (23H2 o superior), 8 GB de RAM y la virtualización activada en el BIOS. Con Windows Home funciona, porque el proyecto usa contenedores Linux.

1. Abre **PowerShell como administrador** e instala WSL 2:
   ```powershell
   wsl --install
   wsl --update
   ```
2. Reinicia la computadora.
3. Instala Docker Desktop:
   ```powershell
   winget install -e --id Docker.DockerDesktop
   ```
   Si `winget` no está disponible, descarga el instalador desde [docker.com](https://www.docker.com/products/docker-desktop/).
4. Abre **Docker Desktop** desde el menú Inicio, acepta los términos y espera a que indique que el motor está en marcha.
5. Cierra la terminal, abre una nueva y comprueba la instalación:
   ```powershell
   docker --version
   docker compose version
   ```

**macOS:** instala [Docker Desktop](https://www.docker.com/products/docker-desktop/) y ábrelo antes de continuar.

**Linux / Raspberry Pi:** instala [Docker Engine y Docker Compose](https://docs.docker.com/engine/install/).

### Paso a paso con Docker Compose

1. **Clona el proyecto** y entra en su carpeta:
   ```bash
   git clone https://github.com/volt2089/VoltByte-Sound-Rounds.git
   cd VoltByte-Sound-Rounds
   ```
   Si la carpeta ya existe, no la clones de nuevo: entra en ella y ejecuta `git pull`.
2. **Construye y levanta el contenedor**:
   ```bash
   docker compose up -d --build
   ```
3. **Abre la aplicación en tu navegador**:
   ```text
   http://localhost:3000
   ```

> **Cambiar el puerto (opcional):** si el puerto `3000` ya está ocupado, usa otro puerto así:
> ```bash
> PORT=8080 docker compose up -d --build
> ```
> En Windows (CMD):
> ```bat
> set "PORT=8080" && docker compose up -d --build
> ```
> Luego abre `http://localhost:8080`.

### Alternativa directa con `docker build` y `docker run`

```bash
docker build -t voltbyte-sound-rounds .
docker run -d --name voltbyte-sound-rounds -p 3000:80 --restart unless-stopped voltbyte-sound-rounds
```

### Detener o actualizar el contenedor

```bash
# Detener y eliminar el contenedor
docker compose down

# Reconstruir tras descargar cambios nuevos
docker compose up -d --build
```

---

## Opción 2: Ejecutar localmente con Node.js (Windows, macOS y Linux)

### Requisitos
- [Node.js 20 o superior](https://nodejs.org/) (recomendado Node.js 22 LTS).

### Windows: instalación rápida sin reiniciar la PC

En **CMD**, instala Git y Node.js (solo la primera vez):
```bat
winget install -e --id Git.Git
winget install -e --id OpenJS.NodeJS.LTS
```

**Cierra CMD, abre uno nuevo** y ejecuta:
```bat
cd %USERPROFILE%
git clone https://github.com/volt2089/VoltByte-Sound-Rounds.git
cd VoltByte-Sound-Rounds
npm install
npm run dev
```

Entra a `http://localhost:3000` y deja la ventana abierta. Para detener la app, presiona `Ctrl + C`.

Las próximas veces solo necesitas:
```bat
cd %USERPROFILE%\VoltByte-Sound-Rounds
git pull
npm run dev
```

### Paso a paso

1. **Abre una terminal** en la carpeta del proyecto e instala las dependencias:
   ```bash
   npm install
   ```
2. **Inicia la aplicación en modo desarrollo**:
   ```bash
   npm run dev
   ```
3. **Abre en tu navegador**:
   ```text
   http://localhost:3000
   ```

### Compilar y ejecutar versión de producción local

```bash
npm run build
npm run preview -- --port 3000 --host 0.0.0.0
```

### Verificar tipos y pruebas

```bash
npm run lint
npx tsx --test src/audio/dspMath.test.ts src/state/channelLogic.test.ts src/audio/acoustics.test.ts src/audio/automation.test.ts src/audio/proSuite.test.ts src/audio/mobileMic.test.ts
```

---

```text
██████╗  █████╗ ███████╗ ██████╗ ███████╗    ██████╗  █████╗ ██████╗  █████╗     ███╗   ███╗ ██████╗ ██╗   ██╗██╗██╗
██╔══██╗██╔══██╗██╔════╝██╔═══██╗██╔════╝    ██╔══██╗██╔══██╗██╔══██╗██╔══██╗    ████╗ ████║██╔═══██╗██║   ██║██║██║
██████╔╝███████║███████╗██║   ██║███████╗    ██████╔╝███████║██████╔╝███████║    ██╔████╔██║██║   ██║██║   ██║██║██║
██╔═══╝ ██╔══██║╚════██║██║   ██║╚════██║    ██╔═══╝ ██╔══██║██╔══██╗██╔══██║    ██║╚██╔╝██║██║   ██║╚██╗ ██╔╝██║██║
██║     ██║  ██║███████║╚██████╔╝███████║    ██║     ██║  ██║██║  ██║██║  ██║    ██║ ╚═╝ ██║╚██████╔╝ ╚████╔╝ ██║███████╗
╚═╝     ╚═╝  ╚═╝╚══════╝ ╚═════╝ ╚══════╝    ╚═╝     ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝    ╚═╝     ╚═╝ ╚═════╝   ╚═══╝  ╚═╝╚══════╝
```

# 📱 PASOS PARA MÓVIL (ANDROID E iOS)

> **Guía paso a paso para descargar, instalar y usar VoltByte Sound Rounds en tu celular**, qué programas instalar y en qué sistema operativo funciona cada método.

## 1. ¿Qué programas y sistemas operativos necesitas?

| Qué quieres hacer | Sistema Operativo compatible | Programas necesarios |
| :--- | :--- | :--- |
| **Descargar e instalar la App en Android (PWA — sin APK)** | **Android 10 o superior** | **Google Chrome** o **Microsoft Edge** |
| **Descargar e instalar la App en iPhone / iPad (PWA)** | **iOS 15 / iPadOS 15 o superior** | **Safari** *(obligatorio en iOS para instalar PWA y usar el micrófono)* |
| **Ejecutar la app en tu PC para abrirla en el celular** | **Windows 10/11, macOS 12+ o Linux** | **Node.js 20+** *(o **Docker Desktop**)* |
| **Activar micrófono e instalación PWA en celular (HTTPS)** | **Windows, macOS o Linux** | **[Cloudflare Tunnel (`cloudflared`)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)** *(gratis, sin cuenta)* o **[ngrok](https://ngrok.com/)** |
| **Crear archivo `.apk` instalable para Android (Opcional)** | **Windows, macOS o Linux** | **Node.js 20+**, **Java JDK 17/21** y **[Android Studio](https://developer.android.com/studio)** |
| **Compilar app nativa para iPhone / iPad (Opcional)** | **macOS únicamente** | **Node.js 20+**, **[Xcode 15+](https://developer.apple.com/xcode/)** y **CocoaPods** |

---

## 2. Cómo descargar e instalar en tu celular como aplicación (Método PWA Recomendado)

Con este método **no necesitas cables ni compilar código**: se instala como app en tu pantalla de inicio, abre a pantalla completa y funciona incluso sin internet.

### Paso A: Enciende VoltByte Sound Rounds en tu PC con enlace seguro HTTPS

1. En tu PC (**Windows CMD/PowerShell**, **macOS** o **Linux**), entra a la carpeta del proyecto y levanta la app:
   ```bash
   cd VoltByte-Sound-Rounds
   npm install
   npm run build
   npm run preview -- --port 3000 --host 0.0.0.0
   ```
   *(Alternativa con Docker: `docker compose up -d --build`.)*
2. Abre una **segunda terminal** y crea un enlace **HTTPS** hacia tu puerto `3000` (obligatorio en Android e iOS para habilitar el micrófono y el botón de instalar):
   - **Con Cloudflare Tunnel (gratis, sin registro):**
     - En Windows puedes instalarlo con: `winget install --id Cloudflare.cloudflared`
     - Luego ejecuta:
       ```bash
       cloudflared tunnel --url http://localhost:3000
       ```
   - **O con ngrok:**
     ```bash
     ngrok http 3000
     ```
3. Copia el enlace **`https://...`** que aparece en la consola (ejemplo: `https://xxxx.trycloudflare.com`) y envíatelo a tu celular (por WhatsApp, Telegram o correo).

### Paso B: Descargar e instalar en **Android (Android 10+)**

1. Abre el enlace **`https://...`** en **Google Chrome** o **Microsoft Edge** en tu teléfono Android.
2. Toca el botón **Instalar** en la barra superior de VoltByte Sound Rounds, **o** toca el menú **`⋮`** (esquina superior derecha) → **Instalar aplicación** / **Añadir a pantalla de inicio**.
3. Pulsa **Instalar** para confirmar. El ícono de **VoltByte Sound Rounds** aparecerá en tu pantalla de inicio y cajón de aplicaciones.
4. **Grabar voz desde tu celular**: toca la pestaña inferior **Pistas** → botón **Voz** (ícono de micrófono) → acepta **Permitir** cuando Android pida acceso al micrófono.

### Paso C: Descargar e instalar en **iPhone / iPad (iOS 15+)**

1. Abre el enlace **`https://...`** en **Safari** *(en iPhone/iPad debes usar Safari para instalar la app)*.
2. Toca el botón **Compartir** (cuadro con flecha hacia arriba **`↑`** en la barra inferior de Safari).
3. Desliza hacia abajo y toca **Añadir a pantalla de inicio** (*Add to Home Screen*).
4. Pulsa **Añadir** (arriba a la derecha).
5. Abre **VoltByte Sound Rounds** desde el ícono creado en tu pantalla de inicio. Al pulsar **Voz** en la pestaña **Pistas**, toca **Permitir** para activar el micrófono.

---

## 3. Probar rápido desde tu celular en la misma red Wi-Fi (sin túnel HTTPS)

Si solo quieres probar el audio 3D, la mezcla y los botones táctiles en casa:

1. Arranca la app en tu PC con **Docker** (`docker compose up -d --build`) o con **Node.js** (`npm run dev -- --host 0.0.0.0 --port 3000`).
2. Obtén la IP local de tu PC:
   - **Windows**: ejecuta `ipconfig` y busca *Dirección IPv4* (ej. `192.168.1.25`).
   - **macOS**: ejecuta `ipconfig getifaddr en0`.
   - **Linux**: ejecuta `hostname -I`.
3. En el navegador de tu teléfono (conectado al mismo Wi-Fi), abre `http://TU_IP_LOCAL:3000`. Ejemplo:
   ```text
   http://192.168.1.25:3000
   ```

> ⚠️ **Importante sobre micrófono en HTTP local:** Android e iOS bloquean el acceso al micrófono (`getUserMedia`) y la instalación PWA completa en direcciones `http://192.168.x.x`. Para grabar desde el celular, usa un enlace **HTTPS** (Paso A con `cloudflared` o `ngrok`, o tu URL publicada).

---

## 4. Descargar / Generar `.apk` para Android o App Nativa iOS (Capacitor)

Este repositorio ya incluye **`capacitor.config.ts`** configurado (`appId: com.voltbyte.soundrounds`, `webDir: dist`, esquema `https` para AudioWorklet y micrófono).

### Comandos paso a paso (Windows / macOS / Linux)

```bash
# 1. Instalar Capacitor y las plataformas móviles
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios

# 2. Compilar la versión web optimizada en dist/
npm run build

# 3. Crear los proyectos nativos (solo la primera vez)
npx cap add android
npx cap add ios     # Requiere macOS + Xcode

# 4. Copiar la app compilada al proyecto nativo
npx cap sync

# 5. Abrir el proyecto para generar el .apk o instalar en iPhone
npx cap open android   # En Android Studio: Build → Build Bundle(s) / APK(s) → Build APK(s)
npx cap open ios       # En Xcode: selecciona tu iPhone y presiona Run (▶)
```

### Permisos manuales obligatorios antes de compilar el `.apk` / iOS

- **Android** (`android/app/src/main/AndroidManifest.xml`, dentro de `<manifest>`):
  ```xml
  <uses-permission android:name="android.permission.RECORD_AUDIO" />
  <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
  ```
- **iOS** (`ios/App/App/Info.plist`, dentro de `<dict>`):
  ```xml
  <key>NSMicrophoneUsageDescription</key>
  <string>VoltByte Sound Rounds necesita acceso al micrófono para grabar voz e instrumentos en tus pistas 3D.</string>
  ```

---

## Recomendaciones de uso y solución rápida de problemas

- **Usa auriculares** para percibir con precisión el audio binaural HRTF (frente, atrás, arriba, abajo, izquierda y derecha).
- **Si no escuchas audio al abrir**: toca o haz clic en **Reproducir** o **Probar I / D** (los navegadores móviles y de escritorio bloquean el audio hasta la primera interacción del usuario).
- **Si el micrófono aparece bloqueado en el celular**:
  - **Android (Chrome)**: toca el candado o ícono de ajustes a la izquierda de la URL → **Permisos** → **Micrófono** → **Permitir**.
  - **iPhone (Safari)**: toca `aA` en la barra de direcciones → **Configuración del sitio web** → **Micrófono** → **Permitir** (o **Ajustes → Safari → Micrófono**).
- **Puerto 3000 en uso**: cambia el puerto con `PORT=8080 docker compose up -d` (en CMD: `set "PORT=8080" && docker compose up -d`) o `npx vite --port 8080 --host 0.0.0.0`.
- **Actualizar caché tras una nueva versión**: recarga con `Ctrl + Shift + R` (Windows/Linux) o `Cmd + Shift + R` (macOS).

---

*Built by VoltByte — **VoltByte Sound Rounds**.*
