
#include <Arduino.h>
#include <WiFi.h>
#include <DHT.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_mac.h>
#include <esp_arduino_version.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <time.h>
#include <math.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Preferences.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Update.h>
#include "ClimatePolicy.h"

#define WIFI_SSID "GANTI_WIFI_SSID"
#define WIFI_PASSWORD "GANTI_WIFI_PASSWORD"
#define AP_SSID "COSTMOSYS-ESP-Kanan"
#define AP_PASSWORD "GANTI_AP_PASSWORD"
#define OTA_PASSWORD "GANTI_OTA_PASSWORD"
#define DATABASE_URL "https://smartcow-de25f-default-rtdb.asia-southeast1.firebasedatabase.app"
#define DATABASE_SECRET "GANTI_DATABASE_SECRET"
#define DEVICE_ID "cow-sprinkler-01"
constexpr uint8_t ESPNOW_CHANNEL = 6;
const uint8_t LEFT_MAC[6] = {0, 0, 0, 0, 0, 0};
const uint8_t SENSOR_PINS[3] = {4, 14, 18};
const uint8_t DHT_PINS[2] = {19, 25};
constexpr uint8_t HUMIDITY_LABEL_BASE = 1;
constexpr uint8_t SSR_PIN = 23;
constexpr bool SSR_ACTIVE_HIGH = true;
constexpr uint8_t LCD_SDA_PIN = 21;
constexpr uint8_t LCD_SCL_PIN = 22;
constexpr uint8_t LCD_COLS = 16;
constexpr uint8_t LCD_ROWS = 2;
constexpr uint32_t LCD_UPDATE_MS = 500;
const uint8_t LCD_ADDRS[] = {0x27, 0x3F};
constexpr uint32_t LEFT_TIMEOUT_MS = 10000;
constexpr uint32_t LOCAL_TIMEOUT_MS = 3000;
constexpr uint32_t CONVERSION_MS = 800;
constexpr uint32_t SAMPLE_MS = 1000;
constexpr uint32_t HUMIDITY_SAMPLE_MS = 3000;
constexpr uint32_t HUMIDITY_LOCAL_TIMEOUT_MS = 7000;
constexpr uint32_t TELEMETRY_MS = 2000;
constexpr uint32_t CONTROL_MS = 5000;
constexpr uint32_t LOG_MS = 30000;
constexpr uint32_t WIFI_RETRY_MS = 60000;
constexpr uint32_t LINK_NOTICE_MS = 1500;
constexpr uint32_t LINK_ATTEMPT_MS = 5000;
constexpr uint32_t LINK_COOLDOWN_MS = 10000;
constexpr uint8_t WIFI_MAX_ATTEMPTS = 5;
constexpr uint32_t WIFI_CONNECT_WINDOW_MS = 20000;
constexpr uint32_t WIFI_SETUP_WINDOW_MS = 180000;
constexpr uint32_t WIFI_RESET_WINDOW_MS = 300000;
constexpr uint32_t WIFI_RESET_MAX_AGE_MS = 120000;
constexpr uint32_t LOG_RETRY_MS = 5000;
constexpr uint16_t FIREBASE_TIMEOUT_MS = 10000;
constexpr uint32_t FIREBASE_HANDSHAKE_TIMEOUT_S = 20;
constexpr uint32_t FIREBASE_OFFLINE_MS = 60000;
constexpr uint32_t FIREBASE_BOOT_WAIT_MS = 30000;
constexpr uint32_t WEATHER_REFRESH_MS = 600000;
constexpr uint32_t WEATHER_RETRY_MS = 30000;
constexpr uint32_t WEATHER_MAX_AGE_MS = 3600000;
constexpr double BARN_LAT = -6.5564717;
constexpr double BARN_LON = 106.7178346;
#define OPENWEATHER_KEY "GANTI_OPENWEATHER_KEY"
constexpr uint8_t LEGACY_SAVED_WIFI = 3;
constexpr uint8_t MAX_SAVED_WIFI = 5;
constexpr uint16_t DNS_PORT = 53;
constexpr uint32_t WIFI_STORE_MAGIC = 0x57464331;
constexpr uint8_t MAX_SLOTS = 6;
const char FW_VERSION[] = "3.6.0-firebase-patient";
constexpr uint8_t CONTROL_POLICY_VERSION = 3;
constexpr uint8_t CONTROL_CAPABILITY_VERSION = 4;

constexpr uint32_t PACKET_MAGIC = 0x53435732;
constexpr uint8_t PACKET_VERSION = 3;
constexpr uint8_t PACKET_SAMPLE = 1;
constexpr uint8_t PACKET_ACK = 2;
constexpr uint8_t PACKET_OTA_CMD = 3;
struct OtaCmdPacket {
  uint32_t magic;
  uint8_t version, type;
  uint16_t seq;
  char ssid[33];
  char pass[65];
  char url[128];
};
static_assert(sizeof(OtaCmdPacket) <= 250, "Paket OTA ESP-NOW harus <= 250 byte");
struct WirePacket {
  uint32_t magic;
  uint8_t version, type, validMask, humidityValidMask;
  uint32_t bootId, sequence, sampleAgeMs;
  float temperature[3];
  float humidity[2];
  uint32_t humidityAgeMs[2];
  float dhtTemperature[2];
};
static_assert(sizeof(WirePacket) == 56, "Format paket harus sama di kedua ESP");
struct DhtChannel {
  bool valid, haveSample;
  float humidity, temperature;
  uint32_t sampledAt;
};
struct ReceivedPacket {
  uint8_t mac[6];
  WirePacket packet;
  uint32_t receivedAt;
};
struct ScheduleSlot {
  char date[11];
  char start[8];
  int duration;
};
struct ControlConfig {
  char mode[8], manual[8], autoSource[10];
  bool useThi;
  float threshold, hysteresis;
  int maxDuration, cooldown, slotCount, maxCycles;
  ScheduleSlot slots[MAX_SLOTS];
  bool legacySchedule;
  char legacyStart[8];
  int legacyDuration;
};
struct Snapshot {
  float temperature[6], avg;
  uint8_t validMask, validCount;
  bool leftOnline, complete, relayOn, scheduleOn;
  uint32_t leftAgeMs, capturedAt;
  char mode[8], autoSource[10];
  float humidity[4], humidityAvg;
  uint8_t humidityValidMask, humidityValidCount;
  uint32_t humidityAgeMs[4];
  float dhtTemperature[4];
  uint32_t temperatureAgeMs[6];
  float thi;
  bool thiComplete, useThi, humidityFromWeather;
  CycleStored cycle;
  CycleSource cycleSource;
  int32_t cycleRemain;
  uint32_t cycleElapsedMs;
  bool cycleClock;
};
struct RelayEvent {
  char type[24], reason[80];
  float avg;
  uint32_t capturedAt;
};

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onReceive(const esp_now_recv_info_t *info, const uint8_t *data, int length);
#else
void onReceive(const uint8_t *mac, const uint8_t *data, int length);
#endif
ControlConfig defaultControl();
void buildSnapshot(Snapshot &out);
bool parseControl(const String &body, ControlConfig &out);
void sendTelemetry(const Snapshot &state);
void writeClimateRows(const Snapshot &state);
bool sendLog(const Snapshot &state);
void sendStatus(const Snapshot &state);
bool sendEvent(const RelayEvent &event);
void fillHumidity(JsonDocument &doc, const Snapshot &state);
void fillTelemetry(JsonDocument &doc, const Snapshot &state);

OneWire buses[3] = {SENSOR_PINS[0], SENSOR_PINS[1], SENSOR_PINS[2]};
DallasTemperature sensors[3] = {&buses[0], &buses[1], &buses[2]};
DHT dhtSensors[2] = {DHT(DHT_PINS[0], DHT22), DHT(DHT_PINS[1], DHT22)};
DhtChannel dht[2] = {};
uint32_t lastHumidityRead = 0;
float localT[3] = {-127, -127, -127}, remoteT[3] = {-127, -127, -127};
float remoteHumidity[2] = {NAN, NAN};
float remoteDhtTemperature[2] = {NAN, NAN};
uint8_t localMask = 0, remoteMask = 0, remoteHumidityMask = 0;
bool converting = false, haveLocal = false, haveLeft = false;
uint32_t conversionStarted = 0, sampledAt = 0, lastScan = 0;
uint32_t leftReceivedAt = 0, leftSampleAge = 0, leftBootId = 0, leftSequence = 0;
uint32_t remoteHumidityAgeMs[2] = {UINT32_MAX, UINT32_MAX};
uint8_t pairedLeft[6] = {};
bool leftPaired = false, relayOn = false;
uint32_t sprayStart = 0, lastSprayEnd = 0, lastPrint = 0;
ControlConfig control;
CycleState cycleState = {};
bool manualOffEdge = false, manualObserved = false;
Preferences cyclePrefs;
Preferences wifiPrefs;
struct WifiCred {
  char ssid[33];
  char pass[65];
};
struct WifiStore {
  uint32_t magic;
  uint8_t count;
  WifiCred list[MAX_SAVED_WIFI];
};
struct LegacyWifiStore {
  uint32_t magic;
  uint8_t count;
  WifiCred list[LEGACY_SAVED_WIFI];
};
enum PortalConnectState : uint8_t {
  PORTAL_IDLE = 0,
  PORTAL_CONNECTING = 1,
  PORTAL_OK = 2,
  PORTAL_FAIL = 3
};
WifiStore wifiStore = {};
DNSServer dnsServer;
WebServer webServer(80);
volatile bool apActive = false;
volatile bool webServerStarted = false;
volatile bool otaInProgress = false;
bool otaAuthorized = false;
bool otaOk = false;
volatile bool otaLeftPending = false;
volatile bool otaLeftSent = false;
uint16_t otaLeftSeq = 0;
OtaCmdPacket otaLeftCmd = {};
volatile bool wifiConnectingFlag = false;
volatile bool wifiResetRequested = false;
char wifiResetSkipSsid[33] = "";
uint32_t wifiResetAt = 0;
char lastWifiResetId[41] = "";
struct RemoteWifiCred { char ssid[33]; char pass[65]; };
volatile bool remoteScanRequested = false;
volatile bool remoteConnectRequested = false;
volatile bool remoteResultReady = false;
bool remoteScanActive = false;
bool remoteConnectActive = false;
RemoteWifiCred remoteConnectCred = {};
char remoteCommandId[41] = "";
char lastWifiCommandId[41] = "";
char remoteResultJson[1600] = "";
enum WifiPhase : uint8_t { WIFI_UP, WIFI_NOTICE, WIFI_TRYING, WIFI_COOLDOWN, WIFI_AP_MODE };
volatile uint8_t wifiPhase = WIFI_UP;
volatile uint8_t wifiAttempt = 0;
volatile bool fbConnectedFlag = false;
uint32_t fbLastOkAt = 0;
uint32_t manualOffNoticeUntil = 0;
volatile uint8_t lastDisconnectReason = 0;
bool portalConnecting = false;
PortalConnectState portalState = PORTAL_IDLE;
uint32_t portalConnectStart = 0;
char pendingSsid[33] = "";
char pendingPass[65] = "";
char prevSsid[33] = "";
char prevPass[65] = "";
bool hadPrevCred = false;
char portalFailReason[64] = "";
char portalNewIp[24] = "";
uint8_t portalNewChannel = 0;
struct CycleRecord { CycleStored state; uint32_t crc; };
uint32_t cycleCrc(const uint8_t *data, size_t size) {
  uint32_t crc = 0xffffffff;
  while (size--) { crc ^= *data++; for (int i = 0; i < 8; i++) crc = (crc >> 1) ^ (0xedb88320u & -(crc & 1u)); }
  return ~crc;
}
bool saveCycle(const CycleStored &state) {
  CycleRecord record = {};
  record.state = state;
  record.crc = cycleCrc((const uint8_t *)&record.state, sizeof(record.state));
  return cyclePrefs.putBytes("state", &record, sizeof(record)) == sizeof(record);
}
QueueHandle_t receiveQueue, controlQueue, snapshotQueue, eventQueue;
WiFiClientSecure tls;
HTTPClient http;
portMUX_TYPE weatherMux = portMUX_INITIALIZER_UNLOCKED;
float weatherTemp = NAN, weatherRh = NAN;
uint32_t weatherAt = 0;
bool weatherValid = false;

bool weatherReading(float &temp, float &rh) {
  portENTER_CRITICAL(&weatherMux);
  bool fresh = weatherValid && uint32_t(millis() - weatherAt) <= WEATHER_MAX_AGE_MS;
  temp = weatherTemp;
  rh = weatherRh;
  portEXIT_CRITICAL(&weatherMux);
  return fresh;
}
LiquidCrystal_I2C *lcd = nullptr;
bool lcdReady = false;
uint32_t lastLcdUpdate = 0;
char lastLcdRow0[17] = "";
char lastLcdRow1[17] = "";

enum LcdStage : uint8_t {
  LCD_WAIT_WIFI = 0,
  LCD_BOOT_WIFI_OK = 1,
  LCD_BOOT_FB_WAIT = 2,
  LCD_BOOT_FB_OK = 3,
  LCD_BOOT_FB_FAIL = 4,
  LCD_BOOT_LEFT_CHECK = 5,
  LCD_BOOT_LEFT_OK = 6,
  LCD_BOOT_LEFT_FAIL = 7,
  LCD_NORMAL = 8
};
LcdStage lcdStage = LCD_WAIT_WIFI;
uint32_t lcdStageAt = 0;
uint32_t lcdPeriodicAt = 0;
uint32_t lcdBannerUntil = 0;
char lcdBannerRow0[17] = "";
char lcdBannerRow1[17] = "";
bool prevLeftOnlineLcd = false;
bool prevFbConnectedLcd = false;

void writeLcdRows(const char *r0, const char *r1) {
  if (!lcdReady || !lcd) return;
  if (otaInProgress) {
    r0 = "OTA Update...";
    r1 = "Jangan matikan!";
  }
  char row0[17], row1[17];
  snprintf(row0, 17, "%-16.16s", r0);
  snprintf(row1, 17, "%-16.16s", r1);
  if (strcmp(row0, lastLcdRow0) != 0) {
    lcd->setCursor(0, 0);
    lcd->print(row0);
    strcpy(lastLcdRow0, row0);
  }
  if (strcmp(row1, lastLcdRow1) != 0) {
    lcd->setCursor(0, 1);
    lcd->print(row1);
    strcpy(lastLcdRow1, row1);
  }
}

void setLcdBanner(const char *r0, const char *r1, uint32_t durationMs, uint32_t now) {
  snprintf(lcdBannerRow0, 17, "%-16.16s", r0);
  snprintf(lcdBannerRow1, 17, "%-16.16s", r1);
  lcdBannerUntil = now + durationMs;
}

void beginLcd() {
  Wire.begin(LCD_SDA_PIN, LCD_SCL_PIN);
  Wire.setTimeOut(50);
  for (uint8_t addr : LCD_ADDRS) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      lcd = new LiquidCrystal_I2C(addr, LCD_COLS, LCD_ROWS);
      lcd->init();
      lcd->backlight();
      lcdReady = true;
      lastLcdUpdate = millis() - LCD_UPDATE_MS;
      writeLcdRows("AP Pairing WiFi", "192.168.4.1");
      Serial.printf("LCD I2C terdeteksi di 0x%02X (%ux%u)\n", addr, LCD_COLS, LCD_ROWS);
      return;
    }
  }
  Serial.println("LCD I2C tidak terdeteksi (0x27/0x3F); lanjut tanpa LCD.");
}

void serviceLcd(const Snapshot &state) {
  if (!lcdReady || !lcd) return;
  uint32_t now = millis();
  if (uint32_t(now - lastLcdUpdate) < LCD_UPDATE_MS) return;
  lastLcdUpdate = now;

  if (otaInProgress) {
    writeLcdRows("OTA Update...", "Jangan matikan!");
    return;
  }
  char row0[17], row1[17];
  if (state.relayOn &&
      formatSprayLcd(state.cycleSource, state.useThi, state.cycleElapsedMs, state.cycleRemain, row0, row1)) {
    writeLcdRows(row0, row1);
    prevLeftOnlineLcd = state.leftOnline;
    prevFbConnectedLcd = fbConnectedFlag;
    return;
  }
  if (manualOffNoticeUntil && int32_t(manualOffNoticeUntil - now) > 0) {
    writeLcdRows("Sprinkler mati", "secara manual");
    return;
  }
  manualOffNoticeUntil = 0;

  bool wifiOk = WiFi.status() == WL_CONNECTED;
  bool fbOk = fbConnectedFlag;
  if (!wifiOk) {
    lcdStage = LCD_WAIT_WIFI;
    lcdStageAt = now;
    lcdBannerUntil = 0;
    prevLeftOnlineLcd = state.leftOnline;
    prevFbConnectedLcd = false;
    char attempt[17];
    snprintf(attempt, sizeof(attempt), "Percobaan %u/%u", unsigned(wifiAttempt), unsigned(WIFI_MAX_ATTEMPTS));
    switch (wifiPhase) {
      case WIFI_NOTICE: writeLcdRows("WiFi terputus", attempt); return;
      case WIFI_TRYING: writeLcdRows("Konek ke WiFi...", attempt); return;
      case WIFI_COOLDOWN: writeClimateRows(state); return;
      case WIFI_AP_MODE: writeLcdRows("AP Pairing WiFi", "192.168.4.1"); return;
      default:
        if (wifiConnectingFlag) writeLcdRows("Mencoba konek", "WiFi...");
        else writeLcdRows("AP Pairing WiFi", "192.168.4.1");
        return;
    }
  }

  if (lcdStage == LCD_WAIT_WIFI) {
    lcdStage = LCD_BOOT_WIFI_OK;
    lcdStageAt = now;
  }
  if (lcdStage == LCD_BOOT_WIFI_OK) {
    writeLcdRows("Berhasil konek", "WiFi");
    if (uint32_t(now - lcdStageAt) >= 2000) {
      lcdStage = LCD_BOOT_FB_WAIT;
      lcdStageAt = now;
    }
    return;
  }
  if (lcdStage == LCD_BOOT_FB_WAIT) {
    writeLcdRows("Konek ke", "Firebase...");
    if (fbOk) {
      lcdStage = LCD_BOOT_FB_OK;
      lcdStageAt = now;
    } else if (uint32_t(now - lcdStageAt) >= FIREBASE_BOOT_WAIT_MS) {
      lcdStage = LCD_BOOT_FB_FAIL;
      lcdStageAt = now;
    }
    return;
  }
  if (lcdStage == LCD_BOOT_FB_OK) {
    writeLcdRows("Berhasil konek", "ke Firebase");
    if (uint32_t(now - lcdStageAt) >= 2000) {
      lcdStage = LCD_BOOT_LEFT_CHECK;
      lcdStageAt = now;
    }
    return;
  }
  if (lcdStage == LCD_BOOT_FB_FAIL) {
    writeLcdRows("Firebase belum", "terhubung");
    if (uint32_t(now - lcdStageAt) >= 2000) {
      lcdStage = LCD_BOOT_LEFT_CHECK;
      lcdStageAt = now;
    }
    return;
  }
  if (lcdStage == LCD_BOOT_LEFT_CHECK) {
    writeLcdRows("Cek koneksi", "ESPKiri...");
    if (state.leftOnline) {
      lcdStage = LCD_BOOT_LEFT_OK;
      lcdStageAt = now;
    } else if (uint32_t(now - lcdStageAt) >= 10000) {
      lcdStage = LCD_BOOT_LEFT_FAIL;
      lcdStageAt = now;
    }
    return;
  }
  if (lcdStage == LCD_BOOT_LEFT_OK) {
    writeLcdRows("ESPKiri berhasil", "terhubung");
    if (uint32_t(now - lcdStageAt) >= 2500) {
      lcdStage = LCD_NORMAL;
      lcdPeriodicAt = now;
      prevLeftOnlineLcd = state.leftOnline;
      prevFbConnectedLcd = fbOk;
    }
    return;
  }
  if (lcdStage == LCD_BOOT_LEFT_FAIL) {
    writeLcdRows("ESPKiri belum", "terdeteksi");
    if (uint32_t(now - lcdStageAt) >= 2500) {
      lcdStage = LCD_NORMAL;
      lcdPeriodicAt = now;
      prevLeftOnlineLcd = state.leftOnline;
      prevFbConnectedLcd = fbOk;
    }
    return;
  }

  if (!prevLeftOnlineLcd && state.leftOnline) {
    setLcdBanner("ESPKiri berhasil", "terhubung", 2500, now);
  } else if (!prevFbConnectedLcd && fbOk) {
    setLcdBanner("Berhasil konek", "ke Firebase", 2500, now);
  }
  prevLeftOnlineLcd = state.leftOnline;
  prevFbConnectedLcd = fbOk;

  if (lcdBannerUntil && int32_t(lcdBannerUntil - now) > 0) {
    writeLcdRows(lcdBannerRow0, lcdBannerRow1);
    return;
  }
  lcdBannerUntil = 0;

  if (!state.leftOnline || !fbOk) {
    uint32_t elapsed = uint32_t(now - lcdPeriodicAt);
    uint32_t leftDur = state.leftOnline ? 0 : 4000;
    uint32_t fbDur = fbOk ? 0 : LINK_NOTICE_MS + LINK_ATTEMPT_MS;
    if (elapsed >= LINK_COOLDOWN_MS) {
      uint32_t inAlert = elapsed - LINK_COOLDOWN_MS;
      if (inAlert < leftDur) {
        if (inAlert < 2000) writeLcdRows("Cek koneksi", "ESPKiri...");
        else writeLcdRows("ESPKiri belum", "terdeteksi");
        return;
      }
      inAlert -= leftDur;
      if (inAlert < fbDur) {
        if (inAlert < LINK_NOTICE_MS) writeLcdRows("Koneksi Firebase", "terputus");
        else writeLcdRows("Mencoba konek ke", "Firebase...");
        return;
      }
      lcdPeriodicAt = now;
    }
  } else {
    lcdPeriodicAt = now;
  }
  writeClimateRows(state);
}

void writeClimateRows(const Snapshot &state) {
  char row0[17], row1[17];
  float avg = state.avg, rh = state.humidityAvg, wxTemp, wxRh;
  bool avgOk = state.validCount > 0 && isfinite(avg), rhOk = isfinite(rh);
  if ((!avgOk || !rhOk) && weatherReading(wxTemp, wxRh)) {
    if (!avgOk) { avg = wxTemp; avgOk = true; }
    if (!rhOk) { rh = wxRh; rhOk = true; }
  }
  float thi = avgOk && rhOk ? aggregateThi(avg, rh) : NAN;
  formatLcdRows(avg, avgOk, rh, rhOk, thi, isfinite(thi), row0, row1);
  writeLcdRows(row0, row1);
}

ControlConfig defaultControl() {
  ControlConfig cfg = {};
  strcpy(cfg.mode, "auto");
  strcpy(cfg.manual, "off");
  strcpy(cfg.autoSource, "threshold");
  cfg.threshold = 30.0f;
  cfg.hysteresis = 1.0f;
  cfg.maxDuration = 120;
  cfg.cooldown = 60;
  cfg.maxCycles = 3;
  strcpy(cfg.legacyStart, "12:00");
  cfg.legacyDuration = 10;
  return cfg;
}

bool usableTemperature(float t) {
  return isfinite(t) && t >= -55.0f && t <= 125.0f && t != 85.0f;
}

bool usableHumidity(float h) {
  return isfinite(h) && h >= 0.0f && h <= 100.0f;
}

uint32_t addAge(uint32_t age, uint32_t elapsed) {
  return elapsed > UINT32_MAX - age ? UINT32_MAX : age + elapsed;
}

void beginHumidity() {
  for (int i = 0; i < 2; i++) {
    pinMode(DHT_PINS[i], INPUT_PULLUP);
    dhtSensors[i].begin();
    dht[i].humidity = dht[i].temperature = NAN;
    Serial.printf("DHT%d DATA GPIO%u\n", i + HUMIDITY_LABEL_BASE, DHT_PINS[i]);
  }
  lastHumidityRead = millis();
}

void serviceHumidity() {
  if (uint32_t(millis() - lastHumidityRead) < HUMIDITY_SAMPLE_MS) return;
  lastHumidityRead = millis();
  for (int i = 0; i < 2; i++) {
    float rh = dhtSensors[i].readHumidity();
    float t = dhtSensors[i].readTemperature();
    dht[i].valid = usableHumidity(rh) && isfinite(t) && t >= -40 && t <= 80;
    if (dht[i].valid) {
      dht[i].humidity = rh;
      dht[i].temperature = t;
      dht[i].sampledAt = millis();
      dht[i].haveSample = true;
    } else {
      Serial.printf("DHT%d gagal; cek DATA/pull-up/daya.\n", i + HUMIDITY_LABEL_BASE);
    }
  }
}

void receiveSample(const uint8_t *mac, const uint8_t *data, int length) {
  if (length != sizeof(WirePacket)) return;
  ReceivedPacket received;
  memcpy(received.mac, mac, 6);
  memcpy(&received.packet, data, sizeof(WirePacket));
  received.receivedAt = millis();
  if (received.packet.magic != PACKET_MAGIC || received.packet.version != PACKET_VERSION ||
      received.packet.type != PACKET_SAMPLE) return;
  xQueueOverwrite(receiveQueue, &received);
}

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onReceive(const esp_now_recv_info_t *info, const uint8_t *data, int length) {
  receiveSample(info->src_addr, data, length);
}
#else
void onReceive(const uint8_t *mac, const uint8_t *data, int length) {
  receiveSample(mac, data, length);
}
#endif

void serviceRadio() {
  ReceivedPacket received;
  if (xQueueReceive(receiveQueue, &received, 0) != pdTRUE) return;
  const WirePacket &packet = received.packet;
  if ((packet.validMask & ~7U) || (packet.humidityValidMask & ~3U) ||
      (packet.validMask && packet.sampleAgeMs > LOCAL_TIMEOUT_MS)) return;
  for (int i = 0; i < 3; i++)
    if ((packet.validMask & (1U << i)) && !usableTemperature(packet.temperature[i])) return;
  for (int i = 0; i < 2; i++)
    if ((packet.humidityValidMask & (1U << i)) && (!usableHumidity(packet.humidity[i]) ||
        !isfinite(packet.dhtTemperature[i]) || packet.dhtTemperature[i] < -40 || packet.dhtTemperature[i] > 80)) return;
  bool configuredMac = false;
  for (int i = 0; i < 6; i++) if (LEFT_MAC[i]) configuredMac = true;
  if (configuredMac && memcmp(LEFT_MAC, received.mac, 6) != 0) return;
  if (leftPaired && memcmp(pairedLeft, received.mac, 6) != 0) return;
  if (!leftPaired) {
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, received.mac, 6);
    peer.channel = 0;
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = false;
    if (esp_now_add_peer(&peer) != ESP_OK) return;
    memcpy(pairedLeft, received.mac, 6);
    leftPaired = true;
    Serial.printf("ESP kiri: %02X:%02X:%02X:%02X:%02X:%02X\n",
      pairedLeft[0], pairedLeft[1], pairedLeft[2], pairedLeft[3], pairedLeft[4], pairedLeft[5]);
  }
  bool newer = !haveLeft || packet.bootId != leftBootId || int32_t(packet.sequence - leftSequence) > 0;
  if (newer) {
    for (int i = 0; i < 3; i++)
      if (packet.validMask & (1U << i)) remoteT[i] = packet.temperature[i];
    remoteMask = packet.validMask;
    remoteHumidityMask = 0;
    for (int i = 0; i < 2; i++) {
      remoteHumidityAgeMs[i] = packet.humidityAgeMs[i];
      if ((packet.humidityValidMask & (1U << i)) && packet.humidityAgeMs[i] < HUMIDITY_LOCAL_TIMEOUT_MS) {
        remoteHumidity[i] = packet.humidity[i];
        remoteDhtTemperature[i] = packet.dhtTemperature[i];
        remoteHumidityMask |= uint8_t(1U << i);
      }
    }
    leftReceivedAt = received.receivedAt;
    leftSampleAge = packet.sampleAgeMs;
    leftBootId = packet.bootId;
    leftSequence = packet.sequence;
    haveLeft = true;
  }
  if (!esp_now_is_peer_exist(pairedLeft)) {
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, pairedLeft, 6);
    peer.channel = 0;
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = false;
    esp_now_add_peer(&peer);
  }
  WirePacket ack = {};
  ack.magic = PACKET_MAGIC;
  ack.version = PACKET_VERSION;
  ack.type = PACKET_ACK;
  ack.bootId = packet.bootId;
  ack.sequence = packet.sequence;
  esp_now_send(pairedLeft, reinterpret_cast<const uint8_t *>(&ack), sizeof(ack));
  if (otaLeftPending) {
    OtaCmdPacket cmd = otaLeftCmd;
    if (esp_now_send(pairedLeft, reinterpret_cast<const uint8_t *>(&cmd), sizeof(cmd)) == ESP_OK) {
      otaLeftPending = false;
      otaLeftSent = true;
      Serial.printf("Perintah OTA dikirim ke ESP kiri: %s\n", cmd.url);
    }
  }
}

void beginConversion() {
  for (int i = 0; i < 3; i++) sensors[i].requestTemperatures();
  conversionStarted = millis();
  converting = true;
}

void scanSensors() {
  for (int i = 0; i < 3; i++) {
    pinMode(SENSOR_PINS[i], INPUT_PULLUP);
    delay(10);
    sensors[i].begin();
    sensors[i].setResolution(12);
    sensors[i].setWaitForConversion(false);
    Serial.printf("S%d GPIO%u: %s\n", i + 1, SENSOR_PINS[i],
      sensors[i].getDeviceCount() ? "terdeteksi" : "tidak terdeteksi");
  }
  lastScan = millis();
}

void serviceSensors() {
  uint32_t now = millis();
  if (converting && uint32_t(now - conversionStarted) >= CONVERSION_MS) {
    localMask = 0;
    for (int i = 0; i < 3; i++) {
      float t = sensors[i].getTempCByIndex(0);
      if (usableTemperature(t)) {
        localT[i] = t;
        localMask |= uint8_t(1U << i);
      }
    }
    sampledAt = millis();
    haveLocal = true;
    converting = false;
  }
  now = millis();
  uint32_t scanInterval = localMask == 7 ? 60000 : 5000;
  if (!converting && uint32_t(now - lastScan) >= scanInterval) scanSensors();
  if (!converting && (!haveLocal || uint32_t(now - sampledAt) >= SAMPLE_MS - CONVERSION_MS))
    beginConversion();
}

void buildSnapshot(Snapshot &out) {
  out = {};
  uint32_t now = millis(), elapsed = now - leftReceivedAt;
  out.leftAgeMs = haveLeft ? addAge(leftSampleAge, elapsed) : UINT32_MAX;
  out.leftOnline = haveLeft && out.leftAgeMs < LEFT_TIMEOUT_MS;
  uint8_t rightFresh = haveLocal && uint32_t(now - sampledAt) < LOCAL_TIMEOUT_MS ? localMask : 0;
  out.validMask = rightFresh | (out.leftOnline ? uint8_t(remoteMask << 3) : 0);
  float sum = 0;
  for (int i = 0; i < 6; i++) {
    out.temperature[i] = i < 3 ? localT[i] : remoteT[i - 3];
    out.temperatureAgeMs[i] = i < 3 ? (haveLocal ? now - sampledAt : UINT32_MAX) : out.leftAgeMs;
    if (out.validMask & (1U << i)) { sum += out.temperature[i]; out.validCount++; }
  }
  out.avg = out.validCount ? sum / out.validCount : NAN;
  out.complete = out.validMask == 63;
  sum = 0;
  for (int i = 0; i < 4; i++) {
    bool valid;
    if (i < 2) {
      out.humidityAgeMs[i] = dht[i].haveSample ? now - dht[i].sampledAt : UINT32_MAX;
      valid = dht[i].valid && out.humidityAgeMs[i] < HUMIDITY_LOCAL_TIMEOUT_MS;
      out.humidity[i] = valid ? dht[i].humidity : NAN;
      out.dhtTemperature[i] = valid ? dht[i].temperature : NAN;
    } else {
      int remote = i - 2;
      out.humidityAgeMs[i] = haveLeft ? addAge(remoteHumidityAgeMs[remote], elapsed) : UINT32_MAX;
      valid = out.leftOnline && (remoteHumidityMask & (1U << remote)) &&
              out.humidityAgeMs[i] < LEFT_TIMEOUT_MS;
      out.humidity[i] = valid ? remoteHumidity[remote] : NAN;
      out.dhtTemperature[i] = valid ? remoteDhtTemperature[remote] : NAN;
    }
    if (valid) {
      out.humidityValidMask |= uint8_t(1U << i);
      out.humidityValidCount++;
      sum += out.humidity[i];
    }
  }
  float weatherT, weatherH;
  out.humidityFromWeather = !out.humidityValidCount && weatherReading(weatherT, weatherH);
  if (out.humidityFromWeather) out.humidityAvg = weatherH;
  else out.humidityAvg = out.humidityValidCount ? sum / out.humidityValidCount : NAN;
  out.thiComplete = out.complete && out.humidityValidMask == 15;
  out.thi = out.validCount && isfinite(out.humidityAvg) ? aggregateThi(out.avg, out.humidityAvg) : NAN;
  out.useThi = control.useThi;
  out.relayOn = relayOn;
  out.capturedAt = now;
  strcpy(out.mode, control.mode);
  strcpy(out.autoSource, control.autoSource);
}

void setRelay(bool on, const char *type, const char *reason, float avg) {
  if (on == relayOn) return;
  relayOn = on;
  digitalWrite(SSR_PIN, (on == SSR_ACTIVE_HIGH) ? HIGH : LOW);
  if (on) sprayStart = millis();
  else lastSprayEnd = millis();
  RelayEvent event = {};
  strlcpy(event.type, type, sizeof(event.type));
  strlcpy(event.reason, reason, sizeof(event.reason));
  event.avg = avg;
  event.capturedAt = millis();
  if (xQueueSend(eventQueue, &event, 0) != pdTRUE)
    Serial.println("Queue event penuh saat Firebase offline; event ini tidak tersimpan.");
  Serial.printf("Relay %s (%s): %s\n", on ? "ON" : "OFF", type, reason);
}

bool parseClock(const char *text, int &minutes) {
  int h, m;
  char trailing;
  if (sscanf(text, "%d:%d%c", &h, &m, &trailing) != 2 || h < 0 || h > 23 || m < 0 || m > 59)
    return false;
  minutes = h * 60 + m;
  return true;
}

bool inWindow(int current, int start, int duration) {
  return duration > 0 && (current - start + 1440) % 1440 < duration;
}

bool schedActiveNow() {
  time_t now = time(nullptr);
  if (now < 1700000000) return false;
  struct tm local;
  localtime_r(&now, &local);
  int current = local.tm_hour * 60 + local.tm_min;
  if (control.slotCount > 0) {
    for (int i = 0; i < control.slotCount; i++) {
      int year, month, day, start;
      char trailing;
      if (sscanf(control.slots[i].date, "%d-%d-%d%c", &year, &month, &day, &trailing) != 3) continue;
      if (!parseClock(control.slots[i].start, start)) continue;
      struct tm begin = {};
      begin.tm_year = year - 1900; begin.tm_mon = month - 1; begin.tm_mday = day;
      begin.tm_hour = start / 60; begin.tm_min = start % 60; begin.tm_isdst = -1;
      time_t t0 = mktime(&begin);
      if (begin.tm_year != year - 1900 || begin.tm_mon != month - 1 || begin.tm_mday != day) continue;
      if (now >= t0 && now < t0 + control.slots[i].duration * 60) return true;
    }
    return false;
  }
  int start;
  return control.legacySchedule && parseClock(control.legacyStart, start) &&
    inWindow(current, start, control.legacyDuration);
}

void applyLogic(const Snapshot &state) {
  time_t now = time(nullptr);
  CycleEnv env = {};
  env.nowMs = millis(); env.epochMs = int64_t(now) * 1000; env.clockReady = now >= 1700000000;
  env.maxCycles = control.maxCycles; env.maxDurationS = control.maxDuration; env.cooldownS = control.cooldown;
  env.manualMode = !strcmp(control.mode, "manual"); env.manualOn = !strcmp(control.manual, "on");
  env.autoSchedule = !strcmp(control.autoSource, "schedule"); env.scheduleActive = state.scheduleOn;
  env.thiBasis = control.useThi; env.completeTemp = state.validCount > 0;
  env.completeThi = isfinite(state.thi);
  env.manualOffEdge = manualOffEdge; manualOffEdge = false;
  env.value = control.useThi ? state.thi : state.avg; env.threshold = control.threshold;
  CycleOut result = cycleStep(cycleState, env, saveCycle);
  if (result.type && !strcmp(result.type, "manual_off")) manualOffNoticeUntil = millis() + 3000;
  if (result.relayOn != relayOn) setRelay(result.relayOn, result.type, result.reason, state.avg);
}

String devPath(const char *leaf) {
  return String(DATABASE_URL) + "/devices/" + DEVICE_ID + "/" + leaf + ".json?auth=" + DATABASE_SECRET;
}

bool fbRequest(const char *path, const String &payload, bool post) {
  if (WiFi.status() != WL_CONNECTED) return false;
  http.setConnectTimeout(FIREBASE_TIMEOUT_MS);
  http.setTimeout(FIREBASE_TIMEOUT_MS);
  http.setReuse(true);
  if (!http.begin(tls, devPath(path))) {
    tls.stop();
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  int code = post ? http.POST(payload) : http.PUT(payload);
  http.end();
  if (code < 200 || code >= 300) {
    Serial.printf("Firebase %s gagal: %d\n", path, code);
    tls.stop();
    return false;
  }
  return true;
}

void recordFirebaseResult(bool ok) {
  if (ok) {
    fbLastOkAt = millis();
    fbConnectedFlag = true;
  } else if (uint32_t(millis() - fbLastOkAt) >= FIREBASE_OFFLINE_MS) {
    fbConnectedFlag = false;
  }
}

bool fbWrite(const char *path, const String &payload, bool post = false, bool retry = true) {
  bool ok = fbRequest(path, payload, post) || (!post && retry && fbRequest(path, payload, post));
  recordFirebaseResult(ok);
  return ok;
}

String fbGet(const char *path) {
  if (WiFi.status() != WL_CONNECTED) return "";
  http.setConnectTimeout(FIREBASE_TIMEOUT_MS);
  http.setTimeout(FIREBASE_TIMEOUT_MS);
  http.setReuse(true);
  if (!http.begin(tls, devPath(path))) {
    tls.stop();
    return "";
  }
  int code = http.GET();
  String body = code == 200 ? http.getString() : "";
  http.end();
  if (code != 200) {
    Serial.printf("Firebase GET %s gagal: %d\n", path, code);
    tls.stop();
  }
  recordFirebaseResult(code == 200);
  return body;
}

bool fetchWeather() {
  WiFiClient plain;
  HTTPClient wx;
  char url[192];
  snprintf(url, sizeof(url), "http://api.openweathermap.org/data/2.5/weather?lat=%.7f&lon=%.7f&units=metric&appid=%s",
    BARN_LAT, BARN_LON, OPENWEATHER_KEY);
  wx.setConnectTimeout(FIREBASE_TIMEOUT_MS);
  wx.setTimeout(FIREBASE_TIMEOUT_MS);
  if (!wx.begin(plain, url)) return false;
  int code = wx.GET();
  String body = code == 200 ? wx.getString() : "";
  wx.end();
  if (code != 200) {
    Serial.printf("OpenWeather gagal: %d\n", code);
    return false;
  }
  JsonDocument doc;
  if (deserializeJson(doc, body)) return false;
  float temp = doc["main"]["temp"] | NAN;
  float rh = doc["main"]["humidity"] | NAN;
  if (!isfinite(temp) || !isfinite(rh) || rh < 0 || rh > 100) return false;
  portENTER_CRITICAL(&weatherMux);
  weatherTemp = temp;
  weatherRh = rh;
  weatherAt = millis();
  weatherValid = true;
  portEXIT_CRITICAL(&weatherMux);
  return true;
}

int64_t measuredTimestamp(uint32_t capturedAt) {
  time_t now = time(nullptr);
  return now < 1700000000 ? 0 : int64_t(now) * 1000 - uint32_t(millis() - capturedAt);
}

void fillHumidity(JsonDocument &doc, const Snapshot &state) {
  JsonArray ages = doc["humidityAgeMs"].to<JsonArray>();
  for (int i = 0; i < 4; i++) {
    char key[4];
    snprintf(key, sizeof(key), "h%d", i + 1);
    if (state.humidityValidMask & (1U << i)) doc[key] = state.humidity[i];
    else doc[key] = nullptr;
    snprintf(key, sizeof(key), "d%d", i + 1);
    if (state.humidityValidMask & (1U << i)) doc[key] = state.dhtTemperature[i];
    else doc[key] = nullptr;
    if (state.humidityAgeMs[i] == UINT32_MAX) ages.add(nullptr);
    else ages.add(state.humidityAgeMs[i]);
  }
  if (isfinite(state.humidityAvg)) doc["humidityAvg"] = state.humidityAvg;
  else doc["humidityAvg"] = nullptr;
  if (state.humidityFromWeather) doc["humiditySource"] = "openweather";
  else if (state.humidityValidCount) doc["humiditySource"] = "dht";
  else doc["humiditySource"] = nullptr;
  doc["humidityValidMask"] = state.humidityValidMask;
  doc["humidityValidCount"] = state.humidityValidCount;
  doc["humidityComplete"] = state.humidityValidMask == 15;
}

void fillTelemetry(JsonDocument &doc, const Snapshot &state) {
  doc["schemaVersion"] = 3;
  doc["controlPolicyVersion"] = CONTROL_CAPABILITY_VERSION;
  doc["ntpValid"] = state.cycleClock;
  if (state.cycleClock && state.cycle.day[0]) doc["cycleDay"] = state.cycle.day; else doc["cycleDay"] = nullptr;
  doc["cyclesToday"] = state.cycle.cyclesToday;
  doc["cyclePhase"] = cyclePhaseName(CyclePhase(state.cycle.phase));
  if (state.cycleRemain >= 0) doc["cycleRemainSec"] = state.cycleRemain; else doc["cycleRemainSec"] = nullptr;
  const char *source = cycleSourceName(state.cycleSource);
  if (source) doc["cycleSource"] = source; else doc["cycleSource"] = nullptr;
  doc["sprayStartedTs"] = state.cycle.sprayStartedTs;
  doc["cooldownUntilTs"] = state.cycleClock ? state.cycle.cooldownUntilTs : 0;
  doc["controlBasis"] = state.useThi ? "thi" : "temperature";
  doc["thiComplete"] = state.thiComplete;
  if (isfinite(state.thi)) doc["thi"] = state.thi;
  else doc["thi"] = nullptr;
  JsonArray ages = doc["temperatureAgeMs"].to<JsonArray>();
  for (int i = 0; i < 6; i++) {
    char key[4];
    snprintf(key, sizeof(key), "t%d", i + 1);
    doc[key] = state.temperature[i];
    if (state.temperatureAgeMs[i] == UINT32_MAX) ages.add(nullptr);
    else ages.add(state.temperatureAgeMs[i]);
  }
  if (state.validCount) doc["avg"] = state.avg;
  else doc["avg"] = nullptr;
  doc["ssr"] = state.relayOn ? 1 : 0;
  doc["sch"] = state.scheduleOn ? 1 : 0;
  doc["n"] = 6;
  doc["validCount"] = state.validCount;
  doc["validMask"] = state.validMask;
  doc["complete"] = state.complete;
  doc["leftOnline"] = state.leftOnline;
  if (state.leftAgeMs == UINT32_MAX) doc["leftAgeMs"] = nullptr;
  else doc["leftAgeMs"] = state.leftAgeMs;
  doc["mode"] = state.mode;
  doc["autoSrc"] = state.autoSource;
  doc["measuredTs"] = measuredTimestamp(state.capturedAt);
  doc["ts"][".sv"] = "timestamp";
  fillHumidity(doc, state);
}

void sendTelemetry(const Snapshot &state) {
  JsonDocument doc;
  fillTelemetry(doc, state);
  doc["rssi"] = WiFi.RSSI();
  doc["heap"] = ESP.getFreeHeap();
  String body;
  serializeJson(doc, body);
  if (fbWrite("telemetry/latest", body, false, false)) Serial.println("[Firebase] Telemetry OK");
}

bool sendLog(const Snapshot &state) {
  JsonDocument doc;
  fillTelemetry(doc, state);
  String body;
  serializeJson(doc, body);
  return fbWrite("telemetry/log", body, true);
}

void sendStatus(const Snapshot &state) {
  JsonDocument doc;
  doc["online"] = true;
  doc["lastSeen"][".sv"] = "timestamp";
  doc["ip"] = WiFi.localIP().toString();
  doc["fw"] = FW_VERSION;
  doc["controlPolicyVersion"] = CONTROL_CAPABILITY_VERSION;
  doc["controlBasis"] = state.useThi ? "thi" : "temperature";
  doc["thiComplete"] = state.thiComplete;
  if (isfinite(state.thi)) doc["thi"] = state.thi;
  else doc["thi"] = nullptr;
  doc["leftOnline"] = state.leftOnline;
  doc["validCount"] = state.validCount;
  doc["validMask"] = state.validMask;
  doc["complete"] = state.complete;
  doc["ssr"] = state.relayOn ? 1 : 0;
  doc["channel"] = WiFi.channel();
  doc["ssid"] = WiFi.SSID();
  JsonArray saved = doc["wifiSaved"].to<JsonArray>();
  for (int i = 0; i < wifiStore.count; i++) saved.add(wifiStore.list[i].ssid);
  doc["measuredTs"] = measuredTimestamp(state.capturedAt);
  fillHumidity(doc, state);
  String body;
  serializeJson(doc, body);
  fbWrite("status", body);
}

int commandFreshness(JsonObjectConst cmd) {
  time_t nowSec = time(nullptr);
  if (nowSec < 1700000000) return -1;
  double ageMs = double(nowSec) * 1000.0 - (cmd["at"] | 0.0);
  return fabs(ageMs) < double(WIFI_RESET_MAX_AGE_MS) ? 1 : 0;
}

void handleWifiResetCommand(JsonObjectConst cmd) {
  const char *id = cmd["id"] | "";
  if (!id[0] || strlen(id) >= sizeof(lastWifiResetId) || !strcmp(id, lastWifiResetId)) {
    fbWrite("commands/wifiReset", "null");
    return;
  }
  int freshness = commandFreshness(cmd);
  if (freshness < 0) return;
  bool fresh = freshness > 0;
  JsonDocument ack;
  ack["id"] = id;
  ack["result"] = fresh ? "accepted" : "expired";
  ack["ssid"] = WiFi.SSID();
  ack["ts"][".sv"] = "timestamp";
  String ackBody;
  serializeJson(ack, ackBody);
  if (!fbWrite("commands/wifiResetAck", ackBody)) return;
  strlcpy(lastWifiResetId, id, sizeof(lastWifiResetId));
  fbWrite("commands/wifiReset", "null");
  if (fresh) {
    Serial.println("Reset Wi-Fi diminta dari dashboard.");
    wifiResetRequested = true;
  }
}

bool writeWifiResult(const char *id, const char *action, const char *result, const char *ssid, const char *reason) {
  JsonDocument doc;
  doc["id"] = id;
  doc["action"] = action;
  doc["result"] = result;
  doc["ssid"] = ssid;
  doc["reason"] = reason;
  doc["ts"][".sv"] = "timestamp";
  String body;
  serializeJson(doc, body);
  return fbWrite("commands/wifiResult", body);
}

bool savedWifiPass(const char *ssid, char *out, size_t size) {
  for (int i = 0; i < wifiStore.count; i++) {
    if (!strcmp(wifiStore.list[i].ssid, ssid)) {
      strlcpy(out, wifiStore.list[i].pass, size);
      return true;
    }
  }
  return false;
}

void handleWifiCommand(JsonObjectConst cmd) {
  const char *id = cmd["id"] | "";
  if (!id[0] || strlen(id) >= sizeof(lastWifiCommandId) || !strcmp(id, lastWifiCommandId)) {
    fbWrite("commands/wifi", "null");
    return;
  }
  int freshness = commandFreshness(cmd);
  if (freshness < 0) return;
  const char *action = cmd["action"] | "";
  const char *ssid = cmd["ssid"] | "";
  strlcpy(lastWifiCommandId, id, sizeof(lastWifiCommandId));
  fbWrite("commands/wifi", "null");
  if (!freshness) {
    writeWifiResult(id, action, "expired", ssid, "");
    return;
  }
  if (remoteScanRequested || remoteScanActive || remoteConnectRequested || remoteConnectActive || remoteResultReady) {
    writeWifiResult(id, action, "busy", ssid, "ESP masih memproses perintah Wi-Fi sebelumnya");
    return;
  }
  if (!strcmp(action, "scan")) {
    strlcpy(remoteCommandId, id, sizeof(remoteCommandId));
    remoteScanRequested = true;
    return;
  }
  size_t ssidLength = strlen(ssid);
  if (strcmp(action, "connect") || !ssidLength || ssidLength > 32) {
    writeWifiResult(id, action, "fail", ssid, "Perintah tidak valid");
    return;
  }
  RemoteWifiCred cred = {};
  strlcpy(cred.ssid, ssid, sizeof(cred.ssid));
  if (cmd["pass"].is<const char *>()) {
    const char *pass = cmd["pass"];
    if (strlen(pass) > 64) {
      writeWifiResult(id, action, "fail", ssid, "Password terlalu panjang");
      return;
    }
    strlcpy(cred.pass, pass, sizeof(cred.pass));
  } else if (!savedWifiPass(ssid, cred.pass, sizeof(cred.pass))) {
    writeWifiResult(id, action, "fail", ssid, "Wi-Fi belum tersimpan; masukkan password");
    return;
  }
  if (!writeWifiResult(id, action, "connecting", ssid, "")) return;
  remoteConnectCred = cred;
  strlcpy(remoteCommandId, id, sizeof(remoteCommandId));
  remoteConnectRequested = true;
  Serial.printf("Pindah Wi-Fi ke %s diminta dari dashboard.\n", cred.ssid);
}

void pollCommands() {
  String body = fbGet("commands");
  if (!body.length() || body == "null") return;
  JsonDocument doc;
  if (deserializeJson(doc, body) || !doc.is<JsonObject>()) return;
  if (!doc["wifiReset"].isNull()) handleWifiResetCommand(doc["wifiReset"].as<JsonObjectConst>());
  if (!doc["wifi"].isNull()) handleWifiCommand(doc["wifi"].as<JsonObjectConst>());
}

bool sendEvent(const RelayEvent &event) {
  JsonDocument doc;
  doc["type"] = event.type;
  doc["reason"] = event.reason;
  if (isfinite(event.avg)) doc["avg"] = event.avg;
  doc["measuredTs"] = measuredTimestamp(event.capturedAt);
  doc["ts"][".sv"] = "timestamp";
  String body;
  serializeJson(doc, body);
  return fbWrite("events", body, true);
}

bool parseControl(const String &body, ControlConfig &out) {
  JsonDocument doc;
  if (deserializeJson(doc, body) || !doc.is<JsonObject>()) return false;
  const char *mode = doc["mode"] | "auto";
  const char *manual = doc["manualSsr"] | "off";
  bool legacy = doc["schOn"].is<bool>() ? doc["schOn"].as<bool>() : doc["schOn"].as<int>() != 0;
  int version = doc["controlPolicyVersion"] | 0;
  bool policyV2 = version == 2 || version == 3;
  const char *basis = doc["controlBasis"] | "temperature";
  if ((version && !policyV2) ||
      (strcmp(basis,"temperature") && strcmp(basis,"thi")) || (!policyV2 && !strcmp(basis,"thi"))) return false;
  String prefix = !strcmp(basis,"thi") ? "thi" : "temp";
  const char *source = policyV2 ? (doc[prefix+"AutoSrc"] | "threshold") : (doc["autoSrc"] | (legacy ? "schedule" : "threshold"));
  if ((strcmp(mode, "auto") && strcmp(mode, "manual")) ||
      (strcmp(manual, "on") && strcmp(manual, "off")) ||
      (strcmp(source, "threshold") && strcmp(source, "schedule"))) return false;
  out = defaultControl();
  out.useThi = !strcmp(basis,"thi");
  strlcpy(out.mode, mode, sizeof(out.mode));
  strlcpy(out.manual, manual, sizeof(out.manual));
  strlcpy(out.autoSource, source, sizeof(out.autoSource));
  out.threshold = policyV2 ? (doc[prefix+"Threshold"] | (out.useThi ? 72.0f : 30.0f)) : (doc["threshold"] | 30.0f);
  out.maxDuration = policyV2 ? (doc[prefix+"MaxDuration"] | 120) : (doc["maxDuration"] | 120);
  out.cooldown = policyV2 ? (doc[prefix+"Cooldown"] | 60) : (doc["cooldown"] | 60);
  out.slotCount = policyV2 ? (doc[prefix+"SchN"] | 0) : (doc["schN"] | 0);
  out.maxCycles = doc["maxCyclesPerDay"] | 3;
  out.legacySchedule = !policyV2 && legacy;
  out.legacyDuration = doc["schDur"] | 10;
  strlcpy(out.legacyStart, doc["schStart"] | "12:00", sizeof(out.legacyStart));
  if (!isfinite(out.threshold) || out.threshold < (out.useThi ? 0 : -55) || out.threshold > (out.useThi ? 120 : 125) ||
      out.maxDuration < 1 || out.maxDuration > 10800 || out.maxCycles < 1 || out.maxCycles > 100 ||
      out.cooldown < 0 || out.cooldown > 86400 || out.slotCount < 0 || out.slotCount > MAX_SLOTS ||
      out.legacyDuration < 1 || out.legacyDuration > 180) return false;
  for (int i = 0; i < out.slotCount; i++) {
    char key[16];
    snprintf(key, sizeof(key), "sch%dDate", i + 1);
    strlcpy(out.slots[i].date, doc[policyV2 ? prefix+"S"+String(key).substring(1) : String(key)] | "", sizeof(out.slots[i].date));
    snprintf(key, sizeof(key), "sch%dStart", i + 1);
    strlcpy(out.slots[i].start, doc[policyV2 ? prefix+"S"+String(key).substring(1) : String(key)] | "", sizeof(out.slots[i].start));
    snprintf(key, sizeof(key), "sch%dDur", i + 1);
    out.slots[i].duration = doc[policyV2 ? prefix+"S"+String(key).substring(1) : String(key)] | 10;
    if (out.slots[i].duration < 1 || out.slots[i].duration > 180) return false;
  }
  return true;
}

void createDefaultControl() {
  JsonDocument doc;
  doc["mode"] = "auto";
  doc["controlPolicyVersion"] = CONTROL_POLICY_VERSION;
  doc["controlBasis"] = "temperature";
  doc["tempThreshold"] = 30.0; doc["thiThreshold"] = 72.0;
  doc["maxCyclesPerDay"] = 3;
  doc["tempMaxDuration"] = doc["thiMaxDuration"] = 120;
  doc["tempCooldown"] = doc["thiCooldown"] = 60;
  doc["tempAutoSrc"] = doc["thiAutoSrc"] = "threshold";
  doc["tempSchN"] = doc["thiSchN"] = 0;
  doc["manualSsr"] = "off";
  doc["updatedBy"] = "espkanan_FINAL";
  String body;
  serializeJson(doc, body);
  fbWrite("control", body);
}

bool usableStationMac(const uint8_t *mac) {
  if (mac[0] & 1U) return false;
  for (int i = 0; i < 6; i++) if (mac[i] != 0) return true;
  return false;
}

void printPairingInfo() {
  uint8_t mac[6] = {};
  const char *source = "STA driver";
  esp_err_t result = esp_wifi_get_mac(WIFI_IF_STA, mac);
  if (result != ESP_OK || !usableStationMac(mac)) {
    source = "chip-derived STA";
    result = esp_read_mac(mac, ESP_MAC_WIFI_STA);
  }
  if (result != ESP_OK || !usableStationMac(mac)) {
    Serial.printf("GAGAL membaca MAC STA (kode=%d); jangan salin MAC nol ke kiri.\n", int(result));
    return;
  }
  Serial.printf("MAC STA ESP KANAN: %02X:%02X:%02X:%02X:%02X:%02X (%s)\n",
    mac[0], mac[1], mac[2], mac[3], mac[4], mac[5], source);
  Serial.printf("Salin ke espkiri_FINAL: const uint8_t RIGHT_MAC[6] = "
    "{0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X};\n",
    mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  uint8_t channel = 0;
  wifi_second_chan_t secondary;
  if (esp_wifi_get_channel(&channel, &secondary) == ESP_OK)
    Serial.printf("Kanal radio kanan saat ini: %u | konfigurasi ESPNOW_CHANNEL: %u. "
      "Kiri dan router harus memakai kanal yang sama.\n", channel, ESPNOW_CHANNEL);
}

#include "PortalHtml.h"

void onWifiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    lastDisconnectReason = info.wifi_sta_disconnected.reason;
  }
}

const char *mapDisconnectReason(uint8_t reason) {
  if (reason == 201) return "SSID tidak ditemukan";
  if (reason == 2 || reason == 15 || reason == 202 || reason == 204)
    return "Password salah atau ditolak";
  return "Timeout koneksi Wi-Fi";
}

void saveWifiStore() {
  wifiStore.magic = WIFI_STORE_MAGIC;
  wifiPrefs.putBytes("store", &wifiStore, sizeof(wifiStore));
}

void loadWifiStore() {
  bool ok = wifiPrefs.begin("wifi-cfg", false);
  size_t storedLength = ok && wifiPrefs.isKey("store") ? wifiPrefs.getBytesLength("store") : 0;
  bool valid = storedLength == sizeof(wifiStore) &&
    wifiPrefs.getBytes("store", &wifiStore, sizeof(wifiStore)) == sizeof(wifiStore) &&
    wifiStore.magic == WIFI_STORE_MAGIC && wifiStore.count <= MAX_SAVED_WIFI;
  if (!valid && storedLength == sizeof(LegacyWifiStore)) {
    LegacyWifiStore legacy = {};
    if (wifiPrefs.getBytes("store", &legacy, sizeof(legacy)) == sizeof(legacy) &&
        legacy.magic == WIFI_STORE_MAGIC && legacy.count <= LEGACY_SAVED_WIFI) {
      wifiStore = {};
      wifiStore.count = legacy.count;
      memcpy(wifiStore.list, legacy.list, sizeof(legacy.list));
      saveWifiStore();
      valid = true;
    }
  }
  if (!valid) {
    wifiStore = {};
    wifiStore.magic = WIFI_STORE_MAGIC;
    if (strlen(WIFI_SSID) > 0 && strcmp(WIFI_SSID, "GANTI_WIFI_SSID") != 0) {
      strlcpy(wifiStore.list[0].ssid, WIFI_SSID, sizeof(wifiStore.list[0].ssid));
      strlcpy(wifiStore.list[0].pass, WIFI_PASSWORD, sizeof(wifiStore.list[0].pass));
      wifiStore.count = 1;
    }
    if (ok) saveWifiStore();
  }
}

void promoteWifiCred(const char *ssid, const char *pass) {
  if (!ssid || !ssid[0]) return;
  int idx = -1;
  for (int i = 0; i < wifiStore.count; i++) {
    if (strcmp(wifiStore.list[i].ssid, ssid) == 0) {
      idx = i;
      break;
    }
  }
  WifiCred entry = {};
  strlcpy(entry.ssid, ssid, sizeof(entry.ssid));
  strlcpy(entry.pass, pass ? pass : "", sizeof(entry.pass));
  if (idx == 0 && strcmp(wifiStore.list[0].pass, entry.pass) == 0) return;
  int limit = idx >= 0 ? idx : (wifiStore.count < MAX_SAVED_WIFI ? wifiStore.count : MAX_SAVED_WIFI - 1);
  for (int i = limit; i > 0; i--) {
    wifiStore.list[i] = wifiStore.list[i - 1];
  }
  wifiStore.list[0] = entry;
  if (idx < 0 && wifiStore.count < MAX_SAVED_WIFI) wifiStore.count++;
  saveWifiStore();
}

bool forgetWifiCred(const char *ssid) {
  if (!ssid || !ssid[0]) return false;
  int idx = -1;
  for (int i = 0; i < wifiStore.count; i++) {
    if (strcmp(wifiStore.list[i].ssid, ssid) == 0) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return false;
  for (int i = idx; i + 1 < wifiStore.count; i++) {
    wifiStore.list[i] = wifiStore.list[i + 1];
  }
  wifiStore.count--;
  memset(&wifiStore.list[wifiStore.count], 0, sizeof(WifiCred));
  saveWifiStore();
  return true;
}

void handleRoot() {
  webServer.send_P(200, "text/html; charset=utf-8", PORTAL_HTML);
}

void handleRedirect() {
  webServer.sendHeader("Location", "http://192.168.4.1/", true);
  webServer.send(302, "text/plain", "");
}

void handleStatus() {
  JsonDocument doc;
  bool connected = WiFi.status() == WL_CONNECTED;
  doc["connected"] = connected;
  doc["ssid"] = connected ? WiFi.SSID() : "";
  doc["ip"] = connected ? WiFi.localIP().toString() : "";
  doc["channel"] = WiFi.channel();
  doc["apActive"] = bool(apActive);
  JsonArray saved = doc["saved"].to<JsonArray>();
  for (int i = 0; i < wifiStore.count; i++) saved.add(wifiStore.list[i].ssid);
  const char *st = portalState == PORTAL_CONNECTING ? "connecting" :
                   portalState == PORTAL_OK ? "ok" :
                   portalState == PORTAL_FAIL ? "fail" : "idle";
  doc["connectState"] = st;
  doc["failReason"] = portalFailReason;
  doc["newIp"] = portalNewIp;
  doc["newChannel"] = portalNewChannel;
  doc["fw"] = FW_VERSION;
  doc["leftOnline"] = haveLeft && (addAge(leftSampleAge, millis() - leftReceivedAt) < LEFT_TIMEOUT_MS);
  doc["otaLeftPending"] = bool(otaLeftPending);
  doc["otaLeftSent"] = bool(otaLeftSent);
  String out;
  serializeJson(doc, out);
  webServer.send(200, "application/json", out);
}

void appendScanResults(JsonArray arr, int n, size_t maxNetworks) {
  int indices[32];
  int count = n < 32 ? n : 32;
  for (int i = 0; i < count; i++) indices[i] = i;
  for (int i = 0; i < count; i++) {
    for (int j = i + 1; j < count; j++) {
      if (WiFi.RSSI(indices[j]) > WiFi.RSSI(indices[i])) {
        int tmp = indices[i];
        indices[i] = indices[j];
        indices[j] = tmp;
      }
    }
  }
  for (int i = 0; i < count && arr.size() < maxNetworks; i++) {
    String s = WiFi.SSID(indices[i]);
    if (!s.length()) continue;
    bool dup = false;
    for (JsonObject item : arr) {
      if (item["ssid"] == s) { dup = true; break; }
    }
    if (dup) continue;
    JsonObject obj = arr.add<JsonObject>();
    obj["ssid"] = s;
    obj["rssi"] = WiFi.RSSI(indices[i]);
    obj["secured"] = WiFi.encryptionType(indices[i]) != WIFI_AUTH_OPEN;
  }
}

void handleScanGet() {
  int n = WiFi.scanComplete();
  JsonDocument doc;
  if (n == -2) {
    WiFi.scanNetworks(true);
    doc["scanning"] = true;
    doc["networks"].to<JsonArray>();
  } else if (n == -1) {
    doc["scanning"] = true;
    doc["networks"].to<JsonArray>();
  } else {
    doc["scanning"] = false;
    appendScanResults(doc["networks"].to<JsonArray>(), n, 32);
    WiFi.scanDelete();
  }
  String out;
  serializeJson(doc, out);
  webServer.send(200, "application/json", out);
}

void handleScanPost() {
  if (WiFi.scanComplete() != -1) {
    WiFi.scanDelete();
    WiFi.scanNetworks(true);
  }
  webServer.send(200, "application/json", "{\"scanning\":true}");
}

bool parseCredBody(String &ssidOut, String &passOut) {
  if (webServer.hasArg("plain") && webServer.arg("plain").length()) {
    JsonDocument doc;
    if (!deserializeJson(doc, webServer.arg("plain")) && doc.is<JsonObject>()) {
      ssidOut = doc["ssid"] | "";
      passOut = doc["password"] | "";
      return true;
    }
  }
  if (webServer.hasArg("ssid")) {
    ssidOut = webServer.arg("ssid");
    passOut = webServer.arg("password");
    return true;
  }
  return false;
}

void handleConnectPost() {
  String ssid, pass;
  if (!parseCredBody(ssid, pass)) {
    webServer.send(400, "application/json", "{\"error\":\"bad_request\"}");
    return;
  }
  ssid.trim();
  if (!ssid.length() || ssid.length() > 32 || pass.length() > 64) {
    webServer.send(400, "application/json", "{\"error\":\"invalid_length\"}");
    return;
  }
  remoteConnectActive = false;
  beginWifiConnect(ssid.c_str(), pass.c_str());
  webServer.send(200, "application/json", "{\"started\":true}");
}

void beginWifiConnect(const char *ssid, const char *pass) {
  hadPrevCred = false;
  if (WiFi.status() == WL_CONNECTED) {
    String cur = WiFi.SSID();
    for (int i = 0; i < wifiStore.count; i++) {
      if (cur == wifiStore.list[i].ssid) {
        strlcpy(prevSsid, wifiStore.list[i].ssid, sizeof(prevSsid));
        strlcpy(prevPass, wifiStore.list[i].pass, sizeof(prevPass));
        hadPrevCred = true;
        break;
      }
    }
  }
  strlcpy(pendingSsid, ssid, sizeof(pendingSsid));
  strlcpy(pendingPass, pass, sizeof(pendingPass));
  portalFailReason[0] = '\0';
  portalNewIp[0] = '\0';
  portalNewChannel = 0;
  lastDisconnectReason = 0;
  portalConnecting = true;
  portalState = PORTAL_CONNECTING;
  portalConnectStart = millis();
  WiFi.disconnect(false, false);
  WiFi.begin(pendingSsid, pendingPass);
}

void publishRemoteResult(JsonDocument &doc) {
  doc["id"] = remoteCommandId;
  doc["ts"][".sv"] = "timestamp";
  serializeJson(doc, remoteResultJson, sizeof(remoteResultJson));
  remoteResultReady = true;
}

void publishRemoteScan(int n) {
  JsonDocument doc;
  doc["action"] = "scan";
  doc["result"] = n >= 0 ? "ok" : "fail";
  appendScanResults(doc["networks"].to<JsonArray>(), n > 0 ? n : 0, 15);
  publishRemoteResult(doc);
}

void publishRemoteConnect(bool ok) {
  JsonDocument doc;
  doc["action"] = "connect";
  doc["result"] = ok ? "ok" : "fail";
  doc["ssid"] = pendingSsid;
  doc["reason"] = ok ? "" : portalFailReason;
  doc["fallback"] = ok ? "" : (hadPrevCred ? prevSsid : "");
  publishRemoteResult(doc);
  remoteConnectActive = false;
}

void handleForgetPost() {
  String ssid, pass;
  if (!parseCredBody(ssid, pass)) {
    webServer.send(400, "application/json", "{\"error\":\"bad_request\"}");
    return;
  }
  ssid.trim();
  bool removed = forgetWifiCred(ssid.c_str());
  if (removed && WiFi.status() == WL_CONNECTED && WiFi.SSID() == ssid) {
    WiFi.disconnect(false, false);
  }
  webServer.send(200, "application/json", removed ? "{\"ok\":true}" : "{\"ok\":false}");
}

bool checkOtaAuth() {
  if (!strlen(OTA_PASSWORD) || strcmp(OTA_PASSWORD, "GANTI_OTA_PASSWORD") == 0) return false;
  return webServer.hasHeader("X-OTA-Token") && webServer.header("X-OTA-Token") == OTA_PASSWORD;
}

void handleOtaUpload() {
  HTTPUpload &upload = webServer.upload();
  if (upload.status == UPLOAD_FILE_START) {
    otaAuthorized = checkOtaAuth();
    otaOk = false;
    if (!otaAuthorized) return;
    otaInProgress = true;
    relayOn = false;
    digitalWrite(SSR_PIN, SSR_ACTIVE_HIGH ? LOW : HIGH);
    writeLcdRows("OTA Update...", "Jangan matikan!");
    Serial.printf("OTA mulai: %s\n", upload.filename.c_str());
    if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
      Update.printError(Serial);
      otaInProgress = false;
    }
  } else if (upload.status == UPLOAD_FILE_WRITE) {
    if (otaAuthorized && otaInProgress) {
      if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) {
        Update.printError(Serial);
        otaInProgress = false;
      }
    }
    vTaskDelay(1);
  } else if (upload.status == UPLOAD_FILE_END) {
    if (otaAuthorized && otaInProgress) {
      otaOk = Update.end(true);
      if (!otaOk) Update.printError(Serial);
      else Serial.printf("OTA selesai: %u byte\n", upload.totalSize);
    }
  } else if (upload.status == UPLOAD_FILE_ABORTED) {
    if (otaInProgress) Update.abort();
    otaInProgress = false;
    otaOk = false;
  }
}

void handleOtaFinish() {
  if (!otaAuthorized) {
    webServer.send(401, "application/json", "{\"error\":\"unauthorized\"}");
    return;
  }
  if (otaOk) {
    webServer.send(200, "application/json", "{\"ok\":true,\"restarting\":true}");
    delay(400);
    ESP.restart();
    return;
  }
  otaInProgress = false;
  webServer.send(500, "application/json", "{\"error\":\"ota_failed\"}");
}

void handleOtaLeftPost() {
  if (!checkOtaAuth()) {
    webServer.send(401, "application/json", "{\"error\":\"unauthorized\"}");
    return;
  }
  JsonDocument doc;
  if (!webServer.hasArg("plain") || deserializeJson(doc, webServer.arg("plain")) || !doc.is<JsonObject>()) {
    webServer.send(400, "application/json", "{\"error\":\"bad_request\"}");
    return;
  }
  const char *url = doc["url"] | "";
  const char *ssid = doc["ssid"] | "";
  const char *pass = doc["pass"] | "";
  if (!strlen(url) || strncmp(url, "http://", 7) != 0 || strlen(url) >= sizeof(otaLeftCmd.url)) {
    webServer.send(400, "application/json", "{\"error\":\"invalid_url\"}");
    return;
  }
  if (!strlen(ssid)) {
    if (wifiStore.count > 0 && wifiStore.list[0].ssid[0]) {
      ssid = wifiStore.list[0].ssid;
      pass = wifiStore.list[0].pass;
    } else {
      webServer.send(400, "application/json", "{\"error\":\"missing_wifi_cred\"}");
      return;
    }
  }
  otaLeftCmd = {};
  otaLeftCmd.magic = PACKET_MAGIC;
  otaLeftCmd.version = PACKET_VERSION;
  otaLeftCmd.type = PACKET_OTA_CMD;
  otaLeftCmd.seq = ++otaLeftSeq;
  strlcpy(otaLeftCmd.ssid, ssid, sizeof(otaLeftCmd.ssid));
  strlcpy(otaLeftCmd.pass, pass, sizeof(otaLeftCmd.pass));
  strlcpy(otaLeftCmd.url, url, sizeof(otaLeftCmd.url));
  otaLeftSent = false;
  otaLeftPending = true;
  webServer.send(200, "application/json", "{\"queued\":true}");
}

void setupPortalRoutes() {
  const char *headerKeys[] = {"X-OTA-Token"};
  webServer.collectHeaders(headerKeys, 1);
  webServer.on("/", HTTP_GET, handleRoot);
  webServer.on("/generate_204", HTTP_GET, handleRedirect);
  webServer.on("/hotspot-detect.html", HTTP_GET, handleRedirect);
  webServer.on("/connecttest.txt", HTTP_GET, handleRedirect);
  webServer.on("/api/status", HTTP_GET, handleStatus);
  webServer.on("/api/scan", HTTP_GET, handleScanGet);
  webServer.on("/api/scan", HTTP_POST, handleScanPost);
  webServer.on("/api/connect", HTTP_POST, handleConnectPost);
  webServer.on("/api/forget", HTTP_POST, handleForgetPost);
  webServer.on("/api/ota", HTTP_POST, handleOtaFinish, handleOtaUpload);
  webServer.on("/api/ota-left", HTTP_POST, handleOtaLeftPost);
  webServer.onNotFound(handleRedirect);
}

void ensureApChannel() {
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  if (apActive && WiFi.channel() != ESPNOW_CHANNEL) {
    WiFi.softAP(AP_SSID, AP_PASSWORD, ESPNOW_CHANNEL);
  }
}

void startAp() {
  if (apActive) return;
  uint8_t apChannel = (WiFi.status() == WL_CONNECTED) ? uint8_t(WiFi.channel()) : ESPNOW_CHANNEL;
  if (WiFi.status() != WL_CONNECTED) {
    esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  }
  WiFi.softAP(AP_SSID, AP_PASSWORD, apChannel);
  dnsServer.start(DNS_PORT, "*", WiFi.softAPIP());
  if (!webServerStarted) {
    webServer.begin();
    webServerStarted = true;
  }
  apActive = true;
  Serial.printf("AP aktif: %s (%s) kanal %u\n", AP_SSID, WiFi.softAPIP().toString().c_str(), apChannel);
}

void stopAp() {
  if (!apActive) return;
  dnsServer.stop();
  WiFi.softAPdisconnect(true);
  apActive = false;
  Serial.println("AP dimatikan; Wi-Fi STA terhubung (HTTP OTA tetap aktif di LAN).");
}

bool wifiResetSkipActive(uint32_t now) {
  return wifiResetSkipSsid[0] && uint32_t(now - wifiResetAt) < WIFI_RESET_WINDOW_MS;
}

int savedWifiCandidate(uint8_t attempt, uint32_t now) {
  int candidates[MAX_SAVED_WIFI];
  int count = 0;
  bool skip = wifiResetSkipActive(now);
  for (int i = 0; i < wifiStore.count; i++) {
    if (!skip || strcmp(wifiStore.list[i].ssid, wifiResetSkipSsid) != 0) candidates[count++] = i;
  }
  return count ? candidates[(attempt - 1) % count] : -1;
}

void wifiTask(void *) {
  loadWifiStore();
  WiFi.setAutoReconnect(false);
  WiFi.onEvent(onWifiEvent, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  setupPortalRoutes();
  startAp();
  WiFi.scanNetworks(true);
  uint8_t connectIdx = 0;
  bool connecting = false;
  bool wasConnected = false;
  bool bootSequenceDone = wifiStore.count == 0;
  uint32_t connectStart = 0;
  uint32_t phaseAt = 0;
  if (wifiStore.count > 0) {
    WiFi.begin(wifiStore.list[0].ssid, wifiStore.list[0].pass);
    connecting = true;
    connectStart = millis();
  }
  for (;;) {
    wifiConnectingFlag = connecting || portalConnecting;
    if (apActive) {
      dnsServer.processNextRequest();
    }
    if (webServerStarted && (apActive || WiFi.status() == WL_CONNECTED)) {
      webServer.handleClient();
    }
    uint32_t now = millis();
    if (portalConnecting) {
      if (WiFi.status() == WL_CONNECTED) {
        promoteWifiCred(pendingSsid, pendingPass);
        strlcpy(portalNewIp, WiFi.localIP().toString().c_str(), sizeof(portalNewIp));
        portalNewChannel = uint8_t(WiFi.channel());
        portalState = PORTAL_OK;
        portalConnecting = false;
        bootSequenceDone = true;
        wasConnected = true;
        connecting = false;
        Serial.printf("Wi-Fi %s | kanal %d\n", portalNewIp, portalNewChannel);
        printPairingInfo();
        if (remoteConnectActive) publishRemoteConnect(true);
      } else if (uint32_t(now - portalConnectStart) >= WIFI_CONNECT_WINDOW_MS) {
        strlcpy(portalFailReason, mapDisconnectReason(lastDisconnectReason), sizeof(portalFailReason));
        portalState = PORTAL_FAIL;
        portalConnecting = false;
        if (remoteConnectActive) publishRemoteConnect(false);
        WiFi.disconnect(false, false);
        if (hadPrevCred) {
          WiFi.begin(prevSsid, prevPass);
          connecting = true;
          connectStart = now;
        } else {
          ensureApChannel();
        }
      }
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }
    if (remoteConnectRequested) {
      remoteConnectRequested = false;
      remoteConnectActive = true;
      wasConnected = false;
      connecting = false;
      beginWifiConnect(remoteConnectCred.ssid, remoteConnectCred.pass);
      memset(&remoteConnectCred, 0, sizeof(remoteConnectCred));
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }
    if (remoteScanRequested && WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
      remoteScanRequested = false;
      WiFi.scanDelete();
      WiFi.scanNetworks(true);
      remoteScanActive = true;
    }
    if (remoteScanActive) {
      int found = WiFi.scanComplete();
      if (found >= 0 || found == WIFI_SCAN_FAILED) {
        publishRemoteScan(found);
        WiFi.scanDelete();
        remoteScanActive = false;
      }
    }
    if (wifiResetRequested) {
      wifiResetRequested = false;
      strlcpy(wifiResetSkipSsid, WiFi.SSID().c_str(), sizeof(wifiResetSkipSsid));
      wifiResetAt = now;
      WiFi.disconnect(false, false);
      for (int i = 0; i < 50 && WiFi.status() == WL_CONNECTED; i++) vTaskDelay(pdMS_TO_TICKS(20));
      ensureApChannel();
      startAp();
      bootSequenceDone = true;
      wasConnected = false;
      connecting = false;
      wifiAttempt = 1;
      wifiPhase = wifiStore.count > 0 ? WIFI_NOTICE : WIFI_AP_MODE;
      phaseAt = now;
      Serial.printf("Reset Wi-Fi: lepas %s, coba Wi-Fi tersimpan lain lalu AP pairing.\n", wifiResetSkipSsid);
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }
    bool connected = WiFi.status() == WL_CONNECTED;
    if (connected) {
      wifiPhase = WIFI_UP;
      wifiAttempt = 0;
      if (!wasConnected) {
        wasConnected = true;
        connecting = false;
        bootSequenceDone = true;
        wifiResetSkipSsid[0] = '\0';
        String curSsid = WiFi.SSID();
        for (int i = 0; i < wifiStore.count; i++) {
          if (curSsid == wifiStore.list[i].ssid) {
            promoteWifiCred(wifiStore.list[i].ssid, wifiStore.list[i].pass);
            break;
          }
        }
        Serial.printf("Wi-Fi %s | kanal %d\n", WiFi.localIP().toString().c_str(), WiFi.channel());
        printPairingInfo();
        if (WiFi.channel() != ESPNOW_CHANNEL)
          Serial.printf("PERINGATAN: router kanal %d, kiri %u. Samakan kanal!\n", WiFi.channel(), ESPNOW_CHANNEL);
      }
      if (apActive && now >= WIFI_SETUP_WINDOW_MS && WiFi.softAPgetStationNum() == 0) {
        stopAp();
      }
    } else {
      if (wasConnected) {
        Serial.println("Wi-Fi putus; kontrol lokal tetap jalan.");
        WiFi.disconnect(false, false);
        ensureApChannel();
        wasConnected = false;
        connecting = false;
        wifiAttempt = 1;
        wifiPhase = WIFI_NOTICE;
        phaseAt = now;
      }
      if (!apActive && bootSequenceDone) {
        startAp();
      }
      if (wifiPhase != WIFI_UP && wifiStore.count > 0) {
        switch (wifiPhase) {
          case WIFI_NOTICE:
            if (wifiResetSkipActive(now) && WiFi.softAPgetStationNum() > 0) {
              phaseAt = now;
              break;
            }
            if (uint32_t(now - phaseAt) >= LINK_NOTICE_MS) {
              int candidate = savedWifiCandidate(wifiAttempt, now);
              if (candidate < 0) {
                wifiPhase = WIFI_AP_MODE;
                phaseAt = now;
                break;
              }
              connectIdx = uint8_t(candidate);
              Serial.printf("Mencoba Wi-Fi %s (%u/%u)\n", wifiStore.list[connectIdx].ssid,
                unsigned(wifiAttempt), unsigned(WIFI_MAX_ATTEMPTS));
              WiFi.begin(wifiStore.list[connectIdx].ssid, wifiStore.list[connectIdx].pass);
              wifiPhase = WIFI_TRYING;
              phaseAt = now;
            }
            break;
          case WIFI_TRYING:
            if (uint32_t(now - phaseAt) >= LINK_ATTEMPT_MS) {
              WiFi.disconnect(false, false);
              ensureApChannel();
              phaseAt = now;
              if (wifiAttempt >= WIFI_MAX_ATTEMPTS) {
                Serial.println("Wi-Fi gagal 5x; kembali ke AP pairing.");
                wifiPhase = WIFI_AP_MODE;
              } else {
                wifiPhase = WIFI_COOLDOWN;
              }
            }
            break;
          case WIFI_COOLDOWN:
            if (uint32_t(now - phaseAt) >= LINK_COOLDOWN_MS) {
              wifiAttempt++;
              wifiPhase = WIFI_NOTICE;
              phaseAt = now;
            }
            break;
          case WIFI_AP_MODE:
            if (WiFi.softAPgetStationNum() == 0 && uint32_t(now - phaseAt) >= WIFI_RETRY_MS) {
              wifiAttempt = 1;
              wifiPhase = WIFI_NOTICE;
              phaseAt = now;
            }
            break;
          default:
            break;
        }
      } else if (connecting) {
        if (uint32_t(now - connectStart) >= WIFI_CONNECT_WINDOW_MS) {
          WiFi.disconnect(false, false);
          if (!bootSequenceDone && connectIdx + 1 < wifiStore.count) {
            connectIdx++;
            WiFi.begin(wifiStore.list[connectIdx].ssid, wifiStore.list[connectIdx].pass);
            connectStart = now;
          } else {
            bootSequenceDone = true;
            connecting = false;
            ensureApChannel();
            startAp();
            if (wifiStore.count > 0) {
              wifiPhase = WIFI_AP_MODE;
              phaseAt = now;
            }
          }
        }
      } else if (apActive && WiFi.scanComplete() != WIFI_SCAN_RUNNING && WiFi.channel() != ESPNOW_CHANNEL) {
        ensureApChannel();
      }
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void firebaseTask(void *) {
  tls.setInsecure();
  tls.setHandshakeTimeout(FIREBASE_HANDSHAKE_TIMEOUT_S);
  uint32_t lastControl = 0, lastTelemetry = 0, lastLog = 0, lastWeather = 0, weatherWait = 0;
  bool wasConnected = false, pendingEvent = false;
  RelayEvent event;
  for (;;) {
    if (otaInProgress) {
      vTaskDelay(pdMS_TO_TICKS(200));
      continue;
    }
    uint32_t now = millis();
    if (WiFi.status() != WL_CONNECTED) {
      fbConnectedFlag = false;
      if (wasConnected) {
        tls.stop();
        wasConnected = false;
      }
      vTaskDelay(pdMS_TO_TICKS(200));
      continue;
    }
    if (!wasConnected) {
      configTime(7 * 3600, 0, "pool.ntp.org", "time.nist.gov", "id.pool.ntp.org");
      lastControl = now - CONTROL_MS;
      lastTelemetry = now - TELEMETRY_MS;
      lastLog = now - LOG_MS;
      wasConnected = true;
    }
    Snapshot state;
    if (uint32_t(millis() - lastTelemetry) >= TELEMETRY_MS && xQueuePeek(snapshotQueue, &state, 0) == pdTRUE) {
      lastTelemetry = millis();
      sendTelemetry(state);
    }
    if (xQueuePeek(snapshotQueue, &state, 0) == pdTRUE && (state.validCount == 0 || state.humidityValidCount == 0) &&
        uint32_t(millis() - lastWeather) >= weatherWait) {
      weatherWait = fetchWeather() ? WEATHER_REFRESH_MS : WEATHER_RETRY_MS;
      lastWeather = millis();
    }
    if (uint32_t(millis() - lastControl) >= CONTROL_MS) {
      lastControl = millis();
      String body = fbGet("control");
      if (body == "null") createDefaultControl();
      else if (body.length()) {
        ControlConfig cfg;
        if (parseControl(body, cfg)) xQueueOverwrite(controlQueue, &cfg);
        else Serial.println("Control tidak valid; mempertahankan pengaturan sebelumnya.");
      }
      pollCommands();
      if (remoteResultReady && fbWrite("commands/wifiResult", String(remoteResultJson))) remoteResultReady = false;
    }
    if (uint32_t(millis() - lastLog) >= LOG_MS && xQueuePeek(snapshotQueue, &state, 0) == pdTRUE) {
      lastLog = millis();
      if (!sendLog(state)) lastLog = millis() - LOG_MS + LOG_RETRY_MS;
      if (xQueuePeek(snapshotQueue, &state, 0) == pdTRUE) sendStatus(state);
    }
    if (!pendingEvent) pendingEvent = xQueueReceive(eventQueue, &event, 0) == pdTRUE;
    if (pendingEvent && sendEvent(event)) pendingEvent = false;
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

void stopWithError(const char *message) {
  digitalWrite(SSR_PIN, SSR_ACTIVE_HIGH ? LOW : HIGH);
  Serial.println(message);
  while (true) delay(1000);
}

void setup() {
  Serial.begin(115200);
  digitalWrite(SSR_PIN, SSR_ACTIVE_HIGH ? LOW : HIGH);
  pinMode(SSR_PIN, OUTPUT);
  delay(250);
  Serial.printf("SmartCow KANAN | firmware %s | Serial 115200\n", FW_VERSION);
  beginLcd();
  control = defaultControl();
  bool nvs = cyclePrefs.begin("cycles-v3", false);
  CycleRecord record = {};
  size_t length = nvs ? cyclePrefs.getBytesLength("state") : 0;
  bool fresh = nvs && !cyclePrefs.isKey("state");
  bool corrupt = !nvs || (!fresh && (length != sizeof(record) || cyclePrefs.getBytes("state", &record, sizeof(record)) != sizeof(record) || record.crc != cycleCrc((const uint8_t *)&record.state, sizeof(record.state))));
  CycleEnv boot = {}; boot.nowMs = millis();
  cycleRestore(cycleState, fresh, corrupt, record.state, boot);
  lastSprayEnd = millis() - uint32_t(control.cooldown) * 1000UL;
  receiveQueue = xQueueCreate(1, sizeof(ReceivedPacket));
  controlQueue = xQueueCreate(1, sizeof(ControlConfig));
  snapshotQueue = xQueueCreate(1, sizeof(Snapshot));
  eventQueue = xQueueCreate(16, sizeof(RelayEvent));
  if (!receiveQueue || !controlQueue || !snapshotQueue || !eventQueue) stopWithError("Queue gagal; relay OFF.");
  if (!WiFi.mode(WIFI_AP_STA)) stopWithError("Gagal mengaktifkan Wi-Fi AP+STA; relay OFF.");
  WiFi.setSleep(false);
  if (ESPNOW_CHANNEL < 1 || ESPNOW_CHANNEL > 13 ||
      esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE) != ESP_OK ||
      esp_now_init() != ESP_OK) stopWithError("Gagal memulai ESP-NOW.");
  esp_now_register_recv_cb(onReceive);
  printPairingInfo();
  beginHumidity();
  scanSensors();
  beginConversion();
  if (xTaskCreatePinnedToCore(wifiTask, "wifi", 8192, nullptr, 2, nullptr, 0) != pdPASS)
    stopWithError("Gagal memulai task Wi-Fi.");
  if (xTaskCreatePinnedToCore(firebaseTask, "firebase", 16384, nullptr, 1, nullptr, 0) != pdPASS)
    stopWithError("Gagal memulai task Firebase.");
}

void loop() {
  serviceRadio();
  serviceSensors();
  serviceHumidity();
  ControlConfig updated;
  if (xQueueReceive(controlQueue, &updated, 0) == pdTRUE) {
    manualOffEdge = manualObserved && !strcmp(control.manual, "on") && !strcmp(updated.manual, "off");
    manualObserved = true; control = updated;
  }
  Snapshot state;
  buildSnapshot(state);
  state.scheduleOn = strcmp(control.mode, "auto") == 0 &&
    strcmp(control.autoSource, "schedule") == 0 && schedActiveNow();
  if (manualObserved) applyLogic(state);
  state.cycle = cycleState.p; state.cycleSource = cycleState.source;
  if (state.cycleSource == CycleSource::Manual) {
    state.cycle.phase = uint8_t(CyclePhase::Spraying);
    state.cycle.sprayStartedTs = cycleState.manualStartedTs;
  }
  state.cycleClock = cycleState.clockOk; state.cycleRemain = cycleRemainSec(cycleState, millis());
  state.cycleElapsedMs = millis() - cycleState.startMs;
  state.relayOn = relayOn;
  xQueueOverwrite(snapshotQueue, &state);
  serviceLcd(state);
  if (uint32_t(millis() - lastPrint) >= TELEMETRY_MS) {
    lastPrint = millis();
    Serial.printf("S1=%.2f S2=%.2f S3=%.2f | S4=%.2f S5=%.2f S6=%.2f | DS=%u/6 avg=%.2f "
      "kiri=%s relay=%d\n", state.temperature[0], state.temperature[1], state.temperature[2],
      state.temperature[3], state.temperature[4], state.temperature[5], state.validCount,
      state.avg, state.leftOnline ? "online" : "offline", relayOn);
    Serial.printf("H1=%.2f H2=%.2f H3=%.2f H4=%.2f %%RH | valid=%u/4 mask=%u avgRH=%.2f\n",
      state.humidity[0], state.humidity[1], state.humidity[2], state.humidity[3],
      state.humidityValidCount, state.humidityValidMask, state.humidityAvg);
    Serial.printf("THI=%.2f lengkap=%d | dasar=%s sumber=%s threshold=%.2f hyst=%.2f "
      "maks=%ds cooldown=%ds jendela=%d\n", state.thi, state.thiComplete,
      state.useThi ? "THI" : "Suhu", state.autoSource, control.threshold, control.hysteresis,
      control.maxDuration, control.cooldown, state.scheduleOn);
  }
  delay(5);
}
