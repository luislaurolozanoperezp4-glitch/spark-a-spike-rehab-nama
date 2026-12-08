
# Spark-a-SPIKE Rehab · NAMA

spark-a-spike-rehab-nama

has

Robot de rehabilitación que se maneja con un **mango ergonómico**. Está pensado para las niñas y los niños con **parálisis cerebral** del **Instituto Nuevo Amanecer (NAMA)**, en Nuevo León.

El niño o la niña toma el mango con la mano y lo mueve. El robot avanza o retrocede siguiendo ese movimiento. Así un ejercicio de terapia se convierte en un juego con una consecuencia que se ve al instante: "yo muevo la mano y el robot se mueve".

---

## Índice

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
- [Pendientes y próximos pasos](#pendientes-y-próximos-pasos)
- [Antecedentes](#antecedentes)
- [Créditos](#créditos)

---

## ¿Por qué este proyecto?

- La parálisis cerebral es la primera causa de discapacidad motora en la infancia. En Nuevo León se reportan unos **4.4 casos por cada 1,000 nacimientos**.
- Las terapias convencionales suelen ser repetitivas. Por eso muchos niños pierden la motivación y abandonan el tratamiento.
- Los controles comerciales de movimiento (Joy-Con, controles de realidad virtual) no están hechos para manos con espasticidad, piden un agarre sostenido y cuestan entre $1,500 y $3,000 MXN.

**Spark-a-SPIKE Rehab** busca ser una herramienta **barata, resistente y divertida**. Va dirigida a niñas y niños de **4 a 18 años** en los niveles **II y III** de la escala **MACS** (Manual Ability Classification System), para trabajar la movilidad de la muñeca y la coordinación ojo-mano.

> En la primera versión del proyecto (SPIKE-Rehab, con LEGO SPIKE Prime), la terapeuta que asesoró recomendó cambiar la muñequera por **un mango que el niño simplemente pueda tomar con la mano**. Esta versión implementa justo esa recomendación.

---

## ¿Cómo funciona?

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

---

## Hardware

| Componente | Cantidad | Notas |
|---|---|---|
| ESP32 (DevKit) | 1 | Microcontrolador principal |
| Motor TT con encoder Hall, reductora 1:48 | 2 | 5–12 V (recomendado 6–9 V), 0.25 A nominal, ~155 rpm en la rueda, encoder AB incremental de 3 líneas |
| Puente H para 2 motores (tipo L298N o similar) | 1 | Usa pines ENA/IN1/IN2 y ENB/IN3/IN4 |
| Potenciómetro | 1 | Va dentro del mango; es el sensor de movimiento |
| Batería / fuente 6–9 V | 1 | Para los motores |
| Ruedas y chasis | — | — |
| Mango ergonómico | 1 | Ver [Diseño del mango](#diseño-del-mango) |

### Conector del motor (PH2.0, 6 pines)

| Pin | Señal | Va a |
|---|---|---|
| 1 | GND del encoder | GND común |
| 2 | Fase A | GPIO del ESP32 |
| 3 | Fase B | GPIO del ESP32 |
| 4 | VCC del encoder | **3.3 V** (ver la nota abajo) |
| 5 | M+ | Salida del puente H |
| 6 | M− | Salida del puente H |

> **Alimenta los encoders con 3.3 V**, no con 5 V. Las fases A/B salen al voltaje de VCC, y los pines del ESP32 **no toleran 5 V**.

---

## Conexiones (pinout)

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

---

## Firmware

El proyecto tiene dos sketches de Arduino:

| Sketch | Para qué sirve |
|---|---|
| `spikerehab-spark/spikerehab-spark.ino` | **Programa principal.** El robot sigue el mango, lee los encoders y guarda los datos de la sesión en `/spike_rehab.csv`. |
| `motorsspikerehab-spark/motorsspikerehab-spark.ino` | **Prueba de motores.** Mueve las dos ruedas a una velocidad fija (60 rpm) con un control proporcional (`KP = 2.0`). Sirve para revisar que los motores y los encoders estén bien conectados. |

### Parámetros principales (`spikerehab-spark.ino`)

| Constante | Valor | Qué hace |
|---|---|---|
| `CENTRO_MANGO` | `2048` | Lectura del potenciómetro con el mango en reposo |
| `ZONA_MUERTA` | `180` | Margen alrededor del centro que se ignora (filtra temblores) |
| `PWM_MAX` | `150` | Velocidad máxima (de 255). Mantiene el robot lento y seguro |
| `INTERVALO` | `1000` ms | Cada cuánto se miden los encoders y se guarda una fila en el CSV |
| `PULSOS_REV` | `0.0` | Pulsos por vuelta de rueda. **Hay que calibrarlo** (ver abajo) |

---

## Instalación y carga del código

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

---

## Calibración

### 1. Centro del mango (`CENTRO_MANGO`)
Con el mango en reposo, lee el valor del potenciómetro, por ejemplo agregando por un momento `Serial.println(analogRead(POT_MANGO));`. Pon ese número en `CENTRO_MANGO`. Si el robot "se arrastra" solo cuando nadie toca el mango, este valor está mal o la `ZONA_MUERTA` es muy chica.

### 2. Zona muerta (`ZONA_MUERTA`)
- Si al niño le cuesta arrancar el robot, **bájala**.
- Si el robot se mueve con temblores o espasmos pequeños, **súbela**.
- Lo ideal es ajustarla **para cada niño** junto con el terapeuta.

### 3. Velocidad máxima (`PWM_MAX`)
Empieza bajo (100–150). Súbelo solo si el niño ya controla bien el robot.

### 4. Pulsos por revolución (`PULSOS_REV`)
Mientras valga `0`, el programa solo cuenta pulsos y muestra `Falta calibrar pulsos por revolucion`. Las RPM y las vueltas quedan en 0.

**Estimación teórica:** 3 líneas × reductora 48 = 144 ciclos por vuelta de la rueda. Como el código cuenta **ambos flancos** (`CHANGE`) de la fase A, serían unos **288 pulsos por vuelta**.

**Para confirmarlo:** marca la rueda, gírala a mano exactamente 10 vueltas, lee los pulsos en el Monitor Serie y divide entre 10.

---

## Registro de datos (CSV)

Cada segundo se agrega una fila a `/spike_rehab.csv` en la memoria flash del ESP32:

```csv
Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der
1000,0.00,0.00,0.00,0.00,0,0
2000,12.50,12.30,0.21,0.20,60,59
...
```

Con estos datos el terapeuta puede ver **cuánto tiempo** trabajó el niño, **cuántas vueltas** dio el robot y si los movimientos fueron **parejos**. Son métricas objetivas para dar seguimiento a la rehabilitación.


---

## Diseño del mango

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

---

## Seguridad

- **Velocidad limitada** con `PWM_MAX` para que el robot nunca vaya rápido.
- **Zona muerta** para que el robot no reaccione a temblores o espasmos.
- **Motores apagados al arrancar**, y también si falla la memoria (LittleFS).
- Las piezas impresas en 3D deben **lijarse** para quitar bordes filosos.
- El robot debe usarse **siempre con supervisión** de un terapeuta o un adulto.

---

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| El Monitor Serie dice `ERROR: LittleFS no disponible` y el robot no se mueve | La memoria flash nunca se formateó | Cambia una vez `LittleFS.begin(false)` por `LittleFS.begin(true)`, sube el código y luego regrésalo a `false` |
| El robot se mueve solo | `CENTRO_MANGO` mal calibrado | Ver [Calibración](#calibración) |
| Una rueda gira al revés | Cables M+/M− invertidos | Intercambia M+ y M− de ese motor |
| Los pulsos cuentan negativo al avanzar | Fases A/B invertidas | Intercambia A y B de ese encoder |
| RPM siempre en 0 | `PULSOS_REV = 0` | Calibra `PULSOS_REV` |
| El ESP32 se reinicia al arrancar los motores | Caída de voltaje | Usa una fuente separada para los motores y une los GND |

---

## Pendientes y próximos pasos

- [ ] **Giro:** ahora las dos ruedas reciben la misma velocidad, así que el robot solo va adelante y atrás. Falta un segundo eje en el mango (otro potenciómetro o un joystick) para girar.
- [ ] Calibrar `PULSOS_REV` con los motores reales.
- [ ] Una forma fácil de **descargar el CSV**: comando por Serial, servidor web por Wi-Fi o botón para borrar.
- [ ] Llevar el **control proporcional de RPM** del sketch de prueba al programa principal, para que las dos ruedas vayan parejas.
- [ ] **Estaciones de juego** sobre un tapete: colores, números, dibujo libre y manejo libre, como en la versión con LEGO.
- [ ] Sonidos y luces como recompensa.
- [ ] Pruebas con niños del Instituto Nuevo Amanecer y validación con terapeutas.

---

## Antecedentes

Este proyecto continúa **SPIKE-Rehab**, un sistema de asistencia robótica basado en LEGO Education SPIKE Prime y programado con Pybricks/MicroPython. En esa versión, un hub en la muñeca del niño controlaba un carro sobre un tapete con estaciones de actividades. El prototipo se presentó en el taller *Imagina* del Instituto Nuevo Amanecer y tuvo una respuesta favorable de los niños y del personal terapéutico.

**Spark-a-SPIKE Rehab** traslada la idea a un **ESP32 con motores TT**, que es más barato y fácil de replicar, y cambia la muñequera por un **mango**, como recomendó la terapeuta consultada.

---

## Créditos

- **Instituto Nuevo Amanecer (NAMA):** por abrir sus puertas y por el trabajo diario con las infancias.
- **Equipo original de SPIKE-Rehab:** Universidad de Monterrey (UDEM).
- **Autores de esta versión:** _(agregar nombres)_

## Licencia

_(MIT para el código y CC BY-SA 4.0 para el diseño del mango, entre otros.)_

Esta es información y documentación de como se hicieron los códigos para estos robots lo cual también hay una app para manejarlo que ya documente also .
