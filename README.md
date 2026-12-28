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
- **Pistas ilimitadas**: importa archivos `WAV`, `MP3`, `FLAC`, `OGG` o `M4A`, o graba directamente desde tu micrófono.
- **Acústica física y 46 salas**: reflexiones tempranas de 6 paredes (método de fuentes imagen), oclusión, efecto Doppler y 46 salas de reverberación generadas en el dispositivo.
- **Suite de mezcla y masterización**: Mezclador Visual 2D con desenmascaramiento (IPC), EQ Espectral/Dinámica de hasta 24 nodos con EQ Sketch, Masterización con LUFS/stems/reference matching y editor polifónico Tono y Tiempo.
- **Animación y exportación**: línea de tiempo con clips, fundidos, automatización por puntos clave, trayectorias y exportación a `WAV` (Estéreo, Binaural, 5.1, 7.1, 7.1.4, 9.1.6 y Ambisonics orden 1–3).
- **Instalable sin conexión (PWA)**: funciona en PC, Mac, Linux, Android y iOS.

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
npx tsx --test src/audio/dspMath.test.ts src/state/channelLogic.test.ts src/audio/acoustics.test.ts src/audio/automation.test.ts src/audio/proSuite.test.ts
```

---

## Opción 3: Usar e instalar en teléfono o tablet (Android / iOS) y escritorio (PWA)

### Abrir desde tu celular en la misma red Wi-Fi

1. Arranca la app en tu PC con **Docker** (`docker compose up -d --build`) o con **Node.js** (`npm run dev`).
2. Obtén la IP local de tu PC:
   - **Windows**: ejecuta `ipconfig` y busca *Dirección IPv4* (ej. `192.168.1.25`).
   - **macOS**: ejecuta `ipconfig getifaddr en0`.
   - **Linux**: ejecuta `hostname -I`.
3. En el navegador de tu teléfono (conectado al mismo Wi-Fi), escribe `http://`, la IP que obtuviste y `:3000`. Ejemplo:
   ```text
   http://192.168.1.25:3000
   ```

> **Nota sobre grabación de micrófono en red local:** por seguridad del navegador, el acceso al micrófono y la instalación PWA completa requieren `localhost` o una conexión **HTTPS** (por ejemplo, al publicar la app o usando un proxy inverso con TLS como Caddy/Nginx/Cloudflare Tunnel).

### Instalar como aplicación (PWA)

- **Windows / macOS / Linux (Chrome o Edge)**: haz clic en el ícono de **Instalar** en el lado derecho de la barra de direcciones (o en el botón **Instalar** de la app si aparece).
- **Android (Chrome / Edge)**: abre el menú `⋮` → **Instalar aplicación** o **Añadir a pantalla de inicio**.
- **iPhone / iPad (Safari)**: toca el botón **Compartir** (`↑`) → **Añadir a pantalla de inicio**.

---

## Recomendaciones de uso y solución rápida de problemas

- **Usa auriculares** para percibir con precisión el audio binaural HRTF (frente, atrás, arriba, abajo, izquierda y derecha).
- **Si no escuchas audio al abrir**: haz clic en **Reproducir** o en **Probar I / D** (los navegadores bloquean el audio hasta la primera interacción del usuario).
- **Puerto 3000 en uso**: cambia el puerto con `PORT=8080 docker compose up -d` (en CMD: `set "PORT=8080" && docker compose up -d`) o `npx vite --port 8080 --host 0.0.0.0`.
- **Actualizar caché tras una nueva versión**: recarga con `Ctrl + Shift + R` (Windows/Linux) o `Cmd + Shift + R` (macOS).

---

*Built by VoltByte — **VoltByte Sound Rounds**.*
