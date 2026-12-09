# SPIKE-Rehab Spark — WebSocket & HTTP protocol (v2.0)

The robot (ESP32) and the app talk over **one WebSocket** at `ws://<robot>/ws`
(default `ws://192.168.4.1/ws`) using **JSON text frames**, plus a small
**HTTP API** for files. Every message has a `"type"` field.

The same JSON messages also travel over Bluetooth LE (see "Bluetooth LE transport" at the end).

---

## 1. Roles and safety rules

| Rule | Behaviour |
|---|---|
| **One controller** | The first device to connect becomes the *controller*. Others are *viewers*: they receive telemetry but control commands get `ack` `ok:false, error:"not_controller"`. Any device can send `take_control`. |
| **Heartbeat** | While a driving mode is active, the controller must send something (a `ping` or any command) at least every **250 ms**; the app sends `ping` every 200 ms. With **no message for `timeout_ms` (default and maximum 1000 ms)** the robot stops: `event safety_stop reason:"timeout"`. |
| **Disabled at boot / after any stop** | Motors start disabled. After any safety stop, reconnection or control change, the therapist must send `enable` again. |
| **STOP from anyone** | `estop` is accepted from **any** connected device, including viewers. It stops the motors immediately (no ramp) and sets the mode to `idle`. |
| **Global cap** | No mode can exceed `pwm_max`. Every speed change goes through the soft ramp (`ramp_rate`) except safety stops. |
| **Stall** | \|PWM\| > `stall_pct` % of `pwm_max` with \|RPM\| < 3 for `stall_ms` ⇒ `safety_stop reason:"stall"`, `detail:"left"|"right"`. |
| **Handle fault** | In `handle` mode, a potentiometer reading stuck at a rail (≤ 25 or ≥ 4070) for 300 ms ⇒ `safety_stop reason:"handle_fault"`. |
| **Disconnect** | If the controller's socket closes while enabled ⇒ `safety_stop reason:"disconnect"`. |

---

## 2. App → robot

| Message | Who | Reply | Notes |
|---|---|---|---|
| `{"type":"ping"}` | controller | — | Heartbeat. Viewers' pings are ignored. |
| `{"type":"time","epoch_ms":1765200000000,"tz_offset_min":-360}` | any | — | Sets the robot clock (no RTC). Sent by the app on connect; used for session file names and dates. |
| `{"type":"take_control"}` | any | ack | Become controller. Motors are disabled on hand-over. |
| `{"type":"release_control"}` | controller | ack | Give up control (stops if enabled). |
| `{"type":"estop"}` | **any** | ack | Emergency stop ⇒ disabled + `idle`. |
| `{"type":"enable"}` | controller | ack | "Start". Errors: `handle_fault`, `handle_not_centered` (handle mode requires the handle at rest), `calibrating`. |
| `{"type":"mode","value":"idle\|handle\|joystick\|speed\|test"}` | controller | ack | Changing mode resets targets; the car ramps from rest. |
| `{"type":"drive","throttle":-1..1,"turn":-1..1}` | controller | — | Joystick / arrows (and steering in assisted handle mode). Expires after 500 ms without a new frame; the app sends 10 Hz while held and a zero frame on release. Mixing: `left = throttle + turn`, `right = throttle − turn`, normalized so neither exceeds 1, × `pwm_max` × preset cap. `turn > 0` turns right. In handle mode with `steering:"assisted"` only `turn` is used, scaled by `turn_gain` and by the handle speed (the car turns only while the child drives). |
| `{"type":"speed","left_rpm":60,"right_rpm":60,"sync":true}` | controller | ack | Closed loop (`speed` mode). Targets clamped to ±`rpm_max`. `sync` (default: `left_rpm == right_rpm`) drives straight by equalizing encoder counts; the right target is then ignored. |
| `{"type":"motor_test","side":"left\|right\|both","pwm":-255..255}` | controller | ack | Only in `test` mode (`wrong_mode` otherwise). Clamped to `pwm_max`, ramped. |
| `{"type":"preset","name":"free_drive\|drawing\|numbers\|colors\|letters","phase":"approach\|target"}` | controller | ack | Sets the speed cap (% of `pwm_max`). `phase:"target"` only matters for `colors` (default 60 % → 30 % near the target). |
| `{"type":"calibrate","what":"handle_center"}` | controller | ack, then `event calibration` | Disables motors, averages the pot for 3 s. Fails with `handle_moved` if the spread exceeds max(2·dead_zone, 120). Saved automatically on success. |
| `{"type":"calibrate","what":"counts_per_rev","action":"start\|finish\|cancel","turns":10}` | controller | ack | `start` remembers the counts (motors disabled), the therapist spins a wheel by hand, `finish` replies with `left_cpr`, `right_cpr` and `cpr` (the wheel that moved most). Not saved automatically: send `set_settings {"counts_per_rev":…}`. |
| `{"type":"session","action":"start","patient_id":"P-001","notes":"","preset":"numbers"}` | controller | ack + `event session_started` | Errors: `low_space` (< 10 % free), `already_active`, `fs_error`. `patient_id` is sanitized to `[A-Za-z0-9_-]{1,16}`. |
| `{"type":"session","action":"stop"}` | controller | ack + `event session_summary` | |
| `{"type":"delete_session","name":"20261208_P-001_1"}` | controller | ack | Deletes the CSV and its summary. The active session cannot be deleted. |
| `{"type":"get_settings"}` | any | `settings` | |
| `{"type":"auth","pin":"1234"}` | any | ack | Unlocks `set_settings`, `reboot`, `factory_reset` for this connection. |
| `{"type":"set_settings","settings":{…}}` | authed | ack `{reboot_required}` + `settings` to all | Partial update; unknown keys ignored, values clamped. Wi-Fi changes need a reboot. |
| `{"type":"reboot"}` / `{"type":"factory_reset"}` | authed | ack | Restarts ~0.5 s later. Factory reset clears all settings (sessions are kept). |

## 3. Robot → app

### `hello` (on connect)
```json
{"type":"hello","client_id":3,"controller":3,"version":"2.0.0","robot_name":"SPIKE-Rehab Spark",
 "ssid":"SpikeRehab-A1B2","wifi_mode":"ap","hardware":{"buzzer":false,"battery":false,"color_sensor":false}}
```

### `telemetry` (10 Hz, to every client)
```json
{"type":"telemetry","t":123456,"mode":"handle","enabled":true,"preset":"free_drive","on_target":false,"cap":0.8,
 "handle":{"raw":2100,"norm":0.03,"filtered":0.02,"pos":0.025,"deg":3.4,"fault":false},
 "left":{"pwm":80,"rpm":42.1,"rev":12.5,"counts":3600},
 "right":{"pwm":78,"rpm":41.7,"rev":12.4,"counts":3571},
 "distance_cm":255.3,"odometer_cm":410.2,"session_active":true,
 "session":{"file":"20261208_P-001_1","patient_id":"P-001","elapsed_s":95,"active_s":61,"repetitions":12,
            "excursions":27,"rom_deg":88.5,"distance_cm":120.4,"safety_stops":0,"log_full":false},
 "rssi":-48,"safety":null,"controller":3,"clients":2,"battery":null,
 "cal":{"what":"handle_center","progress":0.4}}
```
* `handle.raw` 0..4095 · `pos` −1..1 from center, no dead zone · `norm` −1..1 dead zone removed · `filtered` smoothed command (α).
* `left/right.target_rpm` is present in `speed` mode. `session` only while a session runs. `cal` only while calibrating (`counts_per_rev` shows `left`/`right` counts so far).
* `safety` holds the last stop reason until the next `enable` (`null` otherwise).
* `rssi`: station mode = link to the router; SoftAP = weakest connected phone. `battery` is reserved (`null`).

### `settings`
```json
{"type":"settings","settings":{"handle_center":2048,"dead_zone":180,"alpha":0.15,"invert_handle":false,"handle_angle_deg":270,
 "pwm_max":150,"pwm_start":0,"ramp_rate":400,"invert_left_motor":false,"invert_right_motor":false,
 "invert_left_encoder":false,"invert_right_encoder":false,"steering":"straight","turn_gain":0.5,
 "kp":2,"ki":1,"kff":1.2,"rpm_max":120,"straight_gain":0.5,"counts_per_rev":288,"wheel_diameter_mm":65,
 "timeout_ms":1000,"stall_pct":60,"stall_ms":1500,
 "presets":{"free_drive":80,"drawing":20,"numbers":40,"colors":60,"colors_target":30,"letters":40},
 "repeat_s":5,"words":"MA,ME,MI,…","log_period_ms":200,"flush_period_s":5,"max_file_kb":512,"rep_threshold":0.15,
 "robot_name":"SPIKE-Rehab Spark","wifi_mode":"ap","sta_ssid":"","sta_password_set":false}}
```
Secrets (`pin`, `ap_password`, `sta_password`) are write-only: they can be sent in `set_settings` but are never returned.

| Key | Range | Default | Meaning |
|---|---|---|---|
| `dead_zone` | 0–1000 | 180 | ± ADC counts ignored around center |
| `alpha` | 0.01–1 | 0.15 | exponential smoothing |
| `pwm_max` | 30–255 | 150 | global hard cap |
| `pwm_start` | 0–200 | 0 | dead-band compensation (open-loop modes) |
| `ramp_rate` | 20–5000 | 400 | max PWM change per second |
| `timeout_ms` | 250–1000 | 1000 | heartbeat timeout (never above 1 s) |
| `counts_per_rev` | 10–10000 | 288 | encoder counts per wheel turn |
| `rep_threshold` | 0.05–0.95 | 0.15 | handle position for repetition counting |

### `event`
```json
{"type":"event","name":"safety_stop","reason":"timeout|estop|stall|handle_fault|disconnect","detail":"left"}
{"type":"event","name":"control","controller":5}
{"type":"event","name":"calibration","what":"handle_center","ok":true,"center":2051,"spread":14}
{"type":"event","name":"session_started","file":"20261208_P-001_1"}
{"type":"event","name":"session_summary","summary":{ …see §4… }}
```
Reserved for future hardware (not sent yet): `{"type":"event","name":"color","value":"red|blue|green|yellow"}` from a TCS34725 color sensor, so the Colors activity can confirm arrival automatically.

### `ack`
```json
{"type":"ack","for":"enable","ok":false,"error":"handle_not_centered"}
```
Error codes: `not_controller`, `pin_required`, `bad_pin`, `bad_json`, `unknown_type`, `bad_mode`, `wrong_mode`, `bad_side`, `bad_preset`, `bad_what`, `bad_action`, `bad_turns`, `not_started`, `no_counts`, `handle_fault`, `handle_not_centered`, `calibrating`, `low_space`, `already_active`, `fs_error`, `not_active`, `delete_failed`, `missing_settings`, `nvs_write_failed`.

## 4. Sessions and HTTP API

Files on LittleFS: `/sessions/<yyyymmdd>_<patientId>_<n>.csv` and `.json` (summary, written at stop).
Rows every `log_period_ms` (200 ms), buffered in RAM and appended every `flush_period_s`; a file stops growing at `max_file_kb` (`log_truncated:true`).

CSV columns — the 7 original v2 columns first, so old spreadsheets keep working:
```
Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der,Modo,Mango_raw,Mango_pos,Mango_norm,Mango_filtrado,Mango_grados,PWM_Izq,PWM_Der
```

Summary:
```json
{"file":"20261208_P-001_1","patient_id":"P-001","preset":"numbers","notes":"","started":"2026-12-08T10:30:00",
 "duration_s":600.2,"active_s":412.4,"active_pct":69,"rom_min":-0.41,"rom_max":0.55,"rom_deg_min":-40.1,
 "rom_deg_max":54.2,"rom_deg":94.3,"repetitions":38,"excursions":81,"distance_cm":1240.5,"avg_speed_cm_s":2.1,
 "avg_rpm":18.4,"safety_stops":1,"samples":3001,"log_truncated":false}
```
* **active time**: time with the handle outside the dead zone.
* **range of motion**: min/max handle position (normalized and in degrees, using `handle_angle_deg`).
* **repetitions**: full forward↔backward cycles with hysteresis (enter a side beyond ±`rep_threshold`, back to neutral below half of it). **excursions**: every movement out of the neutral zone (useful for children who only flex one way).
* **distance**: wheel path length (forward and backward both count).

| Method & path | Response |
|---|---|
| `GET /` | The app (gzipped static files from LittleFS `/www`) |
| `GET /api/info` | `{name, version, ssid, ip, wifi_mode, fs_total, fs_used, fs_ok, clock_valid, uptime_s, heap}` |
| `GET /api/sessions` | `{sessions:[{name,size,active,summary?}], fs_total, fs_used, fs_ok}` |
| `GET /api/download?f=<name>[&dl=1]` | CSV (`dl=1` ⇒ attachment) |
| `GET /api/summary?f=<name>` | summary JSON |

---

## Bluetooth LE transport

The same JSON messages are also carried over Bluetooth LE (Nordic UART Service), for the app opened over https (an https page cannot open `ws://` to the robot).

| | UUID | Direction |
|---|---|---|
| Service | `6e400001-b5a3-f393-e0a9-e50e24dcca9e` | — |
| RX (write / write without response) | `6e400002-b5a3-f393-e0a9-e50e24dcca9e` | app → robot |
| TX (notify) | `6e400003-b5a3-f393-e0a9-e50e24dcca9e` | robot → app |

- The robot advertises with the same name as its Wi-Fi network (`SpikeRehab-XXXX`).
- Every message is UTF-8 JSON terminated by `\n`, split into as many writes / notifications as needed (the app writes 180-byte packets, falling back to 20 bytes on small MTUs).
- One Bluetooth app at a time. Subscribing to TX counts as "connect"; unsubscribing or disconnecting counts as "disconnect" (motors stop if it was the controller).
- All safety rules apply unchanged: heartbeat ≤ 1 s, STOP fast path, single controller, motors disabled on (re)connect.

### Session files without HTTP

Bluetooth clients cannot use `/api/*`, so the same data is available as messages (they also work over WebSocket).

| App → robot | Robot → app |
|---|---|
| `{"type":"list_sessions"}` | `{"type":"sessions","sessions":[…],"fs_total":…,"fs_used":…,"fs_ok":true}` (same body as `GET /api/sessions`) |
| `{"type":"read_file","f":"<name>","kind":"csv"\|"json","offset":0}` | `{"type":"file","f":"<name>","kind":"csv","offset":0,"total":12345,"data":"…"}` |

`read_file` returns up to 768 bytes from `offset` (never splitting a UTF-8 character). The app repeats it with `offset += bytes received` until `offset == total`. Errors: `"error":"bad_name"` or `"error":"not_found"`.

## App-side "Motion" mode

"Movimiento" in the app is not a separate robot mode: the app sets `mode: "joystick"` and sends `drive` commands computed from the phone's orientation sensors (10 Hz). If the sensor stops reporting for 400 ms, the app sends zero; if commands stop, the robot zeroes the joystick after 500 ms and the heartbeat rule still applies.
