# Spark-a-SPIKE Rehab · NAMA

Robot de rehabilitación que se maneja con un **mango ergonómico**. Está pensado para las niñas y los niños con **parálisis cerebral** (MACS II y III, de 4 a 18 años) del **Instituto Nuevo Amanecer (NAMA)**, en Nuevo León.

El niño o la niña toma el mango con la mano y lo mueve. El robot avanza o retrocede siguiendo ese movimiento sobre un tapete con estaciones de actividades. Así un ejercicio de terapia se convierte en un juego con una consecuencia que se ve al instante: "yo muevo la mano y el robot se mueve".

**Versión 2 ("Spark")**: ESP32 + mango con potenciómetro + 2 motores TT con encoder, controlado y monitoreado desde la **app SRS** en el teléfono o tableta. No hay que instalar nada:

- **App publicada:** **https://srs-rehab.vercel.app**: se conecta al robot por **Bluetooth**.
- **Sin internet:** el robot crea su propia red Wi-Fi y sirve la misma app en http://192.168.4.1.

Este README tiene **dos partes**: la [Parte 1](#parte-1--readme-original-versión-1) es el README **original** del proyecto (versión 1, dos sketches de Arduino) y la [Parte 2](#parte-2--readme-actual-versión-2-spark-y-app-srs) documenta la **versión actual** (firmware v2 y la app SRS).

---

## Índice

**[Parte 1 — README original (versión 1)](#parte-1--readme-original-versión-1)**

- [¿Por qué este proyecto?](#por-qué-este-proyecto)
- [¿Cómo funciona?](#cómo-funciona)
- [Hardware](#hardware)
- [Conexiones (pinout)](#conexiones-pinout)
- [Firmware](#firmware)
- [Instalación y carga del código](#instalación-y-carga-del-código)
- [Calibración](#calibración)
- [Registro de datos (CSV)](#registro-de-datos-csv)
- [Diseño del mango](#diseño-del-mango)
- [Seguridad](#seguridad)
- [Solución de problemas](#solución-de-problemas)
- [Antecedentes](#antecedentes)
- [Créditos](#créditos)
- [Licencia](#licencia)

**[Parte 2 — README actual (versión 2 «Spark» y app SRS)](#parte-2--readme-actual-versión-2-spark-y-app-srs)**

- [Resumen](#resumen)
- [¿Por qué este proyecto?](#por-qué-este-proyecto-1)
- [¿Cómo funciona?](#cómo-funciona-1)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Hardware](#hardware-1)
- [Conexiones (diagrama)](#conexiones-diagrama)
- [Cargar el firmware y la app](#cargar-el-firmware-y-la-app)
- [Conectarse al robot](#conectarse-al-robot)
- [Guía rápida: cómo usar la app](#guía-rápida-cómo-usar-la-app)
- [Uso de la app](#uso-de-la-app)
- [Pantallas de la app](#pantallas-de-la-app)
- [Calibración](#calibración-1)
- [Parámetros del robot](#parámetros-del-robot)
- [Sesiones y datos (CSV)](#sesiones-y-datos-csv)
- [Seguridad](#seguridad-1)
- [Privacidad](#privacidad)
- [Solución de problemas](#solución-de-problemas-1)
- [Documentación de la app SRS (cómo funciona por dentro)](#documentación-de-la-app-srs-cómo-funciona-por-dentro)
- [Documentación del firmware (cómo funciona el robot)](#documentación-del-firmware-cómo-funciona-el-robot)
- [Firmware original (v1) y sus parámetros](#firmware-original-v1-y-sus-parámetros)
- [Protocolo de comunicación](#protocolo-de-comunicación)
- [Simulador (probar sin robot)](#simulador-probar-sin-robot)
- [Publicar la app en Vercel](#publicar-la-app-en-vercel)
- [Cómo modificar el proyecto](#cómo-modificar-el-proyecto)
- [Diseño del mango](#diseño-del-mango-1)
- [Mejoras respecto a la versión 1](#mejoras-respecto-a-la-versión-1)
- [Antecedentes](#antecedentes-1)
- [Créditos](#créditos-1)
- [Licencia](#licencia-1)

---

## Parte 1 — README original (versión 1)

> Este es el README con el que empezó el repositorio `spark-a-spike-rehab-nama`: un ESP32 con dos sketches de Arduino. Se conserva tal cual como referencia; solo se quitó la lista de pendientes y se completaron los autores y la licencia.

Robot de rehabilitación que se maneja con un **mango ergonómico**. Está pensado para las niñas y los niños con **parálisis cerebral** del **Instituto Nuevo Amanecer (NAMA)**, en Nuevo León.

El niño o la niña toma el mango con la mano y lo mueve. El robot avanza o retrocede siguiendo ese movimiento. Así un ejercicio de terapia se convierte en un juego con una consecuencia que se ve al instante: "yo muevo la mano y el robot se mueve".

### ¿Por qué este proyecto?

- La parálisis cerebral es la primera causa de discapacidad motora en la infancia. En Nuevo León se reportan unos **4.4 casos por cada 1,000 nacimientos**.
- Las terapias convencionales suelen ser repetitivas. Por eso muchos niños pierden la motivación y abandonan el tratamiento.
- Los controles comerciales de movimiento (Joy-Con, controles de realidad virtual) no están hechos para manos con espasticidad, piden un agarre sostenido y cuestan entre $1,500 y $3,000 MXN.

**Spark-a-SPIKE Rehab** busca ser una herramienta **barata, resistente y divertida**. Va dirigida a niñas y niños de **4 a 18 años** en los niveles **II y III** de la escala **MACS** (Manual Ability Classification System), para trabajar la movilidad de la muñeca y la coordinación ojo-mano.

> En la primera versión del proyecto (SPIKE-Rehab, con LEGO SPIKE Prime), la terapeuta que asesoró recomendó cambiar la muñequera por **un mango que el niño simplemente pueda tomar con la mano**. Esta versión implementa justo esa recomendación.

### ¿Cómo funciona?

```
   ┌──────────────┐     señal analógica     ┌──────────┐    PWM + dirección    ┌──────────────┐
   │    MANGO     │ ──────────────────────► │  ESP32   │ ────────────────────► │  Puente H    │
   │ (potenció-   │       GPIO 32           │          │                       │ (driver de   │
   │   metro)     │                         │          │                       │  motores)    │
   └──────────────┘                         │          │                       └──────┬───────┘
                                            │          │                              │
                                            │          │ ◄──── pulsos A/B ─────┐      ▼
                                            │          │                       │  ┌─────────────┐
                                            │ LittleFS │                       └──│ 2 motores TT│
                                            │ (CSV)    │                          │ con encoder │
                                            └──────────┘                          └─────────────┘
```

1. El **mango** tiene un potenciómetro. Al moverlo cambia el voltaje que lee el ESP32 (de 0 a 4095).
2. El valor central (`2048`) es la posición de **reposo**: el robot no se mueve.
3. Si el mango se inclina hacia un lado, el robot **avanza**. Si se inclina hacia el otro, **retrocede**. Mientras más se inclina, más rápido va, hasta un límite seguro.
4. Una **zona muerta** alrededor del centro ignora los temblores y los movimientos pequeños involuntarios.
5. Los **encoders** de las ruedas cuentan cuánto giró cada una. Cada segundo, el ESP32 guarda esos datos en un archivo CSV de su memoria interna. Así el terapeuta puede medir el trabajo de cada sesión.

### Hardware

| Componente | Cantidad | Notas |
|---|---|---|
| ESP32 (DevKit) | 1 | Microcontrolador principal |
| Motor TT con encoder Hall, reductora 1:48 | 2 | 5–12 V (recomendado 6–9 V), 0.25 A nominal, ~155 rpm en la rueda, encoder AB incremental de 3 líneas |
| Puente H para 2 motores (tipo L298N o similar) | 1 | Usa pines ENA/IN1/IN2 y ENB/IN3/IN4 |
| Potenciómetro | 1 | Va dentro del mango; es el sensor de movimiento |
| Batería / fuente 6–9 V | 1 | Para los motores |
| Ruedas y chasis | — | — |
| Mango ergonómico | 1 | Ver [Diseño del mango](#diseño-del-mango) |

#### Conector del motor (PH2.0, 6 pines)

| Pin | Señal | Va a |
|---|---|---|
| 1 | GND del encoder | GND común |
| 2 | Fase A | GPIO del ESP32 |
| 3 | Fase B | GPIO del ESP32 |
| 4 | VCC del encoder | **3.3 V** (ver la nota abajo) |
| 5 | M+ | Salida del puente H |
| 6 | M− | Salida del puente H |

> **Alimenta los encoders con 3.3 V**, no con 5 V. Las fases A/B salen al voltaje de VCC, y los pines del ESP32 **no toleran 5 V**.

### Conexiones (pinout)

| Función | GPIO del ESP32 | Constante en el código |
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

> Los GPIO 34, 35, 36 y 39 del ESP32 son **solo de entrada** y no tienen resistencias pull-up internas. Aquí no hay problema, porque el encoder ya trae su propio circuito pull-up.

**Importante:** el GND del ESP32, el del puente H y el de la batería deben estar **unidos**.

### Firmware

El proyecto tiene dos sketches de Arduino:

| Sketch | Para qué sirve |
|---|---|
| `spikerehab-spark/spikerehab-spark.ino` | **Programa principal.** El robot sigue el mango, lee los encoders y guarda los datos de la sesión en `/spike_rehab.csv`. |
| `motorsspikerehab-spark/motorsspikerehab-spark.ino` | **Prueba de motores.** Mueve las dos ruedas a una velocidad fija (60 rpm) con un control proporcional (`KP = 2.0`). Sirve para revisar que los motores y los encoders estén bien conectados. |

#### Parámetros principales (`spikerehab-spark.ino`)

| Constante | Valor | Qué hace |
|---|---|---|
| `CENTRO_MANGO` | `2048` | Lectura del potenciómetro con el mango en reposo |
| `ZONA_MUERTA` | `180` | Margen alrededor del centro que se ignora (filtra temblores) |
| `PWM_MAX` | `150` | Velocidad máxima (de 255). Mantiene el robot lento y seguro |
| `INTERVALO` | `1000` ms | Cada cuánto se miden los encoders y se guarda una fila en el CSV |
| `PULSOS_REV` | `0.0` | Pulsos por vuelta de rueda. **Hay que calibrarlo** (ver abajo) |

### Instalación y carga del código

1. Instala el [Arduino IDE](https://www.arduino.cc/en/software).
2. En **Archivo → Preferencias → URLs adicionales**, agrega:
   ```
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```
3. En **Herramientas → Placa → Gestor de placas**, instala **esp32 de Espressif**. La librería `LittleFS` ya viene incluida.
4. Selecciona la placa **ESP32 Dev Module** y el puerto COM correcto.
5. Abre primero `motorsspikerehab-spark.ino`, súbelo y comprueba que las dos ruedas giren hacia adelante.
6. Después sube `spikerehab-spark.ino`.
7. Abre el **Monitor Serie a 115200 baudios**. Deberías ver:
   ```
   SPIKE REHAB INICIADO
   ```

### Calibración

#### 1. Centro del mango (`CENTRO_MANGO`)
Con el mango en reposo, lee el valor del potenciómetro, por ejemplo agregando por un momento `Serial.println(analogRead(POT_MANGO));`. Pon ese número en `CENTRO_MANGO`. Si el robot "se arrastra" solo cuando nadie toca el mango, este valor está mal o la `ZONA_MUERTA` es muy chica.

#### 2. Zona muerta (`ZONA_MUERTA`)
- Si al niño le cuesta arrancar el robot, **bájala**.
- Si el robot se mueve con temblores o espasmos pequeños, **súbela**.
- Lo ideal es ajustarla **para cada niño** junto con el terapeuta.

#### 3. Velocidad máxima (`PWM_MAX`)
Empieza bajo (100–150). Súbelo solo si el niño ya controla bien el robot.

#### 4. Pulsos por revolución (`PULSOS_REV`)
Mientras valga `0`, el programa solo cuenta pulsos y muestra `Falta calibrar pulsos por revolucion`. Las RPM y las vueltas quedan en 0.

**Estimación teórica:** 3 líneas × reductora 48 = 144 ciclos por vuelta de la rueda. Como el código cuenta **ambos flancos** (`CHANGE`) de la fase A, serían unos **288 pulsos por vuelta**.

**Para confirmarlo:** marca la rueda, gírala a mano exactamente 10 vueltas, lee los pulsos en el Monitor Serie y divide entre 10.

### Registro de datos (CSV)

Cada segundo se agrega una fila a `/spike_rehab.csv` en la memoria flash del ESP32:

```csv
Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der
1000,0.00,0.00,0.00,0.00,0,0
2000,12.50,12.30,0.21,0.20,60,59
...
```

Con estos datos el terapeuta puede ver **cuánto tiempo** trabajó el niño, **cuántas vueltas** dio el robot y si los movimientos fueron **parejos**. Son métricas objetivas para dar seguimiento a la rehabilitación.

### Diseño del mango

El mango es la parte con la que el niño interactúa, así que su diseño es tan importante como el código.

- **Forma:** curva y redondeada, con un **agarre amplio** que no exige fuerza ni precisión.
- **Materiales económicos y fáciles de conseguir:**
  - **PLA** (impresión 3D) para la estructura.
  - **Espuma EVA** para que sea cómodo.
  - **Goma antideslizante** para un mejor agarre.
  - **Tubo de PVC** para los soportes.
  - **Tornillos** para unir las piezas.
- **Pocas piezas:** ligero, resistente y **fácil de reparar**.
- **Colores alegres** y apariencia amigable para que el robot sea atractivo para los niños.

El objetivo es demostrar que **con materiales sencillos y creatividad** se pueden crear herramientas que unan la robótica con la inclusión.

### Seguridad

- **Velocidad limitada** con `PWM_MAX` para que el robot nunca vaya rápido.
- **Zona muerta** para que el robot no reaccione a temblores o espasmos.
- **Motores apagados al arrancar**, y también si falla la memoria (LittleFS).
- Las piezas impresas en 3D deben **lijarse** para quitar bordes filosos.
- El robot debe usarse **siempre con supervisión** de un terapeuta o un adulto.

### Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| El Monitor Serie dice `ERROR: LittleFS no disponible` y el robot no se mueve | La memoria flash nunca se formateó | Cambia una vez `LittleFS.begin(false)` por `LittleFS.begin(true)`, sube el código y luego regrésalo a `false` |
| El robot se mueve solo | `CENTRO_MANGO` mal calibrado | Ver [Calibración](#calibración) |
| Una rueda gira al revés | Cables M+/M− invertidos | Intercambia M+ y M− de ese motor |
| Los pulsos cuentan negativo al avanzar | Fases A/B invertidas | Intercambia A y B de ese encoder |
| RPM siempre en 0 | `PULSOS_REV = 0` | Calibra `PULSOS_REV` |
| El ESP32 se reinicia al arrancar los motores | Caída de voltaje | Usa una fuente separada para los motores y une los GND |

### Antecedentes

Este proyecto continúa **SPIKE-Rehab**, un sistema de asistencia robótica basado en LEGO Education SPIKE Prime y programado con Pybricks/MicroPython. En esa versión, un hub en la muñeca del niño controlaba un carro sobre un tapete con estaciones de actividades. El prototipo se presentó en el taller *Imagina* del Instituto Nuevo Amanecer y tuvo una respuesta favorable de los niños y del personal terapéutico.

**Spark-a-SPIKE Rehab** traslada la idea a un **ESP32 con motores TT**, que es más barato y fácil de replicar, y cambia la muñequera por un **mango**, como recomendó la terapeuta consultada.

### Créditos

- **Instituto Nuevo Amanecer (NAMA):** por abrir sus puertas y por el trabajo diario con las infancias.
- **Equipo original de SPIKE-Rehab:** Universidad de Monterrey (UDEM).
- **Autores de esta versión:** equipo de Spark-a-SPIKE Rehab (todas las contribuciones quedan registradas en el historial del repositorio de GitHub).

### Licencia

- **Código** (firmware, app y simulador): licencia **MIT**.
- **Diseño del mango** y documentación: licencia **CC BY-SA 4.0** (Creative Commons Atribución-CompartirIgual).

Esta es información y documentación de como se hicieron los códigos para estos robots lo cual también hay una app para manejarlo que ya documente also .

---

## Parte 2 — README actual (versión 2 «Spark» y app SRS)

> Versión actual: firmware v2 en `firmware/`, app SRS en `app/` y simulador para pruebas en `tools/simulator/`.

### Resumen

| | |
|---|---|
| **App publicada** | https://srs-rehab.vercel.app (Bluetooth) |
| **App sin internet** | Red Wi-Fi `SpikeRehab-XXXX` → http://192.168.4.1 |
| **Versión de la app** | 2.9.2 (`app/sw.js`, `CACHE = 'srs-v2.9.2'`) |
| **Versión del firmware** | 2.0.0 (`firmware/src/Config.h`, `FIRMWARE_VERSION`) |
| **Placa** | ESP32 DevKit (ESP32-WROOM-32), Arduino core 3.x |
| **Idiomas** | Español (México) por defecto, inglés |
| **Navegadores** | Chrome o Edge (Android, Windows, Mac, Chromebook) por Bluetooth; cualquier navegador por Wi-Fi |

El sistema tiene **tres piezas**:

1. **El robot** (`firmware/`): un ESP32 lee el mango, mueve los dos motores, mide las ruedas con los encoders, aplica las reglas de seguridad y guarda las sesiones en su memoria.
2. **La app SRS** (`app/`): una página web que el terapeuta abre en el teléfono o la tableta para conectar, manejar, elegir actividades, registrar sesiones y ajustar el robot. Es la misma app en Vercel y dentro del robot.
3. **El simulador** (`tools/simulator/`): solo para desarrollo y capacitación; imita al robot en la computadora. No forma parte de la app publicada.

### ¿Por qué este proyecto?

- La parálisis cerebral es la primera causa de discapacidad motora en la infancia. En Nuevo León se reportan unos **4.4 casos por cada 1,000 nacimientos**.
- Las terapias convencionales suelen ser repetitivas. Por eso muchos niños pierden la motivación y abandonan el tratamiento.
- Los controles comerciales de movimiento (Joy-Con, controles de realidad virtual) no están hechos para manos con espasticidad, piden un agarre sostenido y cuestan entre $1,500 y $3,000 MXN.

**Spark-a-SPIKE Rehab** busca ser una herramienta **barata, resistente y divertida**. Va dirigida a niñas y niños de **4 a 18 años** en los niveles **II y III** de la escala **MACS** (Manual Ability Classification System), para trabajar la movilidad de la muñeca y la coordinación ojo-mano.

> En la primera versión (SPIKE-Rehab, con LEGO SPIKE Prime), la terapeuta recomendó cambiar la muñequera por **un mango que el niño simplemente pueda tomar**, agregar **sonido y luz** como retroalimentación y actividades con **colores, números y letras** alineadas con el salón de clases. Esta versión implementa esas recomendaciones.

### ¿Cómo funciona?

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

#### Modos

| Modo | Quién maneja | Para qué |
|---|---|---|
| **Reposo** | — | Motores apagados. Es el modo al encender y después de ALTO. |
| **Mango** | El niño | Modo principal. Dirección: *solo recto* (por defecto) o *asistida* (el terapeuta gira desde la app mientras el niño controla la velocidad). |
| **Movimiento** (solo en la app) | El niño | El teléfono va sujeto al mango: sus sensores de inclinación mueven y giran el robot. Para el robot es modo *Joystick* controlado por la app. |
| **Joystick** | El terapeuta | Joystick virtual grande o flechas, con mezcla diferencial. |
| **Velocidad** | — | Lazo cerrado: RPM objetivo por rueda, o una sola con corrección para ir en línea recta. |
| **Prueba** | — | Cada motor por separado, conteo de pulsos en vivo y calibraciones. |

#### Actividades (estaciones del tapete)

| Actividad | Velocidad (de `pwm_max`) | Qué hace la app |
|---|---|---|
| Manejo libre | 80 % | Animación del robot que sigue al mango, tiempo, distancia, ánimos |
| Dibujo libre (plumón en el robot) | 20 % | Igual, lo más lento posible: precisión |
| Números 0–9 | 40 % | Grupos A (0–3), B (4–7), C (8–9). Muestra el número grande con puntos, lo anuncia con N pitidos y voz, repite cada 5 s. «¡Llegó!» → celebración y otro número |
| Colores (rojo, azul, verde, amarillo) | 60 % → 30 % cerca | Muestra y dice el color (con **forma** para daltonismo: ● ■ ▲ ★). «Cerca» baja la velocidad |
| Letras y sílabas | 40 % | Lista configurable (español, alineada con el salón) |

Cada llegada vale una **estrella**; 5 estrellas completan una **ronda** con una celebración más grande. La pantalla de Actividades muestra las estrellas del día por actividad (se guardan solo en el dispositivo, sin datos del paciente).

Toda la retroalimentación es **positiva**: sonidos alegres, confeti y mensajes de ánimo. No hay sonidos de "error" ni castigos. Todos los porcentajes se cambian en **Ajustes**.

### Estructura del repositorio

```
app/                      App SRS (HTML + CSS + JS sin compilación, ~95 KB comprimida). Ver «Documentación de la app»
  index.html              Todas las pantallas (se muestran/ocultan por la ruta #drive, #settings…)
  css/                    themes.css (8 temas), app.css (diseño general) y un CSS por pantalla (drive, activities, sessions, settings)
  js/                     main.js, conn.js (Wi-Fi / Bluetooth), theme.js, icons.js, i18n.js (ES/EN),
                          audio.js, chart.js, ui.js, screens/*.js (una por pantalla)
  manifest.json, sw.js    PWA (instalable y sin conexión cuando se sirve por https)
  vercel.json             Configuración para publicar en Vercel
dist/srs-app/, .zip       Copia de la app (carpeta y zip) para publicarla a mano en otro hosting
tools/simulator/          Simulador del robot (serve.py, inject.js, sim.js); no se publica
firmware/                 Proyecto PlatformIO (también abre en Arduino IDE: firmware.ino)
  platformio.ini
  src/                    main.cpp + módulos
  data/www/               La app comprimida (.gz) que se sube a LittleFS
  tools/build_data.py     Copia y comprime app/ → data/www (automático en uploadfs)
PROTOCOL.md               Referencia de mensajes (WebSocket, Bluetooth LE) y API HTTP
```

Los módulos del firmware se explican en [Documentación del firmware](#documentación-del-firmware-cómo-funciona-el-robot).

### Hardware

| Componente | Cantidad | Notas |
|---|---|---|
| ESP32 DevKit (ESP32-WROOM-32) | 1 | Microcontrolador |
| Motor TT con encoder Hall, reductora 1:48, eje metálico | 2 | 5–12 V (recomendado 6–9 V), 0.25 A nominal / 0.6 A bloqueado, ~155 rpm en la rueda, encoder AB de 3 líneas |
| Puente H doble (L298N o similar) | 1 | ENA/IN1/IN2 y ENB/IN3/IN4 |
| Potenciómetro (270°, 10 kΩ) | 1 | Dentro del mango |
| Resistencia 100 kΩ | 1 | *Recomendada*: de GPIO 32 a GND, para detectar el mango desconectado |
| Batería / fuente 6–9 V | 1 | Para los motores |
| Ruedas (65 mm) y chasis | — | |
| Mango ergonómico | 1 | Es el sensor de movimiento; ver [Diseño del mango](#diseño-del-mango-1) |

#### Conector del motor (PH2.0, 6 pines)

| Pin | Señal | Va a |
|---|---|---|
| 1 | GND del encoder | GND común |
| 2 | Fase A | GPIO del ESP32 |
| 3 | Fase B | GPIO del ESP32 |
| 4 | VCC del encoder | **3.3 V** |
| 5 | M+ | Salida del puente H |
| 6 | M− | Salida del puente H |

> **Alimenta los encoders con 3.3 V**, no con 5 V: las fases A/B salen al voltaje de VCC y los pines del ESP32 **no toleran 5 V**.

### Conexiones (diagrama)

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

### Cargar el firmware y la app

Se cargan **dos cosas**: el firmware (programa) y el sistema de archivos (la app web, en LittleFS).

#### Opción A: PlatformIO (recomendada)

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

#### Opción B: Arduino IDE 2

1. En **Archivo → Preferencias → URLs adicionales** agrega `https://espressif.github.io/arduino-esp32/package_esp32_index.json`, e instala **esp32 de Espressif, versión 3.x**.
2. Instala las librerías **ArduinoJson** (Benoît Blanchon, v7), **Async TCP** y **ESP Async WebServer** (ambas del autor *ESP32Async*) y **NimBLE-Arduino** (h2zero, v2).
3. Abre `firmware/firmware.ino` (la carpeta debe llamarse `firmware`; el IDE compila también `src/`). Placa **ESP32 Dev Module**, esquema de particiones **Huge APP (3MB No OTA/1MB SPIFFS)** (Wi-Fi + Bluetooth no caben en el esquema por defecto). Sube.
4. Para la app instala el plugin [arduino-littlefs-upload](https://github.com/earlephilhower/arduino-littlefs-upload), ejecuta antes `python firmware/tools/build_data.py` y luego **Ctrl+Shift+P → Upload LittleFS to Pico/ESP8266/ESP32**.

Si solo se sube el firmware, al abrir la dirección del robot aparece una página que recuerda subir la app.

### Conectarse al robot

Hay dos formas. Las dos usan el mismo protocolo y las mismas reglas de seguridad.

#### A) Bluetooth (app publicada en https, por ejemplo en Vercel)

1. Enciende el robot y espera ~5 s.
2. En el teléfono o tableta abre la app publicada: **https://srs-rehab.vercel.app**. Usa **Chrome o Edge** en Android, Windows, Mac o Chromebook.
3. Pulsa **Conectar dispositivo** y elige **SpikeRehab-XXXX** en la lista. La app vuelve a conectarse sola si se pierde la señal.
4. Elige un modo y presiona **Iniciar**. **ALTO** está siempre visible.

> iPhone/iPad (Safari) no permite Bluetooth desde páginas web: en esos equipos usa la opción B (Wi-Fi).
> Una página https no puede abrir conexiones `ws://` al robot, por eso la app publicada usa Bluetooth.

#### B) Wi-Fi del robot (sin internet)

1. Conéctate a la red **`SpikeRehab-XXXX`** (las 4 letras salen de la MAC del robot), contraseña **`rehab1234`**.
2. Abre **http://192.168.4.1** (o http://spikerehab.local). El robot sirve la app.
3. Elige un modo y presiona **Iniciar**.

> El modo **Movimiento** (sensores del teléfono) solo funciona en la app publicada (https), porque los navegadores bloquean los sensores en páginas http.

**Red de la clínica (opcional):** en *Ajustes → Red* elige «Unirse a la red de la clínica», escribe nombre y contraseña y reinicia. El robot se anuncia como `spikerehab.local`. Si no logra conectarse en **15 s**, vuelve a crear su propia red `SpikeRehab-XXXX`.

**Varios dispositivos:** el primero en conectarse controla el robot; los demás ven la telemetría en modo «solo vista» y pueden pulsar **Tomar control** (los motores se desactivan al cambiar de control).

**Instalar como app (PWA):** el navegador solo permite instalar apps y usarlas sin conexión cuando se sirven por **https** o **localhost**. En `http://192.168.4.1` la app funciona igual (la sirve el robot y no necesita internet) y se puede agregar a la pantalla de inicio como acceso directo.

### Guía rápida: cómo usar la app

**Antes de la sesión (una sola vez por equipo)**

1. Abre **https://srs-rehab.vercel.app** en Chrome (Android, Windows, Mac o Chromebook). En el menú del navegador elige **Instalar app / Agregar a pantalla de inicio**: queda como una app más y funciona sin internet.
2. En **Ajustes → Apariencia** elige un tema y en **Sonido y voz** activa o silencia sonidos y voz. Deja **Mantener la pantalla encendida** activado.
3. En **Ajustes → Calibración y prueba** calibra el **centro del mango** (3 s, sin tocarlo) y prueba los motores.

**Cada sesión**

1. **Enciende el robot** y espera 5 s.
2. **Conecta:** la app abre en **Manejar**; pulsa **Conectar dispositivo** (barra de arriba) y elige **SpikeRehab-XXXX**. El punto verde arriba indica que está conectado. (Sin Bluetooth: conéctate al Wi-Fi `SpikeRehab-XXXX` y abre http://192.168.4.1.)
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

### Uso de la app

| Pantalla | Qué hay |
|---|---|
| **Manejar** | Selector de modo (Reposo, Mango, Movimiento, Joystick, Velocidad), actividad/límite de velocidad, dirección del mango en vivo, joystick o flechas, dirección asistida, RPM objetivo, RPM/PWM/vueltas por rueda, distancia |
| **Actividades** | Aviso de si el robot está listo, estrellas del día, las 5 estaciones agrupadas (*Movimiento libre* y *Aprender jugando*) y pantallas grandes para el niño con estrellas por ronda, sonidos y voz opcional |
| **Sesiones** | Código de paciente, notas, inicio/fin, métricas en vivo, resumen, historial con gráfica, descarga CSV, borrar |
| **Ajustes** | *Conexión* (Bluetooth / Wi-Fi), *Calibración y prueba*, *Apariencia* (temas), *Sonido y voz*, idioma, y **Parámetros del robot** (protegidos con PIN, por defecto **1234**): zona muerta, suavizado, velocidad máxima, rampa, Kp/Ki, pulsos por vuelta, diámetro, ángulo del mango, inversiones, velocidades de actividades, sílabas, Wi-Fi, PIN, reinicio y restablecer de fábrica |

**Conectar dispositivo:** mientras no haya robot conectado, arriba de cada pantalla aparece una barra con el botón **Conectar dispositivo**, que abre directamente la lista de Bluetooth (o, sin Bluetooth, la pantalla de Conexión con los pasos de Wi-Fi).

**Tarjeta Mango** (en *Manejar*): un **dial** que se mueve como la palanca real (reposo arriba, adelante a la derecha). La aguja es la posición del mango, la franja gris la zona muerta, la franja clara el **rango alcanzado** y el arco de color la velocidad que se manda a las ruedas. Al lado: aviso de si se puede **Iniciar** («En reposo: listo para Iniciar» / «Suelta el mango para poder iniciar»), rango alcanzado en grados, **movimientos**, **tiempo activo**, lectura del potenciómetro y botones *Reiniciar* y *Calibrar centro*.

En los modos Joystick, Velocidad, Movimiento y Reposo la tarjeta del mango indica **«Solo medición»**: sigue midiendo el rango y los movimientos, pero el mango no mueve el robot. La tarjeta **Recorrido** muestra la velocidad real del robot en cm/s (calculada con las RPM y el diámetro de la rueda), hacia dónde va, la distancia, el tiempo en marcha y una gráfica de los últimos 30 s.

**Modo Movimiento:** sujeta el teléfono al mango (o que el niño lo sostenga). Pulsa *Activar sensores*: la posición actual queda como reposo. Inclinar hacia adelante/atrás mueve el robot e inclinar a los lados lo hace girar (se puede desactivar el giro). Tiene zona muerta de 5°, suavizado contra tirones y, si el sensor deja de enviar datos, el robot se detiene.

**Temas** (*Ajustes → Apariencia*): Automático (sigue el modo claro/oscuro del teléfono), Neutro, Arena, Salvia, Niebla, Noche, **Naranja y negro** y Alto contraste. Por defecto: **Naranja y negro**. Se guardan en el dispositivo. El botón ALTO es rojo en todos los temas.

**Sonido y voz** (*Ajustes → Sonido y voz*): silenciar sonidos, silenciar voz, vibración y *mantener la pantalla encendida* (recomendado: evita que el robot se detenga porque el teléfono se bloqueó).

Idioma: español (México) por defecto, inglés en *Ajustes*. Botones de al menos 56 px, alto contraste, colores aptos para daltonismo y el estado nunca se indica solo con color.

### Pantallas de la app

Al abrir la app siempre empieza en **Manejar**. Tiene **4 pestañas** abajo (Manejar, Actividades, Sesiones, Ajustes); en computadora la barra flota centrada. Las pantallas **Conexión** y **Calibración** se abren desde Ajustes.

#### Barra superior (siempre visible)

| Elemento | Qué hace |
|---|---|
| **Logotipo SRS** | Un dial (el rango de 270° del mango con su aguja) junto a la palabra **SRS**; en computadora agrega «SPIKE-Rehab Spark». Toma el color de acento del tema. Al tocarlo vuelve a Manejar. |
| Indicador de conexión | Punto verde «Conectado», ámbar «Conectando…» o gris «Sin robot». En computadora también muestra el modo y si está activo. Al tocarlo abre *Conexión*. |
| **Iniciar** | Activa los motores en el modo elegido. En modo Mango solo funciona con el mango en reposo. Cuando ya está activo dice «Activo». |
| **ALTO** | Rojo en todos los temas. Detiene los motores al instante desde cualquier pantalla y deja el robot en Reposo. |

**Conectar dispositivo:** mientras no haya robot conectado aparece arriba una barra con el texto «Ningún robot conectado» y el botón grande **Conectar dispositivo**. Con Bluetooth abre directamente la lista de robots cercanos; sin Bluetooth (por ejemplo en iPhone) lleva a *Conexión* con los pasos para usar el Wi-Fi del robot. Mientras busca muestra «Buscando al robot…».

#### Manejar

1. **Actividad / límite de velocidad:** el porcentaje de `pwm_max` que se permite (Manejo libre 80 %, Dibujo 20 %, etc.).
2. **Modo de manejo:** Reposo, Mango, Movimiento, Joystick y Velocidad. En Reposo y Mango aparece solo una línea de ayuda; los demás modos muestran sus controles:
   - **Mango:** con dirección *asistida* aparecen botones para girar mientras el niño avanza.
   - **Movimiento:** *Activar sensores*, *Recentrar*, rango de inclinación y giro on/off.
   - **Joystick:** joystick grande (al soltar el robot se detiene) o **Usar flechas**.
   - **Velocidad:** RPM objetivo con deslizador, *Ruedas iguales* (corrige para ir en línea recta) o RPM izquierda/derecha por separado, y *Velocidad 0*.
3. **Mango en vivo:**
   - Un **dial** que se mueve como la palanca real: reposo arriba, adelante a la derecha y atrás a la izquierda. La aguja es la posición, la franja gris la zona de reposo (zona muerta), la franja clara el rango alcanzado y el arco de color la velocidad que se manda a las ruedas.
   - Una etiqueta con la dirección (por ejemplo «Adelante 30 %») y una línea de estado: «El niño está manejando», «En reposo: listo para Iniciar» o «Suelta el mango para poder iniciar».
   - **Rango alcanzado** (grados), **Movimientos** (cada salida de la zona de reposo) y **Tiempo activo**.
   - Botones *Reiniciar* (borra esas cifras) y *Calibrar centro*, y la lectura del potenciómetro (0–4095).
   - En los modos que no usan el mango la tarjeta dice **«Solo medición»**: el dial se atenúa, se oculta el arco de velocidad y se explica que el mango no mueve el robot (pero se sigue midiendo).
4. **Ruedas:** RPM, dirección (Adelante / Atrás / Detenida), PWM y vueltas de cada rueda, y la distancia total.
5. **Recorrido:** velocidad real del robot en **cm/s** (RPM promedio × π × diámetro de la rueda ÷ 60), hacia dónde va (Adelante, Atrás, Girando, Detenido), **distancia**, **tiempo en marcha** y una gráfica de la velocidad de los últimos 30 s.

#### Actividades

- Arriba, un aviso dice si el robot está **listo** (conectado y con el mango en reposo) y cuántas **estrellas** se ganaron hoy.
- Las 5 estaciones están en dos grupos: **Movimiento libre** (Manejo libre, Dibujo libre) y **Aprender jugando** (Números, Colores, Sílabas). Cada tarjeta muestra su velocidad y las estrellas del día.
- Al elegir una, la app pone el robot en modo **Mango** con la velocidad de esa actividad y abre una **pantalla grande para el niño**: el número, color (con forma) o sílaba en grande, voz opcional, **Repetir**, **Otro**, **¡Llegó!** y, en Colores, **Cerca: más despacio**.
- Cada llegada da una estrella; 5 estrellas completan una ronda con una celebración más grande. Sonido y voz se pueden silenciar desde la misma pantalla.

#### Sesiones

- **Nueva sesión:** código del paciente (letras, números o guion, máx. 16; nunca el nombre), notas y **Comenzar sesión**.
- **Sesión en curso:** tiempo, tiempo activo, rango de movimiento, repeticiones, movimientos y distancia en vivo; **Terminar sesión** muestra el resumen.
- **Historial:** todas las sesiones guardadas en el robot con su resumen, espacio libre, **Ver** (gráfica de la posición del mango y las RPM, con leyenda para mostrar u ocultar cada línea), **Descargar CSV** y **Borrar**. Si no hay sesiones aparece «Aquí se verán los registros guardados.»

#### Ajustes

| Grupo | Opciones |
|---|---|
| **Robot** | *Conexión* (Bluetooth o Wi-Fi, señal, firmware, dispositivos conectados, quién controla) y *Calibración y prueba* (centro del mango, pulsos por vuelta, prueba de motores) |
| **Este dispositivo** | *Apariencia* (8 temas), *Sonido y voz*, *Vibración* (Android), *Mantener la pantalla encendida* e idioma. Solo afectan a este teléfono o tableta. |
| **Avanzado** | **Parámetros del robot**, protegidos con PIN (por defecto **1234**): mango, motores, encoders, velocidad, seguridad, actividades, sesiones y red. Ver [Parámetros del robot](#parámetros-del-robot). También *Reiniciar robot* y *Restablecer de fábrica*. |

**Temas:** **Naranja y negro** (el tema por defecto), Automático (sigue el modo claro/oscuro del sistema), Neutro, Arena, Salvia, Niebla, Noche y Alto contraste. La elección se guarda en el dispositivo.

**Accesibilidad:** botones de al menos 56 px, alto contraste, colores aptos para daltonismo (los colores siempre llevan forma) y el estado nunca se indica solo con color. Sin emojis: íconos de línea en SVG.

### Calibración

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

### Parámetros del robot

Se cambian en **Ajustes → Parámetros del robot** (PIN). Se guardan en la memoria NVS del ESP32 y no se pierden al apagarlo. *Restablecer de fábrica* vuelve a estos valores (las sesiones se conservan).

| Grupo | Parámetro (clave) | Por defecto | Qué hace |
|---|---|---|---|
| Mango | Centro (`handle_center`) | 2048 | Lectura en reposo (se calibra) |
| | Zona muerta (`dead_zone`) | 180 | ± lecturas ignoradas alrededor del centro (temblores) |
| | Suavizado α (`alpha`) | 0.15 | Más bajo = más suave |
| | Invertir mango (`invert_handle`) | no | Cambia adelante ↔ atrás |
| | Ángulo del potenciómetro (`handle_angle_deg`) | 270° | Para convertir la lectura a grados |
| Motores | Velocidad máxima (`pwm_max`) | 150 / 255 | Tope que ningún modo supera |
| | PWM mínimo de arranque (`pwm_start`) | 0 | Compensa la zona muerta del L298N (60–90 suele bastar) |
| | Rampa (`ramp_rate`) | 400 PWM/s | Arranques y frenados suaves |
| | Invertir motor izq./der. | no | Si una rueda gira al revés |
| | Dirección (`steering`) | solo recto | o *asistida* (el terapeuta gira) |
| | Fuerza del giro (`turn_gain`) | 0.5 | Cuánto gira la dirección asistida |
| Encoders | Pulsos por vuelta (`counts_per_rev`) | 288 | Se calibra girando 10 vueltas |
| | Diámetro de rueda (`wheel_diameter_mm`) | 65 mm | Para distancia y cm/s |
| | Invertir encoder izq./der. | no | Si cuenta negativo al avanzar |
| Velocidad (PI) | `kp` / `ki` / `kff` | 2 / 1 / 1.2 | Control de RPM en modo Velocidad |
| | RPM máxima (`rpm_max`) | 120 | Tope del modo Velocidad |
| | Corrección recta (`straight_gain`) | 0.5 | Iguala las dos ruedas |
| Seguridad | Tiempo sin señal (`timeout_ms`) | 1000 ms | Nunca más de 1 s |
| | Rueda bloqueada (`stall_pct`, `stall_ms`) | 60 %, 1500 ms | Potencia alta sin giro durante ese tiempo ⇒ paro |
| Actividades | Manejo libre / Dibujo / Números / Colores / Colores cerca / Sílabas | 80 / 20 / 40 / 60 / 30 / 40 % | Velocidad de cada estación (% de `pwm_max`) |
| | Repetir cada (`repeat_s`) | 5 s | Cada cuánto se vuelve a anunciar |
| | Sílabas (`words`) | MA, ME, MI… | Lista separada por comas |
| Sesiones | Periodo de registro (`log_period_ms`) | 200 ms | Una fila del CSV |
| | Escritura (`flush_period_s`) | 5 s | Cada cuánto se escribe a la memoria |
| | Tamaño máximo (`max_file_kb`) | 512 KB | Por archivo |
| | Umbral de repetición (`rep_threshold`) | 0.15 | Posición para contar una repetición |
| Red | Nombre, modo Wi-Fi, red de la clínica, contraseña del robot (`rehab1234`), PIN (`1234`) | — | Los cambios de Wi-Fi se aplican al reiniciar |

Las contraseñas y el PIN se pueden cambiar pero **nunca se muestran** (la app solo ve si están configurados). Cambia el PIN y la contraseña del robot antes de usarlo en la clínica.

### Sesiones y datos (CSV)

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

### Seguridad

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

### Privacidad

- Las sesiones se identifican con un **código** (por ejemplo `P-001`), **nunca con el nombre** del paciente. El robot limpia el código a letras, números, `_` y `-` (máx. 16).
- Los CSV y resúmenes se guardan **solo en el robot** (LittleFS). La app publicada no tiene servidor ni base de datos: Vercel solo entrega los archivos de la app, y la comunicación con el robot va directo por Bluetooth o Wi-Fi.
- En el teléfono solo se guardan preferencias (tema, idioma, sonido, voz, vibración, pantalla encendida, transporte, ajustes del modo Movimiento, grupo de números y estrellas del día).
- Los ajustes del robot están protegidos con PIN; contraseñas y PIN nunca se envían a la app.
- Al descargar un CSV, guárdalo en un lugar seguro de la clínica y bórralo del robot cuando ya no se necesite.

### Solución de problemas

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

### Documentación de la app SRS (cómo funciona por dentro)

La app SRS es una **aplicación web progresiva (PWA)** hecha con HTML, CSS y JavaScript **sin frameworks ni compilación**. La misma carpeta `app/` se publica en Vercel (https) y también se graba en el robot (LittleFS) para usarla sin internet.

#### Arquitectura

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
| `js/theme.js`, `css/themes.css` | 8 temas con variables CSS (`html[data-theme]`); el tema por defecto es «Naranja y negro» (`ember`). «Automático» sigue el modo claro/oscuro del sistema. |
| `js/audio.js` | Sonidos generados con Web Audio (sin archivos) y voz con la síntesis del navegador; se pueden silenciar. |
| `js/i18n.js` | Textos en español (México) e inglés. |
| `js/icons.js` | Íconos de línea en SVG (la app no usa emojis). |
| `icon.svg`, `icons/` | Ícono de la app instalada: «SRS» grande en blanco sobre negro con el dial del mango en naranja. PNG de 180, 192 y 512 px (también adaptable, *maskable*). |
| `favicon.svg`, `favicon.ico` | Ícono pequeño (pestaña del navegador y Vercel): «SRS» en negro sobre naranja, legible desde 16 px. |
| `sw.js`, `manifest.json` | Service worker «red primero, caché de respaldo»: la app abre sin internet después de la primera visita. Instalable como app. |

#### Cómo se comunica con el robot

1. **Conectar.** Por Bluetooth la app pide el dispositivo (`requestDevice`, filtro por el servicio o el nombre `SpikeRehab`), se suscribe a las notificaciones y escribe en la característica RX. Por Wi-Fi abre un WebSocket. El primero en conectarse controla el robot.
2. **Mensajes.** Todo es JSON de una línea (`{"type":"mode","value":"handle"}`). Por Bluetooth cada mensaje termina en `\n` y se divide en paquetes de 180 bytes (o 20 si el teléfono no admite más). La referencia completa está en [`PROTOCOL.md`](PROTOCOL.md).
3. **Telemetría.** El robot envía 10 veces por segundo el modo, si está activo, la lectura del mango, RPM/PWM/vueltas de cada rueda y la distancia. Todas las pantallas se actualizan con ella.
4. **Seguridad.** La app manda un `ping` cada 200 ms; si el robot no recibe nada en 1 s se detiene. **ALTO** se envía antes que cualquier otro mensaje pendiente.
5. **Archivos por Bluetooth.** Como Bluetooth no tiene HTTP, la lista de sesiones y los CSV se piden con mensajes (`list_sessions`, `read_file`) en bloques de 768 bytes.

#### Modo Movimiento (sensores del teléfono)

- Usa `deviceorientation` (inclinación del teléfono). Los navegadores solo lo permiten en **https**, y en iPhone pide permiso.
- Al activar, la posición actual queda como **reposo**. La inclinación adelante/atrás (β) da la velocidad y la lateral (γ) el giro (desactivable).
- **Zona muerta de 5°**, **rango ajustable** (inclinación para velocidad máxima) y **suavizado** exponencial (0.3) contra tirones.
- Envía `drive` 10 veces por segundo. Si el sensor deja de dar datos 400 ms, manda cero; si la app deja de mandar, el robot pone el joystick en cero a los 500 ms y la regla de 1 s sigue vigente.

#### Qué se guarda en el teléfono

Solo preferencias, nunca datos de pacientes: tema, idioma, sonido, voz, vibración, pantalla encendida, transporte (Bluetooth/Wi-Fi), ajustes del modo Movimiento, grupo de números y las estrellas del día. Las sesiones y sus CSV se guardan **en el robot**.

#### Probar y modificar la app

- Para probarla sin robot: `python tools/simulator/serve.py` (ver [Simulador](#simulador-probar-sin-robot)).
- Para probarla con un robot real por Bluetooth: `cd app` y `python -m http.server 8000`, luego abre http://localhost:8000 en Chrome (Bluetooth funciona en `localhost`).
- Después de cambiar la app: `python firmware/tools/build_data.py` (copia comprimida para el robot) y vuelve a publicarla en Vercel.

### Documentación del firmware (cómo funciona el robot)

El firmware está en `firmware/src` (PlatformIO; `firmware.ino` permite abrirlo en el Arduino IDE). Todo lo que se ajusta está en `Settings` (NVS); en `Config.h` solo quedan pines y límites fijos.

#### Módulos

| Archivo | Función |
|---|---|
| `main.cpp` | `setup()` y `loop()`: inicia todo y llama a cada módulo en su periodo |
| `Config.h` | Pines, versión, tiempos y constantes fijas |
| `Settings` | Todos los parámetros ajustables, guardados en NVS (sobreviven reinicios) |
| `HandleInput` | Lee el mango (8 lecturas promediadas), centro, zona muerta, suavizado, inversión, calibración de 3 s y detección de mango desconectado |
| `MotorController` | PWM con signo por lado (1 kHz, 8 bits), rampa suave, tope `pwm_max`, compensación de zona muerta |
| `EncoderReader` | Interrupciones (en IRAM) en ambos flancos de la fase A, lecturas atómicas, RPM, vueltas, distancia |
| `SpeedPID` | Velocidad en lazo cerrado (anticipación + PI), objetivos con signo, corrección para ir recto |
| `Safety` | Tiempo sin señal y rueda bloqueada |
| `SessionLogger` | CSV por sesión en LittleFS, búfer de 6 KB en RAM, resumen JSON y métricas clínicas |
| `Comms` | Wi-Fi (red propia o de la clínica con respaldo), mDNS `spikerehab.local`, servidor HTTP, WebSocket; reparte los mensajes entre Wi-Fi y Bluetooth |
| `BleLink` | Bluetooth LE (NimBLE, servicio Nordic UART): una app a la vez, mismos mensajes JSON |
| `Robot` | Modos, comandos, control único, paros de seguridad y telemetría |

#### Ciclo de control

| Tarea | Periodo |
|---|---|
| Lectura del mango + rampa de motores | 20 ms (50 Hz) |
| Muestreo de RPM + control PI | 100 ms (10 Hz) |
| Telemetría a la app | 100 ms (10 Hz) |
| Fila del CSV (durante una sesión) | 200 ms |
| Escritura del CSV a la memoria | cada 5 s |
| Un comando de joystick caduca | 500 ms |
| Sin señal de la app ⇒ paro | 1 s |

#### Memoria del ESP32

- Esquema de particiones `huge_app.csv`: 3 MB para el programa (Wi-Fi + Bluetooth no caben en el de 1.2 MB) y ~900 KB de **LittleFS**.
- LittleFS guarda la app comprimida (`/www`, ~95 KB) y las sesiones (`/sessions/*.csv` y `*.json`).
- NVS guarda los parámetros. `pio run -t erase` borra todo (ajustes y sesiones).
- Librerías: ArduinoJson 7, ESP32Async/AsyncTCP, ESP32Async/ESPAsyncWebServer y h2zero/NimBLE-Arduino 2.

### Firmware original (v1) y sus parámetros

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

### Protocolo de comunicación

La referencia completa está en [`PROTOCOL.md`](PROTOCOL.md). Resumen:

- **Transporte:** mensajes JSON de una línea. Por Wi-Fi viajan por un WebSocket en `ws://<robot>/ws`; por Bluetooth, por el servicio Nordic UART (`6e400001-…`, RX `6e400002-…` app→robot, TX `6e400003-…` robot→app), terminados en `\n` y divididos en paquetes.
- **App → robot:** `ping`, `time`, `take_control`, `release_control`, `estop`, `enable`, `mode`, `drive`, `speed`, `motor_test`, `preset`, `calibrate`, `session`, `delete_session`, `get_settings`, `auth`, `set_settings`, `reboot`, `factory_reset`, `list_sessions`, `read_file`.
- **Robot → app:** `hello` (al conectar), `telemetry` (10 por segundo), `settings`, `event` (paros de seguridad, control, calibración, inicio y resumen de sesión), `ack` (respuesta con `ok` o código de error), `sessions` y `file`.
- **API HTTP** (solo por Wi-Fi):

| Ruta | Respuesta |
|---|---|
| `GET /` | La app (archivos comprimidos de LittleFS `/www`) |
| `GET /api/info` | Nombre, versión, red, IP, memoria, reloj, tiempo encendido |
| `GET /api/sessions` | Lista de sesiones con su resumen y espacio libre |
| `GET /api/download?f=<nombre>[&dl=1]` | El CSV (`dl=1` lo descarga como archivo) |
| `GET /api/summary?f=<nombre>` | El resumen JSON |

Por eso también se puede manejar o leer el robot con otras herramientas (por ejemplo una app de terminal Bluetooth como nRF Connect).

### Simulador (probar sin robot)

Para probar la app completa **sin el robot** (en clase, para capacitar terapeutas o al cambiar el código) hay un simulador en `tools/simulator/`. Implementa el mismo protocolo que el firmware: modos, seguridad, sesiones con métricas, calibraciones y ajustes con PIN 1234.

```
python tools/simulator/serve.py        # abre http://localhost:8000
python tools/simulator/serve.py 8080   # otro puerto
```

Ctrl+C lo detiene. En la esquina aparece el panel **Simulador · mango**: mueve el control deslizante para simular el mango, activa *movimiento automático* (flexión y extensión lentas, como un niño), desconecta el mango o bloquea una rueda para ver los paros de seguridad.

| Archivo | Qué hace |
|---|---|
| `serve.py` | Servidor local que entrega `app/` y agrega `inject.js` a la página. Desactiva el service worker para que siempre se vea el código más reciente. |
| `inject.js` | Reemplaza la conexión WebSocket y las rutas `/api/*` del navegador por el simulador, y dibuja el panel del mango. |
| `sim.js` | El «robot» simulado: modos, rampas, encoders, RPM, seguridad, sesiones, CSV y ajustes. |

> El simulador **no forma parte de la app publicada**: `serve.py` lo agrega solo a la página que envía a tu computadora. La app en Vercel y la del robot siempre manejan robots reales.

### Publicar la app en Vercel

La carpeta `app/` es un sitio estático (no necesita compilación) e incluye `vercel.json`.

| Dirección | Qué hace |
|---|---|
| **https://srs-rehab.vercel.app** | **Dirección oficial** (la que se comparte) |
| https://srs-app-silk.vercel.app | Dirección anterior: **redirige** (308) a la oficial |
| https://srs-app-luis-lauro.vercel.app y https://srs-app-git-main-luis-lauro.vercel.app | Direcciones automáticas de Vercel para la versión publicada; muestran la misma app |

**Configuración del proyecto `srs-app` en Vercel:**

- Conectado a este repositorio de GitHub, con **Root Directory = `app`**, *Framework preset = Other* y sin comando de build.
- Cada `git push` a la rama **`main`** publica la nueva versión automáticamente. Las ramas que no son `main` crean versiones de prueba, que solo ven los miembros del equipo de Vercel (inicio de sesión requerido).
- `vercel.json` hace que el navegador revise los archivos cada 5 minutos y que `sw.js` nunca se guarde en caché, para que las actualizaciones lleguen rápido.

> `srs.vercel.app` pertenece a otro proyecto, por eso la dirección oficial es `srs-rehab.vercel.app`.

**Si hay que crear el proyecto desde cero:** importa el repositorio en Vercel y pon **Root Directory = `app`**, *Framework preset = Other*, sin comando de build.

**Alternativa sin GitHub:** desde la carpeta principal del repositorio (la que contiene `app/`) ejecuta `npx vercel deploy --prod`; Vercel toma la carpeta `app/` por la configuración del proyecto. `dist/srs-app.zip` es una copia de la app lista para subirla a mano a otro hosting.

Al abrirla por https la app usa Bluetooth y se puede instalar en la pantalla de inicio (funciona sin internet después de la primera visita).

### Cómo modificar el proyecto

Pasos al cambiar algo:

1. **Edita** los archivos en `app/` (app) o `firmware/src/` (robot).
2. **Prueba sin robot** con `python tools/simulator/serve.py`, o con el robot por Bluetooth: `cd app` y `python -m http.server 8000`, luego abre http://localhost:8000 en Chrome (Bluetooth funciona en `localhost`).
3. Si cambiaste la app, **sube la versión** en `app/sw.js` (`CACHE = 'srs-vX.Y.Z'`). Así los teléfonos que ya la instalaron descargan la nueva.
4. **Copia para el robot:** `python firmware/tools/build_data.py` comprime `app/` en `firmware/data/www` (también lo hace `pio run -t uploadfs`). Luego `pio run -t uploadfs` para grabarla en el robot.
5. **Publica:** `git commit` y `git push` a `main`; Vercel publica sola la nueva versión en https://srs-rehab.vercel.app.
6. Si cambiaste el firmware: `pio run -t upload`. Si agregaste mensajes, actualiza `PROTOCOL.md` y el simulador (`tools/simulator/sim.js`).

**Reglas de diseño de la app:** minimalista, sin emojis (íconos de línea en SVG), fondo neutro `#F9F9F8` con un solo color de acento, tipografía Inter / SF Pro, esquinas de 16 px, bordes de 1 px o sombras suaves, máximo 4 pestañas, logotipo «SRS» y **ALTO siempre rojo**. Cada pantalla registra sus textos (español e inglés) con `addStrings` y tiene su propio CSS.

### Diseño del mango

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

### Mejoras respecto a la versión 1

Qué tiene la versión 2 que la versión 1 no tenía:

- **App SRS** en el teléfono o tableta, por **Bluetooth** (app publicada) o **Wi-Fi** (servida por el robot).
- Una forma fácil de **descargar el CSV** de cada sesión, con botón para borrar.
- **Control de RPM** del sketch de prueba llevado al programa principal (modo Velocidad, PI).
- Calibración del centro del mango y de los pulsos por vuelta **desde la app**.
- **Estaciones de juego** sobre el tapete: colores, números, sílabas, dibujo libre y manejo libre, con sonidos, voz y estrellas por ronda.
- **Giro:** dirección asistida por el terapeuta y modo **Movimiento** (inclinación del teléfono).
- **Sesiones** con métricas clínicas (rango de movimiento, repeticiones, tiempo activo) y gráfica.
- **Seguridad:** paro por señal perdida, ALTO desde cualquier dispositivo, rueda bloqueada, mango desconectado.
- 8 **temas** de color, sonido y voz que se pueden silenciar, español e inglés.

### Antecedentes

Este proyecto continúa **SPIKE-Rehab**, un sistema basado en LEGO Education SPIKE Prime y programado con Pybricks/MicroPython. En esa versión, un hub en la muñeca del niño controlaba un carro sobre un tapete con estaciones de actividades (BLE). Se presentó en el taller *Imagina* del Instituto Nuevo Amanecer con una respuesta favorable de los niños y del personal terapéutico.

**Spark-a-SPIKE Rehab** traslada la idea a un **ESP32 con motores TT**, más barato y fácil de replicar, cambia la muñequera por un **mango** y agrega la app de control y registro.

### Créditos

- **Instituto Nuevo Amanecer (NAMA):** por abrir sus puertas y por el trabajo diario con las infancias.
- **Equipo original de SPIKE-Rehab:** Universidad de Monterrey (UDEM).
- **Autores de esta versión:** equipo de Spark-a-SPIKE Rehab (todas las contribuciones quedan registradas en el historial del repositorio de GitHub).
- **Equipo fundador de esta idea distinta y miembros fundadores :** Iron Lion 4977 y Iron Lion 30311 ; Héctor Turrubiates, Roberto Cruz Tovar, Josem IL, Rodrigo IL, Luis Lauro Lozano IL, Renata Paola IL, entre otros.

### Licencia

- **Código** (firmware, app y simulador): licencia **MIT**.
- **Diseño del mango** y documentación: licencia **CC BY-SA 4.0** (Creative Commons Atribución-CompartirIgual).

---

Esta es la información y documentación de cómo se hicieron los códigos de estos robots, y de la app SRS con la que se manejan.
