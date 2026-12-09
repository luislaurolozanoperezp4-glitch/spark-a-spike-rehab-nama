# Spark-a-SPIKE Rehab · NAMA

Robot de rehabilitación que se maneja con un **mango ergonómico**. Está pensado para las niñas y los niños con **parálisis cerebral** (MACS II y III, de 4 a 18 años) del **Instituto Nuevo Amanecer (NAMA)**, en Nuevo León.

El niño o la niña toma el mango con la mano y lo mueve. El robot avanza o retrocede siguiendo ese movimiento sobre un tapete con estaciones de actividades. Así un ejercicio de terapia se convierte en un juego con una consecuencia que se ve al instante: "yo muevo la mano y el robot se mueve".

**Versión 2 ("Spark")**: ESP32 + mango con potenciómetro + 2 motores TT con encoder, controlado y monitoreado desde la **app SRS** en el teléfono o tableta. No hay que instalar nada:

- **App publicada:** **https://srs-rehab.vercel.app**: se conecta al robot por **Bluetooth**.
- **Sin internet:** el robot crea su propia red Wi-Fi y sirve la misma app en http://192.168.4.1.

---

## Índice

- [¿Por qué este proyecto?](#por-qué-este-proyecto)
- [¿Cómo funciona?](#cómo-funciona)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Hardware](#hardware)
- [Conexiones (diagrama)](#conexiones-diagrama)
- [Cargar el firmware y la app](#cargar-el-firmware-y-la-app)
- [Conectarse al robot](#conectarse-al-robot)
- [Uso de la app](#uso-de-la-app)
- [Guía rápida: cómo usar la app](#guía-rápida-cómo-usar-la-app)
- [Documentación de la app SRS (cómo funciona por dentro)](#documentación-de-la-app-srs-cómo-funciona-por-dentro)
- [Calibración](#calibración)
- [Sesiones y datos (CSV)](#sesiones-y-datos-csv)
- [Seguridad](#seguridad)
- [Solución de problemas](#solución-de-problemas)
- [Simulador (probar sin robot)](#simulador-probar-sin-robot)
- [Publicar la app en Vercel](#publicar-la-app-en-vercel)
- [Diseño del mango](#diseño-del-mango)
- [Firmware original (v1) y sus parámetros](#firmware-original-v1-y-sus-parámetros)
- [Próximos pasos](#próximos-pasos)
- [Antecedentes](#antecedentes)
- [Créditos](#créditos)
- [Licencia](#licencia)

---

## ¿Por qué este proyecto?

- La parálisis cerebral es la primera causa de discapacidad motora en la infancia. En Nuevo León se reportan unos **4.4 casos por cada 1,000 nacimientos**.
- Las terapias convencionales suelen ser repetitivas. Por eso muchos niños pierden la motivación y abandonan el tratamiento.
- Los controles comerciales de movimiento (Joy-Con, controles de realidad virtual) no están hechos para manos con espasticidad, piden un agarre sostenido y cuestan entre $1,500 y $3,000 MXN.

**Spark-a-SPIKE Rehab** busca ser una herramienta **barata, resistente y divertida**. Va dirigida a niñas y niños de **4 a 18 años** en los niveles **II y III** de la escala **MACS** (Manual Ability Classification System), para trabajar la movilidad de la muñeca y la coordinación ojo-mano.

> En la primera versión (SPIKE-Rehab, con LEGO SPIKE Prime), la terapeuta recomendó cambiar la muñequera por **un mango que el niño simplemente pueda tomar**, agregar **sonido y luz** como retroalimentación y actividades con **colores, números y letras** alineadas con el salón de clases. Esta versión implementa esas recomendaciones.

---

## ¿Cómo funciona?

```
 ┌──────────┐  analógico  ┌───────────────────────────┐  PWM+dir  ┌──────────┐   ┌──────────────┐
 │  MANGO   │────────────►│           ESP32           │──────────►│ Puente H │──►│ 2 motores TT │
 │ (potenc.)│   GPIO 32   │ control · seguridad · log │           │ (L298N)  │   │ con encoder  │
 └──────────┘             │                           │◄──────────────────────────┤  pulsos A/B  │
                          │ Wi-Fi + Bluetooth LE (BLE)│                            └──────────────┘
                          └─────────────┬─────────────┘
                                        │ Bluetooth (app SRS en https) o Wi-Fi "SpikeRehab-XXXX"
                               ┌────────▼────────┐
                               │ Teléfono/tableta│  app web: manejar, actividades,
                               │ (terapeuta)     │  sesiones, calibración, ajustes
                               └─────────────────┘
```

**La idea básica (igual que en la primera versión del código):**

1. El **mango** tiene un potenciómetro. Al moverlo cambia el voltaje que lee el ESP32 (de 0 a 4095).
2. El valor central (`2048`) es la posición de **reposo**: el robot no se mueve.
3. Si el mango se inclina hacia un lado, el robot **avanza**. Si se inclina hacia el otro, **retrocede**. Mientras más se inclina, más rápido va, hasta un límite seguro.
4. Una **zona muerta** alrededor del centro ignora los temblores y los movimientos pequeños involuntarios.
5. Los **encoders** de las ruedas cuentan cuánto giró cada una, y esos datos se guardan en un archivo CSV de la memoria interna del ESP32. Así el terapeuta puede medir el trabajo de cada sesión.

**Lo que agrega la versión 2:**

1. La lectura del mango (0–4095) se promedia, se le quita la **zona muerta** (temblores) y se **suaviza** (α = 0.15, igual que en la v1).
2. Esa señal controla la velocidad de las dos ruedas en proporción. Una **rampa** de aceleración convierte los tirones (espasticidad) en movimientos suaves, y un **límite global** (`pwm_max`) impide que el robot vaya rápido.
3. Los **encoders** miden RPM, vueltas y distancia de cada rueda.
4. La app recibe **telemetría 10 veces por segundo**, permite cambiar de modo, elegir actividades, registrar **sesiones** con métricas clínicas y ajustar **todo** sin volver a programar.
5. Si la app deja de comunicarse **1 segundo**, el robot **se detiene solo**.

### Modos

| Modo | Quién maneja | Para qué |
|---|---|---|
| **Reposo** | — | Motores apagados. Es el modo al encender y después de ALTO. |
| **Mango** | El niño | Modo principal. Dirección: *solo recto* (por defecto) o *asistida* (el terapeuta gira desde la app mientras el niño controla la velocidad). |
| **Movimiento** (solo en la app) | El niño | El teléfono va sujeto al mango: sus sensores de inclinación mueven y giran el robot. Para el robot es modo *Joystick* controlado por la app. |
| **Joystick** | El terapeuta | Joystick virtual grande o flechas, con mezcla diferencial. |
| **Velocidad** | — | Lazo cerrado: RPM objetivo por rueda, o una sola con corrección para ir en línea recta. |
| **Prueba** | — | Cada motor por separado, conteo de pulsos en vivo y calibraciones. |

### Actividades (estaciones del tapete)

| Actividad | Velocidad (de `pwm_max`) | Qué hace la app |
|---|---|---|
| Manejo libre | 80 % | Animación del robot que sigue al mango, tiempo, distancia, ánimos |
| Dibujo libre (plumón en el robot) | 20 % | Igual, lo más lento posible: precisión |
| Números 0–9 | 40 % | Grupos A (0–3), B (4–7), C (8–9). Muestra el número grande con puntos, lo anuncia con N pitidos y voz, repite cada 5 s. «¡Llegó!» → celebración y otro número |
| Colores (rojo, azul, verde, amarillo) | 60 % → 30 % cerca | Muestra y dice el color (con **forma** para daltonismo: ● ■ ▲ ★). «Cerca» baja la velocidad |
| Letras y sílabas | 40 % | Lista configurable (español, alineada con el salón) |

Cada llegada vale una **estrella**; 5 estrellas completan una **ronda** con una celebración más grande. La pantalla de Actividades muestra las estrellas del día por actividad (se guardan solo en el dispositivo, sin datos del paciente).

Toda la retroalimentación es **positiva**: sonidos alegres, confeti y mensajes de ánimo. No hay sonidos de "error" ni castigos. Todos los porcentajes se cambian en **Ajustes**.

---

## Estructura del repositorio

```
app/                      App SRS (HTML + CSS + JS sin compilación, ~64 KB gzip). Ver «Documentación de la app»
  index.html              Todas las pantallas (se muestran/ocultan por la ruta #manejar, #ajustes…)
  css/                    themes.css (8 temas), app.css (diseño general) y un CSS por pantalla (drive, activities, sessions, settings)
  js/                     main.js, conn.js (Wi-Fi / Bluetooth), theme.js, icons.js, i18n.js (ES/EN),
                          audio.js, chart.js, ui.js, screens/*.js (una por pantalla)
  manifest.json, sw.js    PWA (instalable y sin conexión cuando se sirve por https)
  vercel.json             Configuración para publicar en Vercel
dist/srs-app.zip          La app lista para subir a Vercel
tools/simulator/          Simulador del robot para probar la app sin hardware (no se publica)
firmware/                 Proyecto PlatformIO (también abre en Arduino IDE: firmware.ino)
  platformio.ini
  src/                    main.cpp + módulos (ver abajo)
  data/www/               La app comprimida (.gz) que se sube a LittleFS
  tools/build_data.py     Copia y comprime app/ → data/www (automático en uploadfs)
PROTOCOL.md               Referencia de mensajes (WebSocket, Bluetooth LE) y API HTTP
```

Módulos del firmware (`firmware/src`):

| Archivo | Función |
|---|---|
| `Config.h` | Pines y constantes fijas |
| `Settings` | Todos los parámetros ajustables, guardados en NVS (sobreviven reinicios) |
| `MotorController` | PWM con signo por lado, rampa suave, tope `pwm_max`, compensación de zona muerta |
| `EncoderReader` | Interrupciones (en IRAM), lecturas atómicas, RPM, vueltas, distancia |
| `SpeedPID` | Velocidad en lazo cerrado (anticipación + P o PI), objetivos con signo |
| `HandleInput` | Sobremuestreo, centro, zona muerta, suavizado, inversión, calibración de 3 s, detección de falla |
| `SessionLogger` | CSV por sesión en LittleFS, búfer en RAM, métricas clínicas |
| `Safety` | Tiempo de espera, rueda bloqueada |
| `Comms` | Wi-Fi (AP / estación con respaldo), mDNS, servidor HTTP, WebSocket; reparte los mensajes entre Wi-Fi y Bluetooth |
| `BleLink` | Bluetooth LE (NimBLE, servicio Nordic UART): una app a la vez, mismos mensajes JSON |
| `Robot` | Modos, comandos, control único, paros de seguridad, telemetría |

---

## Hardware

| Componente | Cantidad | Notas |
|---|---|---|
| ESP32 DevKit (ESP32-WROOM-32) | 1 | Microcontrolador |
| Motor TT con encoder Hall, reductora 1:48, eje metálico | 2 | 5–12 V (recomendado 6–9 V), 0.25 A nominal / 0.6 A bloqueado, ~155 rpm en la rueda, encoder AB de 3 líneas |
| Puente H doble (L298N o similar) | 1 | ENA/IN1/IN2 y ENB/IN3/IN4 |
| Potenciómetro (270°, 10 kΩ) | 1 | Dentro del mango |
| Resistencia 100 kΩ | 1 | *Recomendada*: de GPIO 32 a GND, para detectar el mango desconectado |
| Batería / fuente 6–9 V | 1 | Para los motores |
| Ruedas (65 mm) y chasis | — | |
| Mango ergonómico | 1 | Es el sensor de movimiento; ver [Diseño del mango](#diseño-del-mango) |

### Conector del motor (PH2.0, 6 pines)

| Pin | Señal | Va a |
|---|---|---|
| 1 | GND del encoder | GND común |
| 2 | Fase A | GPIO del ESP32 |
| 3 | Fase B | GPIO del ESP32 |
| 4 | VCC del encoder | **3.3 V** |
| 5 | M+ | Salida del puente H |
| 6 | M− | Salida del puente H |

> **Alimenta los encoders con 3.3 V**, no con 5 V: las fases A/B salen al voltaje de VCC y los pines del ESP32 **no toleran 5 V**.

---

## Conexiones (diagrama)

```
                         ESP32 DevKit
                   ┌──────────────────────┐
  Potenciómetro    │                      │
  (mango)          │                      │
   extremo 1 ──────┤ 3V3                  │
   cursor   ───┬───┤ GPIO32 (ADC1)        │
   extremo 2 ──┼───┤ GND                  │
               └─[100k]─ GND (recomendado)│
                   │                      │         Puente H (L298N)
                   │ GPIO25 ──────────────┼──────── ENA  (quitar jumper)
                   │ GPIO26 ──────────────┼──────── IN1
                   │ GPIO27 ──────────────┼──────── IN2      OUT1/OUT2 ── M+/M− motor IZQ
                   │ GPIO14 ──────────────┼──────── ENB  (quitar jumper)
                   │ GPIO18 ──────────────┼──────── IN3
                   │ GPIO19 ──────────────┼──────── IN4      OUT3/OUT4 ── M+/M− motor DER
                   │ GND ─────────────────┼──────── GND ──── (−) batería 6–9 V
                   │                      │         12V ──── (+) batería 6–9 V
  Encoder IZQ      │                      │
   A ──────────────┤ GPIO34 (solo entrada)│
   B ──────────────┤ GPIO35 (solo entrada)│
  Encoder DER      │                      │
   A ──────────────┤ GPIO36 / VP          │
   B ──────────────┤ GPIO39 / VN          │
  VCC encoders ────┤ 3V3                  │
  GND encoders ────┤ GND                  │
                   └──────────────────────┘
   Alimentación del ESP32: USB o el 5V del L298N (si la batería es ≥ 7 V) al pin 5V/VIN.
```

| Función | GPIO del ESP32 | Constante en el código (v1) |
|---|---|---|
| Potenciómetro del mango | 32 | `POT_MANGO` |
| Motor izquierdo: PWM | 25 | `ENA` |
| Motor izquierdo: dirección 1 | 26 | `IN1` |
| Motor izquierdo: dirección 2 | 27 | `IN2` |
| Motor derecho: PWM | 14 | `ENB` |
| Motor derecho: dirección 1 | 18 | `IN3` |
| Motor derecho: dirección 2 | 19 | `IN4` |
| Encoder izquierdo A | 34 | `ENC_IA` |
| Encoder izquierdo B | 35 | `ENC_IB` |
| Encoder derecho A | 36 | `ENC_DA` |
| Encoder derecho B | 39 | `ENC_DB` |

En la versión 2 los mismos pines están en `firmware/src/Config.h`.

> **Importante:** el GND del ESP32, el del puente H y el de la batería deben estar **unidos**. Los GPIO 34–39 son solo de entrada y no tienen pull-up interno; el encoder ya trae el suyo.

---

## Cargar el firmware y la app

Se cargan **dos cosas**: el firmware (programa) y el sistema de archivos (la app web, en LittleFS).

### Opción A: PlatformIO (recomendada)

1. Instala [VS Code](https://code.visualstudio.com/) y la extensión **PlatformIO IDE** (o `pip install platformio`).
2. Abre la carpeta `firmware/`. La primera compilación descarga el ESP32 Arduino core **3.x** (plataforma *pioarduino*, fijada en `platformio.ini`) y las librerías:
   - ArduinoJson 7 · ESP32Async/AsyncTCP · ESP32Async/ESPAsyncWebServer · h2zero/NimBLE-Arduino 2 (Bluetooth)
   - Esquema de particiones `huge_app.csv` (Wi-Fi + Bluetooth no caben en el de 1.2 MB)
3. Conecta el ESP32 por USB y ejecuta:
   ```
   pio run -t upload      # firmware
   pio run -t uploadfs    # app web (copia y comprime ../app en data/www automáticamente)
   pio device monitor     # monitor serie a 115200
   ```
   Deberías ver `SPIKE REHAB INICIADO` y la red y dirección del robot.

> En Windows, ejecuta `pio` desde **PowerShell o CMD**, no desde Git Bash/MSYS (las herramientas de ESP-IDF no lo soportan).
> Si Windows muestra «esptool.exe ha sido bloqueado por la directiva de Device Guard» (Control inteligente de aplicaciones), esa PC no deja ejecutar la herramienta que empaqueta el firmware: compila y sube desde otra computadora o desde el Arduino IDE en una PC sin ese bloqueo.

**Prueba de motores (como el sketch de prueba de la v1):** con el robot conectado, entra a *Ajustes → Calibración y prueba → Prueba de motores* y comprueba que las dos ruedas giren hacia adelante antes de dejar que un niño lo use.

### Opción B: Arduino IDE 2

1. En **Archivo → Preferencias → URLs adicionales** agrega `https://espressif.github.io/arduino-esp32/package_esp32_index.json`, e instala **esp32 de Espressif, versión 3.x**.
2. Instala las librerías **ArduinoJson** (Benoît Blanchon, v7), **Async TCP** y **ESP Async WebServer** (ambas del autor *ESP32Async*) y **NimBLE-Arduino** (h2zero, v2).
3. Abre `firmware/firmware.ino` (la carpeta debe llamarse `firmware`; el IDE compila también `src/`). Placa **ESP32 Dev Module**, esquema de particiones **Huge APP (3MB No OTA/1MB SPIFFS)** (Wi-Fi + Bluetooth no caben en el esquema por defecto). Sube.
4. Para la app instala el plugin [arduino-littlefs-upload](https://github.com/earlephilhower/arduino-littlefs-upload), ejecuta antes `python firmware/tools/build_data.py` y luego **Ctrl+Shift+P → Upload LittleFS to Pico/ESP8266/ESP32**.

Si solo se sube el firmware, al abrir la dirección del robot aparece una página que recuerda subir la app.

---

## Conectarse al robot

Hay dos formas. Las dos usan el mismo protocolo y las mismas reglas de seguridad.

### A) Bluetooth (app publicada en https, por ejemplo en Vercel)

1. Enciende el robot y espera ~5 s.
2. En el teléfono o tableta abre la app publicada: **https://srs-rehab.vercel.app**. Usa **Chrome o Edge** en Android, Windows, Mac o Chromebook.
3. Pulsa **Conectar dispositivo** y elige **SpikeRehab-XXXX** en la lista. La app vuelve a conectarse sola si se pierde la señal.
4. Elige un modo y presiona **Iniciar**. **ALTO** está siempre visible.

> iPhone/iPad (Safari) no permite Bluetooth desde páginas web: en esos equipos usa la opción B (Wi-Fi).
> Una página https no puede abrir conexiones `ws://` al robot, por eso la app publicada usa Bluetooth.

### B) Wi-Fi del robot (sin internet)

1. Conéctate a la red **`SpikeRehab-XXXX`** (las 4 letras salen de la MAC del robot), contraseña **`rehab1234`**.
2. Abre **http://192.168.4.1** (o http://spikerehab.local). El robot sirve la app.
3. Elige un modo y presiona **Iniciar**.

> El modo **Movimiento** (sensores del teléfono) solo funciona en la app publicada (https), porque los navegadores bloquean los sensores en páginas http.

**Red de la clínica (opcional):** en *Ajustes → Red* elige «Unirse a la red de la clínica», escribe nombre y contraseña y reinicia. El robot se anuncia como `spikerehab.local`. Si no logra conectarse en **15 s**, vuelve a crear su propia red `SpikeRehab-XXXX`.

**Varios dispositivos:** el primero en conectarse controla el robot; los demás ven la telemetría en modo «solo vista» y pueden pulsar **Tomar control** (los motores se desactivan al cambiar de control).

**Instalar como app (PWA):** el navegador solo permite instalar apps y usarlas sin conexión cuando se sirven por **https** o **localhost**. En `http://192.168.4.1` la app funciona igual (la sirve el robot y no necesita internet) y se puede agregar a la pantalla de inicio como acceso directo.

---

## Uso de la app

| Pantalla | Qué hay |
|---|---|
| **Manejar** | Selector de modo (Reposo, Mango, Movimiento, Joystick, Velocidad), actividad/límite de velocidad, dirección del mango en vivo, joystick o flechas, dirección asistida, RPM objetivo, RPM/PWM/vueltas por rueda, distancia |
| **Actividades** | Aviso de si el robot está listo, estrellas del día, las 5 estaciones agrupadas (*Movimiento libre* y *Aprender jugando*) y pantallas grandes para el niño con estrellas por ronda, sonidos y voz opcional |
| **Sesiones** | Código de paciente, notas, inicio/fin, métricas en vivo, resumen, historial con gráfica, descarga CSV, borrar |
| **Ajustes** | *Conexión* (Bluetooth / Wi-Fi), *Calibración y prueba*, *Apariencia* (temas), *Sonido y voz*, idioma, y **Parámetros del robot** (protegidos con PIN, por defecto **1234**): zona muerta, suavizado, velocidad máxima, rampa, Kp/Ki, pulsos por vuelta, diámetro, ángulo del mango, inversiones, velocidades de actividades, sílabas, Wi-Fi, PIN, reinicio y restablecer de fábrica |

**Conectar dispositivo:** mientras no haya robot conectado, arriba de cada pantalla aparece una tarjeta con el botón **Conectar dispositivo**, que abre directamente la lista de Bluetooth (o, sin Bluetooth, la pantalla de Conexión con los pasos de Wi-Fi).

**Tarjeta Mango** (en *Manejar*): un **dial** que se mueve como la palanca real (reposo arriba, adelante a la derecha). La aguja es la posición del mango, la franja gris la zona muerta, la franja clara el **rango alcanzado** y el arco de color la velocidad que se manda a las ruedas. Al lado: aviso de si se puede **Iniciar** («En reposo: listo para Iniciar» / «Suelta el mango para poder iniciar»), rango alcanzado en grados, **movimientos**, **tiempo activo**, lectura del potenciómetro y botones *Reiniciar* y *Calibrar centro*.

En los modos Joystick, Velocidad, Movimiento y Reposo la tarjeta del mango indica **«Solo medición»**: sigue midiendo el rango y los movimientos, pero el mango no mueve el robot. La tarjeta **Recorrido** muestra la velocidad real del robot en cm/s (calculada con las RPM y el diámetro de la rueda), hacia dónde va, la distancia, el tiempo en marcha y una gráfica de los últimos 30 s.

**Modo Movimiento:** sujeta el teléfono al mango (o que el niño lo sostenga). Pulsa *Activar sensores*: la posición actual queda como reposo. Inclinar hacia adelante/atrás mueve el robot e inclinar a los lados lo hace girar (se puede desactivar el giro). Tiene zona muerta de 5°, suavizado contra tirones y, si el sensor deja de enviar datos, el robot se detiene.

**Temas** (*Ajustes → Apariencia*): Automático (sigue el modo claro/oscuro del teléfono), Neutro, Arena, Salvia, Niebla, Noche, **Naranja y negro** y Alto contraste. Se guardan en el dispositivo. El botón ALTO es rojo en todos los temas.

**Sonido y voz** (*Ajustes → Sonido y voz*): silenciar sonidos, silenciar voz, vibración y *mantener la pantalla encendida* (recomendado: evita que el robot se detenga porque el teléfono se bloqueó).

Idioma: español (México) por defecto, inglés en *Ajustes*. Botones de al menos 56 px, alto contraste, colores aptos para daltonismo y el estado nunca se indica solo con color.

---

## Guía rápida: cómo usar la app

**Antes de la sesión (una sola vez por equipo)**

1. Abre **https://srs-rehab.vercel.app** en Chrome (Android, Windows, Mac o Chromebook). En el menú del navegador elige **Instalar app / Agregar a pantalla de inicio**: queda como una app más y funciona sin internet.
2. En **Ajustes → Apariencia** elige un tema y en **Sonido y voz** activa o silencia sonidos y voz. Deja **Mantener la pantalla encendida** activado.
3. En **Ajustes → Calibración y prueba** calibra el **centro del mango** (3 s, sin tocarlo) y prueba los motores.

**Cada sesión**

1. **Enciende el robot** y espera 5 s.
2. **Conecta:** la app abre en *Conexión* → **Conectar dispositivo** → elige **SpikeRehab-XXXX**. El punto verde arriba indica que está conectado. (Sin Bluetooth: conéctate al Wi-Fi `SpikeRehab-XXXX` y abre http://192.168.4.1.)
3. **(Opcional) Registra la sesión:** en **Sesiones** escribe el código del paciente (nunca el nombre) y pulsa *Iniciar sesión*.
4. **Elige qué hacer:**
   - **Manejar → Mango:** el niño mueve el mango y el robot avanza o retrocede. La etiqueta (por ejemplo «Adelante 42 %») muestra hacia dónde empuja.
   - **Manejar → Movimiento:** sujeta el teléfono al mango y pulsa *Activar sensores*; la posición actual queda como reposo. Inclinar adelante/atrás mueve el robot y a los lados lo gira. *Recentrar* vuelve a fijar el reposo.
   - **Manejar → Joystick:** el terapeuta maneja con el joystick o las flechas.
   - **Actividades:** elige una estación (Manejo libre, Dibujo, Números, Colores, Sílabas). El robot se pone solo en modo Mango con la velocidad de esa actividad.
5. Cuando el niño esté listo y con el mango en reposo, pulsa **Iniciar** (arriba).
6. En las actividades, cuando el robot llegue a la meta pulsa **¡Llegó!**: el niño gana una estrella y la app celebra; 5 estrellas completan la ronda. En *Colores* pulsa **Cerca: más despacio** cuando el robot se acerque.
7. **ALTO** (rojo, siempre arriba) detiene el robot al instante desde cualquier pantalla. Para seguir, pulsa **Iniciar** otra vez.
8. Al terminar, en **Sesiones** pulsa *Terminar*: verás el resumen (tiempo activo, rango de movimiento, repeticiones, distancia) y podrás **descargar el CSV**.

**Consejos**

- Si el robot se detiene solo, la app muestra el motivo (señal perdida, mango sin respuesta, rueda bloqueada). Acércate al robot y pulsa **Iniciar**.
- Si el robot se mueve sin tocar el mango, recalibra el centro o sube la *zona muerta* (Ajustes → Parámetros del robot, PIN 1234).
- Solo un dispositivo controla el robot; los demás quedan en «solo vista» y pueden pulsar **Tomar control**.

---

## Documentación de la app SRS (cómo funciona por dentro)

La app SRS es una **aplicación web progresiva (PWA)** hecha con HTML, CSS y JavaScript **sin frameworks ni compilación**. La misma carpeta `app/` se publica en Vercel (https) y también se graba en el robot (LittleFS) para usarla sin internet.

### Arquitectura

| Archivo | Qué hace |
|---|---|
| `index.html` | Contiene todas las pantallas. Solo una está visible a la vez según la ruta (`#drive`, `#activities`, `#sessions`, `#settings`, `#connect`, `#calibrate`, `#stage`). La barra inferior tiene 4 pestañas. |
| `js/main.js` | Arranque: aplica el tema, idioma y preferencias; enrutador de pantallas; botones **Iniciar** y **ALTO**; vibración; *mantener pantalla encendida* (Wake Lock); registra el service worker. |
| `js/conn.js` | La conexión con el robot. Dos transportes con la misma interfaz: **WebSocket** (`ws://<robot>/ws`, cuando la app la sirve el robot) y **Bluetooth LE** (Web Bluetooth, servicio Nordic UART, cuando la app está en https). Envía el «ping» cada 200 ms, reconecta sola, reparte telemetría y eventos a las pantallas y descarga archivos por partes cuando va por Bluetooth. |
| `js/screens/drive.js` | Pantalla **Manejar**: modos, medidor del mango con su dirección, joystick/flechas, velocidad en RPM y el modo **Movimiento** (sensores del teléfono). |
| `js/screens/activities.js` | **Actividades**: tarjetas agrupadas, aviso de «robot listo», estrellas del día y las pantallas grandes para el niño (números, colores con forma, sílabas, manejo y dibujo libre) con celebraciones. |
| `js/screens/sessions.js`, `js/chart.js` | **Sesiones**: iniciar/terminar, métricas en vivo, resumen, historial, gráfica y descarga del CSV. |
| `js/screens/settings.js` | **Ajustes**: conexión, calibración, temas, sonido/voz/vibración/pantalla, idioma y parámetros del robot (con PIN). |
| `js/screens/connect.js`, `calibrate.js` | Conexión (Bluetooth o Wi-Fi) y calibración del mango, pulsos por vuelta y prueba de motores. |
| `js/theme.js`, `css/themes.css` | 8 temas con variables CSS (`html[data-theme]`). «Automático» sigue el modo claro/oscuro del sistema. |
| `js/audio.js` | Sonidos generados con Web Audio (sin archivos) y voz con la síntesis del navegador; se pueden silenciar. |
| `js/i18n.js` | Textos en español (México) e inglés. |
| `js/icons.js` | Íconos de línea en SVG (la app no usa emojis). |
| `sw.js`, `manifest.json` | Service worker «red primero, caché de respaldo»: la app abre sin internet después de la primera visita. Instalable como app. |

### Cómo se comunica con el robot

1. **Conectar.** Por Bluetooth la app pide el dispositivo (`requestDevice`, filtro por el servicio o el nombre `SpikeRehab`), se suscribe a las notificaciones y escribe en la característica RX. Por Wi-Fi abre un WebSocket. El primero en conectarse controla el robot.
2. **Mensajes.** Todo es JSON de una línea (`{"type":"mode","value":"handle"}`). Por Bluetooth cada mensaje termina en `\n` y se divide en paquetes de 180 bytes (o 20 si el teléfono no admite más). La referencia completa está en [`PROTOCOL.md`](PROTOCOL.md).
3. **Telemetría.** El robot envía 10 veces por segundo el modo, si está activo, la lectura del mango, RPM/PWM/vueltas de cada rueda y la distancia. Todas las pantallas se actualizan con ella.
4. **Seguridad.** La app manda un `ping` cada 200 ms; si el robot no recibe nada en 1 s se detiene. **ALTO** se envía antes que cualquier otro mensaje pendiente.
5. **Archivos por Bluetooth.** Como Bluetooth no tiene HTTP, la lista de sesiones y los CSV se piden con mensajes (`list_sessions`, `read_file`) en bloques de 768 bytes.

### Modo Movimiento (sensores del teléfono)

- Usa `deviceorientation` (inclinación del teléfono). Los navegadores solo lo permiten en **https**, y en iPhone pide permiso.
- Al activar, la posición actual queda como **reposo**. La inclinación adelante/atrás (β) da la velocidad y la lateral (γ) el giro (desactivable).
- **Zona muerta de 5°**, **rango ajustable** (inclinación para velocidad máxima) y **suavizado** exponencial (0.3) contra tirones.
- Envía `drive` 10 veces por segundo. Si el sensor deja de dar datos 400 ms, manda cero; si la app deja de mandar, el robot pone el joystick en cero a los 500 ms y la regla de 1 s sigue vigente.

### Qué se guarda en el teléfono

Solo preferencias, nunca datos de pacientes: tema, idioma, sonido, voz, vibración, pantalla encendida, transporte (Bluetooth/Wi-Fi), ajustes del modo Movimiento, grupo de números y las estrellas del día. Las sesiones y sus CSV se guardan **en el robot**.

### Probar y modificar la app

- Para probarla sin robot: `python tools/simulator/serve.py` (ver [Simulador](#simulador-probar-sin-robot)).
- Para probarla con un robot real por Bluetooth: `cd app` y `python -m http.server 8000`, luego abre http://localhost:8000 en Chrome (Bluetooth funciona en `localhost`).
- Después de cambiar la app: `python firmware/tools/build_data.py` (copia comprimida para el robot) y vuelve a publicarla en Vercel.

---

## Calibración

Todo se hace desde **Ajustes → Calibración y prueba**, sin volver a programar.

1. **Centro del mango:** deja el mango en reposo y pulsa *Calibrar centro (3 s)*. El robot promedia las lecturas (como la calibración de 3 s del giroscopio en la v1) y lo guarda. Si el mango se movió, pide repetir.
2. **Pulsos por vuelta:** marca una rueda con cinta, pulsa *Empezar conteo*, gírala a mano **exactamente 10 vueltas** y pulsa *Terminar*. La app muestra el resultado y la diferencia con el valor actual; pulsa *Guardar*. Valor teórico: 3 pulsos × 48 (reductora) × 2 flancos = **288**. Con el valor calibrado, RPM y vueltas coinciden con un conteo a mano dentro de ±3 %.
3. **Prueba de motores:** *Entrar a modo prueba* → **Iniciar** → mueve cada control. Con valores positivos las dos ruedas deben ir hacia adelante y contar positivo.
4. **Ajustes finos por niño** (en *Ajustes*):
   - **Zona muerta:** súbela si el robot reacciona a temblores; bájala si al niño le cuesta arrancarlo.
   - **Suavizado α:** más bajo = más suave; más alto = responde más rápido.
   - **Velocidad máxima:** empieza en 100–150 y súbela solo cuando el niño controle bien.
   - **Rampa:** más baja = arranques y frenados más suaves.
   - **PWM mínimo de arranque:** si movimientos pequeños del mango no mueven el robot (los motores TT con L298N suelen necesitar 60–90), súbelo.
   - Lo ideal es ajustar la zona muerta y la velocidad **para cada niño** junto con el terapeuta.

**Por qué 288 pulsos:** el encoder tiene 3 líneas y la reductora es 48:1 → 144 ciclos por vuelta de la rueda; contando **ambos flancos** de la fase A son unos **288 pulsos por vuelta**. Para confirmarlo, marca la rueda, gírala 10 vueltas y divide el conteo entre 10.

---

## Sesiones y datos (CSV)

- Una **sesión** tiene código de paciente (**nunca el nombre**), actividad, notas, inicio y fin.
- Durante la sesión se guarda una fila cada **200 ms** en `/sessions/<fecha>_<paciente>_<n>.csv`. Las filas se acumulan en RAM y se escriben cada 5 s (protege la memoria flash); cada archivo tiene un tamaño máximo (512 KB por defecto). **Fuera de una sesión no se escribe nada.**
- Si queda menos del **10 %** de memoria libre, no se pueden iniciar sesiones: descarga y borra las antiguas.

Columnas (las 7 primeras son las del CSV original, para que las hojas de cálculo anteriores sigan funcionando):

```csv
Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der,Modo,Mango_raw,Mango_pos,Mango_norm,Mango_filtrado,Mango_grados,PWM_Izq,PWM_Der
200,12.50,12.30,0.210,0.200,60,59,handle,2600,0.268,0.180,0.140,36.4,72,71
```

**Resumen al terminar** (métricas para la validación clínica):

| Métrica | Significado |
|---|---|
| Duración / tiempo activo | Tiempo total y tiempo con el mango fuera de la zona muerta (y %) |
| Rango de movimiento | Posición mínima y máxima del mango, en grados (ángulo configurable, 270° por defecto) |
| Repeticiones | Ciclos completos adelante↔atrás, con histéresis |
| Movimientos | Cada salida de la zona de reposo (útil si el niño solo flexiona hacia un lado) |
| Distancia / velocidad media | Recorrido de las ruedas |
| Paros de seguridad | Cuántas veces se detuvo por seguridad |

En **Sesiones** se ve la gráfica (posición del mango y RPM contra tiempo) y se descarga el CSV.

Con estos datos el terapeuta puede ver **cuánto tiempo** trabajó el niño, **cuántas vueltas** dio el robot y si los movimientos fueron **parejos**. Son métricas objetivas para dar seguimiento a la rehabilitación.

---

## Seguridad

| Regla | Cómo |
|---|---|
| Señal perdida | La app envía un «ping» cada 200 ms. Si el robot no recibe nada en **1 s** (app cerrada, teléfono bloqueado, Wi-Fi apagado), **se detiene**. |
| Botón ALTO | Siempre visible, en todas las pantallas, funciona desde cualquier dispositivo conectado. Detiene sin rampa y deja el robot en **Reposo** hasta pulsar **Iniciar**. |
| Arranque seguro | Motores desactivados al encender, tras reconectar, tras cualquier paro y al cambiar quién controla. En modo Mango, **Iniciar** solo funciona con el mango en reposo. |
| Velocidad limitada | `pwm_max` (150 de 255) es un tope que ningún modo supera, más el límite de cada actividad. |
| Movimiento suave | Rampa de aceleración + suavizado: los tirones del mango no se convierten en tirones del robot. |
| Rueda bloqueada | Si una rueda recibe > 60 % de potencia pero no gira durante 1.5 s, se detiene y avisa. |
| Mango desconectado | Lectura pegada a 0 o 4095 ⇒ falla y paro (por eso la resistencia de 100 kΩ a GND en GPIO 32). |
| Un solo control | Solo un dispositivo maneja; los demás solo ven. |
| Watchdog | Si el programa se cuelga, el ESP32 se reinicia y los motores arrancan apagados. |

Además: los motores también quedan apagados si falla la memoria (LittleFS); lija las piezas impresas en 3D para quitar bordes filosos, y **usa el robot siempre con supervisión** de un terapeuta o adulto.

---

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| No aparece la red `SpikeRehab-XXXX` | Robot sin energía, o configurado para la red de la clínica | Espera 15 s (vuelve a su red si falla la de la clínica). Revisa el monitor serie |
| La red aparece pero 192.168.4.1 no abre | El teléfono usa datos móviles porque «la red no tiene internet» | Desactiva los datos móviles o elige «Mantener conexión» en el aviso de Android |
| La página dice que falta la app | Solo se subió el firmware | `pio run -t uploadfs` |
| «Buscando al robot…» todo el tiempo | Señal débil o robot reiniciándose | Acércate; revisa la alimentación (ver la última fila) |
| El robot se detiene solo cada cierto tiempo | Señal Wi-Fi débil o el teléfono se bloquea | Mantén la pantalla encendida y cerca; el aviso dice el motivo |
| Iniciar dice «Deja el mango en reposo» | El mango no está en el centro, o el centro está mal | Suelta el mango; si persiste, *Calibrar → Centro del mango* |
| El robot «se arrastra» sin tocar el mango | Centro mal calibrado o zona muerta chica | Calibra el centro o sube la zona muerta |
| El encoder cuenta al revés (negativo al avanzar) | Fases A/B intercambiadas | *Ajustes → Encoders → Invertir encoder* (o intercambia los cables A y B) |
| Una rueda gira al revés | M+/M− invertidos | *Ajustes → Motores → Invertir motor* (o intercambia M+ y M−) |
| El mango va al revés | Potenciómetro montado al revés | *Ajustes → Mango → Invertir dirección* |
| RPM en 0 aunque la rueda gira | Encoder sin alimentación (3.3 V) o cable suelto | Revisa VCC/GND/A/B en *Calibrar → Prueba* |
| RPM o vueltas no coinciden con el conteo a mano | Pulsos por vuelta incorrectos | *Calibrar → Pulsos por vuelta* |
| Movimientos pequeños no mueven el robot | Zona muerta del L298N | Sube *PWM mínimo de arranque* a 60–90 |
| «Rueda bloqueada» sin estar bloqueada | Batería baja o motor duro | Carga la batería; sube *Rueda bloqueada: PWM* o el tiempo |
| «El mango no responde» | Cable del potenciómetro suelto | Revisa la conexión a GPIO 32 |
| «Memoria casi llena» | Muchas sesiones guardadas | Descarga los CSV y borra sesiones antiguas |
| Error de LittleFS en el monitor serie | Memoria sin formatear | El firmware la formatea solo; vuelve a hacer `uploadfs` |
| El ESP32 se reinicia al arrancar los motores | Caída de voltaje | Fuente separada para los motores y GND común |
| «Conectar dispositivo» no aparece o dice que no es compatible | Navegador sin Web Bluetooth (Safari en iPhone/iPad, Firefox) o página en http | Usa Chrome/Edge en Android o computadora con la app en https, o conéctate por Wi-Fi |
| La lista de Bluetooth no muestra el robot | Robot apagado, ya conectado a otro teléfono, o Bluetooth/ubicación desactivados | Enciende el Bluetooth (y en Android la ubicación), desconecta el otro teléfono, reinicia el robot |
| Movimiento dice que no hay sensor | Computadora sin sensores, página en http o permiso negado | Usa un teléfono o tableta con la app en https y acepta el permiso |
| Olvidé el PIN | — | Monitor serie no lo muestra por seguridad: borra la NVS con `pio run -t erase` y vuelve a subir firmware y app (se pierden los ajustes y las sesiones) |

---

## Simulador (probar sin robot)

Para probar la app completa **sin el robot** (en clase, para capacitar terapeutas o al cambiar el código) hay un simulador en `tools/simulator/`. Implementa el mismo protocolo que el firmware (modos, seguridad, sesiones con métricas, calibraciones, ajustes con PIN 1234).

```
python tools/simulator/serve.py        # abre http://localhost:8000
python tools/simulator/serve.py 8080   # otro puerto
```

Ctrl+C lo detiene. En la esquina aparece el panel **Simulador · mango**: mueve el control deslizante para simular el mango, activa *movimiento automático* (flexión y extensión lentas, como un niño), desconecta el mango o bloquea una rueda para ver los paros de seguridad.

> El simulador **no forma parte de la app publicada**: `serve.py` lo agrega solo a la página que envía a tu computadora. La app en Vercel y la del robot siempre manejan robots reales.

---

## Publicar la app en Vercel

La carpeta `app/` es un sitio estático (no necesita compilación) e incluye `vercel.json`.

**Publicada en:** **https://srs-rehab.vercel.app**

Para publicar una nueva versión:

- **CLI:** descomprime `dist/srs-app.zip` (o usa la carpeta `dist/srs-app`) y, dentro de la carpeta, ejecuta `npx vercel deploy --prod`.
- **Desde GitHub:** importa el repositorio en Vercel y pon **Root Directory = `app`**, *Framework preset = Other*, sin comando de build.

Al abrirla por https la app usa Bluetooth y se puede instalar en la pantalla de inicio (funciona sin internet después de la primera visita).

---

## Diseño del mango

El mango es la parte con la que el niño interactúa, así que su diseño es tan importante como el código.

- **Forma:** curva y redondeada, con un **agarre amplio** que no exige fuerza ni precisión.
- **Materiales económicos y fáciles de conseguir:**
  - **PLA** (impresión 3D) para la estructura.
  - **Espuma EVA** para que sea cómodo.
  - **Goma antideslizante** para un mejor agarre.
  - **Tubo de PVC** (25 mm) para los soportes.
  - **Tornillos** (M5) para unir las piezas.
- **Pocas piezas:** ligero, resistente y **fácil de reparar**.
- **Colores alegres** y apariencia amigable para que el robot sea atractivo para los niños.
- En el modo **Movimiento**, el teléfono se sujeta al mango (con una funda o soporte con velcro) para que sus sensores sigan el movimiento del niño.

El objetivo es demostrar que **con materiales sencillos y creatividad** se pueden crear herramientas que unan la robótica con la inclusión.

---

## Firmware original (v1) y sus parámetros

La primera versión del código tenía dos sketches de Arduino. Se conservan aquí como referencia; la versión 2 (`firmware/`) los reemplaza y lleva todos sus valores a **Ajustes**.

| Sketch | Para qué servía | En la versión 2 |
|---|---|---|
| `spikerehab-spark/spikerehab-spark.ino` | **Programa principal.** El robot seguía el mango, leía los encoders y guardaba los datos en `/spike_rehab.csv` cada segundo. | Modo **Mango**, sesiones en `/sessions/*.csv` |
| `motorsspikerehab-spark/motorsspikerehab-spark.ino` | **Prueba de motores.** Movía las dos ruedas a 60 rpm con control proporcional (`KP = 2.0`) para revisar motores y encoders. | *Calibración y prueba* y modo **Velocidad** (PI) |

| Constante (v1) | Valor | Qué hace | Dónde está ahora |
|---|---|---|---|
| `CENTRO_MANGO` | `2048` | Lectura del potenciómetro con el mango en reposo | *Calibrar centro (3 s)* |
| `ZONA_MUERTA` | `180` | Margen alrededor del centro que se ignora (filtra temblores) | *Parámetros → Mango → Zona muerta* |
| `PWM_MAX` | `150` | Velocidad máxima (de 255): robot lento y seguro | *Parámetros → Motores → Velocidad máxima* |
| `INTERVALO` | `1000` ms | Cada cuánto se guardaba una fila del CSV | 200 ms, solo durante una sesión |
| `PULSOS_REV` | `0.0` | Pulsos por vuelta; con 0 solo contaba pulsos y mostraba «Falta calibrar pulsos por revolucion» | *Calibrar → Pulsos por vuelta* (288 por defecto) |

Instalación de la v1 en el Arduino IDE: agregar la URL de placas de Espressif, instalar **esp32 de Espressif** (incluye `LittleFS`), elegir **ESP32 Dev Module**, subir primero la prueba de motores y luego el programa principal, y abrir el Monitor Serie a **115200** para ver `SPIKE REHAB INICIADO`. Para calibrar el centro se imprimía `Serial.println(analogRead(POT_MANGO));` con el mango en reposo.

Formato del CSV original (la v2 conserva estas 7 primeras columnas):

```csv
Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der
1000,0.00,0.00,0.00,0.00,0,0
2000,12.50,12.30,0.21,0.20,60,59
```

| Problema en la v1 | Solución |
|---|---|
| `ERROR: LittleFS no disponible` y el robot no se mueve | Cambiar una vez `LittleFS.begin(false)` por `LittleFS.begin(true)`, subir y regresarlo a `false` (la v2 formatea sola) |
| RPM siempre en 0 | `PULSOS_REV = 0`: calibrarlo |

---

## Próximos pasos

Hechos desde la lista original:

- [x] Una forma fácil de **descargar el CSV** (app por Wi-Fi o Bluetooth, con botón para borrar).
- [x] **Control de RPM** del sketch de prueba llevado al programa principal (modo Velocidad, PI).
- [x] Calibración de pulsos por vuelta desde la app.
- [x] **Estaciones de juego** sobre el tapete: colores, números, sílabas, dibujo libre y manejo libre.
- [x] **Sonidos** de recompensa (en la app) y estrellas por ronda.
- [x] **Giro:** dirección asistida por el terapeuta y modo Movimiento (inclinación lateral del teléfono).

Pendientes:

- [ ] Pruebas con niños del Instituto Nuevo Amanecer y validación con terapeutas (las métricas de sesión ya están listas).
- [ ] Bocina/zumbador y LED RGB en el robot (pines reservados en `Config.h`).
- [ ] Sensor de color TCS34725 para confirmar la llegada en *Colores* (evento `color` reservado en el protocolo).
- [ ] Divisor de voltaje para mostrar la batería (campo `battery` reservado en la telemetría).
- [ ] Segundo eje en el mango para que el niño también gire.

---

## Antecedentes

Este proyecto continúa **SPIKE-Rehab**, un sistema basado en LEGO Education SPIKE Prime y programado con Pybricks/MicroPython. En esa versión, un hub en la muñeca del niño controlaba un carro sobre un tapete con estaciones de actividades (BLE). Se presentó en el taller *Imagina* del Instituto Nuevo Amanecer con una respuesta favorable de los niños y del personal terapéutico.

**Spark-a-SPIKE Rehab** traslada la idea a un **ESP32 con motores TT**, más barato y fácil de replicar, cambia la muñequera por un **mango** y agrega la app de control y registro.

---

## Créditos

- **Instituto Nuevo Amanecer (NAMA):** por abrir sus puertas y por el trabajo diario con las infancias.
- **Equipo original de SPIKE-Rehab:** Universidad de Monterrey (UDEM).
- **Autores de esta versión:** _(agregar nombres)_

## Licencia

_(MIT para el código y CC BY-SA 4.0 para el diseño del mango, entre otros.)_

---

Esta es la información y documentación de cómo se hicieron los códigos de estos robots, y de la app SRS con la que se manejan.
