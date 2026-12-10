#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Update.h>
#include <DHT.h>
#include <Preferences.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_system.h>
#include <esp_arduino_version.h>
#include <esp_idf_version.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>

const uint8_t RIGHT_MAC[6] = {0, 0, 0, 0, 0, 0};
constexpr uint8_t DEFAULT_CHANNEL = 6;
constexpr uint8_t MIN_CHANNEL = 1;
constexpr uint8_t MAX_CHANNEL = 13;
const uint8_t SENSOR_PINS[3] = {4, 14, 18};
const uint8_t DHT_PINS[2] = {19, 25};
constexpr uint8_t HUMIDITY_LABEL_BASE = 3;
constexpr uint32_t CONVERSION_MS = 800;
constexpr uint32_t SAMPLE_MS = 1000;
constexpr uint32_t LOCAL_TIMEOUT_MS = 3000;
constexpr uint32_t HUMIDITY_SAMPLE_MS = 3000;
constexpr uint32_t HUMIDITY_LOCAL_TIMEOUT_MS = 7000;
constexpr uint32_t SEND_MS = 2000;
constexpr uint32_t ACK_WAIT_MS = 250;
constexpr uint8_t MAX_ATTEMPTS = 3;
constexpr uint8_t FAILS_BEFORE_SWEEP = 2;
constexpr uint8_t SWEEP_ATTEMPTS = 2;
constexpr uint32_t SWEEP_PAUSE_MS = 1000;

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

OneWire buses[3] = {SENSOR_PINS[0], SENSOR_PINS[1], SENSOR_PINS[2]};
DallasTemperature sensors[3] = {&buses[0], &buses[1], &buses[2]};
DHT dhtSensors[2] = {DHT(DHT_PINS[0], DHT22), DHT(DHT_PINS[1], DHT22)};
DhtChannel dht[2] = {};
Preferences radioPrefs;
uint32_t lastHumidityRead = 0;
float temperature[3] = {-127, -127, -127};
uint8_t validMask = 0;
bool converting = false, haveSample = false;
uint32_t conversionStarted = 0, sampledAt = 0, lastScan = 0;
uint32_t bootId = 0, sequence = 0, lastSend = 0, lastAttempt = 0;
uint32_t pendingSampledAt = 0, pendingHumiditySampledAt[2] = {};
uint8_t attempts = 0;
bool awaitingAck = false;
bool ackReceived = false;
volatile bool sendCbDone = false;
volatile bool sendCbOk = false;
uint8_t currentChannel = DEFAULT_CHANNEL;
uint8_t savedChannel = 0;
uint8_t consecutiveFailures = 0;
bool sweeping = false;
uint8_t sweepSteps = 0;
uint32_t sweepPauseUntil = 0;
WirePacket pendingPacket = {};
QueueHandle_t ackQueue = nullptr;
QueueHandle_t otaQueue = nullptr;

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onReceive(const esp_now_recv_info_t *info, const uint8_t *data, int length);
#else
void onReceive(const uint8_t *mac, const uint8_t *data, int length);
#endif

#if defined(ESP_IDF_VERSION) && ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void onSent(const esp_now_send_info_t *tx_info, esp_now_send_status_t status);
#else
void onSent(const uint8_t *mac, esp_now_send_status_t status);
#endif

bool usableTemperature(float t) {
  return isfinite(t) && t >= -55.0f && t <= 125.0f;
}

bool usableHumidity(float h) {
  return isfinite(h) && h >= 0.0f && h <= 100.0f;
}

uint8_t loadChannel() {
  if (!radioPrefs.begin("espnow-cfg", true)) return DEFAULT_CHANNEL;
  uint8_t ch = radioPrefs.getUChar("ch", DEFAULT_CHANNEL);
  radioPrefs.end();
  if (ch < MIN_CHANNEL || ch > MAX_CHANNEL) return DEFAULT_CHANNEL;
  savedChannel = ch;
  return ch;
}

void saveChannel(uint8_t ch) {
  if (ch < MIN_CHANNEL || ch > MAX_CHANNEL || ch == savedChannel) return;
  if (!radioPrefs.begin("espnow-cfg", false)) return;
  radioPrefs.putUChar("ch", ch);
  radioPrefs.end();
  savedChannel = ch;
  Serial.printf("Kanal %u disimpan ke NVS.\n", ch);
}

bool setRadioChannel(uint8_t ch) {
  if (ch < MIN_CHANNEL || ch > MAX_CHANNEL) return false;
  esp_wifi_set_promiscuous(true);
  esp_err_t err = esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
  esp_wifi_set_promiscuous(false);
  if (err != ESP_OK) return false;
  currentChannel = ch;
  return true;
}

void hopNextChannel() {
  uint8_t next = (currentChannel >= MAX_CHANNEL) ? MIN_CHANNEL : uint8_t(currentChannel + 1);
  if (setRadioChannel(next)) {
    Serial.printf("Pindah ke kanal %u\n", currentChannel);
  }
}

void beginHumidity() {
  for (int i = 0; i < 2; i++) {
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

void receiveAck(const uint8_t *mac, const uint8_t *data, int length) {
  if (memcmp(mac, RIGHT_MAC, 6) != 0) return;
  if (length == sizeof(OtaCmdPacket)) {
    OtaCmdPacket cmd;
    memcpy(&cmd, data, sizeof(cmd));
    if (cmd.magic == PACKET_MAGIC && cmd.version == PACKET_VERSION && cmd.type == PACKET_OTA_CMD) {
      if (otaQueue) xQueueOverwrite(otaQueue, &cmd);
      return;
    }
  }
  if (length != sizeof(WirePacket)) return;
  WirePacket packet;
  memcpy(&packet, data, sizeof(packet));
  if (packet.magic != PACKET_MAGIC || packet.version != PACKET_VERSION ||
      packet.type != PACKET_ACK) return;
  xQueueOverwrite(ackQueue, &packet);
}

void runOtaUpdate(const OtaCmdPacket &cmd) {
  Serial.printf("OTA ESP KIRI dimulai: %s\n", cmd.url);
  esp_now_deinit();
  WiFi.disconnect(false, false);
  WiFi.begin(cmd.ssid, cmd.pass);
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && uint32_t(millis() - start) < 20000) {
    delay(200);
  }
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("OTA gagal: Wi-Fi tidak tersambung; restart ke ESP-NOW.");
    delay(300);
    ESP.restart();
  }
  HTTPClient http;
  http.setConnectTimeout(10000);
  http.setTimeout(20000);
  if (http.begin(cmd.url)) {
    int code = http.GET();
    if (code == 200) {
      int len = http.getSize();
      if (Update.begin(len > 0 ? size_t(len) : UPDATE_SIZE_UNKNOWN)) {
        WiFiClient *stream = http.getStreamPtr();
        size_t written = Update.writeStream(*stream);
        if (written > 0 && Update.end(true)) {
          Serial.printf("OTA ESP KIRI sukses (%u byte); restart...\n", unsigned(written));
          http.end();
          delay(400);
          ESP.restart();
        } else {
          Update.printError(Serial);
        }
      }
    } else {
      Serial.printf("OTA HTTP gagal: %d\n", code);
    }
    http.end();
  }
  Serial.println("OTA gagal; restart kembali ke mode ESP-NOW.");
  delay(400);
  ESP.restart();
}

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onReceive(const esp_now_recv_info_t *info, const uint8_t *data, int length) {
  receiveAck(info->src_addr, data, length);
}
#else
void onReceive(const uint8_t *mac, const uint8_t *data, int length) {
  receiveAck(mac, data, length);
}
#endif

#if defined(ESP_IDF_VERSION) && ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void onSent(const esp_now_send_info_t *tx_info, esp_now_send_status_t status) {
  (void)tx_info;
  sendCbOk = (status == ESP_NOW_SEND_SUCCESS);
  sendCbDone = true;
}
#else
void onSent(const uint8_t *mac, esp_now_send_status_t status) {
  (void)mac;
  sendCbOk = (status == ESP_NOW_SEND_SUCCESS);
  sendCbDone = true;
}
#endif

void beginConversion() {
  for (int i = 0; i < 3; i++) sensors[i].requestTemperatures();
  conversionStarted = millis();
  converting = true;
}

void scanSensors() {
  for (int i = 0; i < 3; i++) {
    sensors[i].begin();
    sensors[i].setResolution(12);
    sensors[i].setWaitForConversion(false);
    Serial.printf("S%d GPIO%u: %s\n", i + 4, SENSOR_PINS[i],
      sensors[i].getDeviceCount() ? "terdeteksi" : "tidak terdeteksi");
  }
  lastScan = millis();
}

void serviceSensors() {
  uint32_t now = millis();
  if (converting && uint32_t(now - conversionStarted) >= CONVERSION_MS) {
    validMask = 0;
    for (int i = 0; i < 3; i++) {
      float t = sensors[i].getTempCByIndex(0);
      if (usableTemperature(t)) {
        temperature[i] = t;
        validMask |= uint8_t(1U << i);
      }
    }
    sampledAt = millis();
    haveSample = true;
    converting = false;
  }
  now = millis();
  if (!converting && uint32_t(now - lastScan) >= 60000) scanSensors();
  if (!converting && (!haveSample || uint32_t(now - sampledAt) >= SAMPLE_MS - CONVERSION_MS))
    beginConversion();
}

void sendAttempt() {
  pendingPacket.sampleAgeMs = pendingPacket.validMask ? (millis() - pendingSampledAt) : 0;
  for (int i = 0; i < 2; i++) {
    if (pendingPacket.humidityAgeMs[i] != UINT32_MAX)
      pendingPacket.humidityAgeMs[i] = millis() - pendingHumiditySampledAt[i];
  }
  sendCbDone = false;
  sendCbOk = false;
  esp_err_t result = esp_now_send(RIGHT_MAC,
    reinterpret_cast<const uint8_t *>(&pendingPacket), sizeof(pendingPacket));
  lastAttempt = millis();
  attempts++;
  if (result != ESP_OK) Serial.printf("Kirim ESP-NOW gagal: %d\n", int(result));
}

void markDelivered() {
  awaitingAck = false;
  consecutiveFailures = 0;
  if (sweeping) {
    sweeping = false;
    sweepSteps = 0;
    Serial.printf("Kanal %u aktif setelah pindai.\n", currentChannel);
  }
  saveChannel(currentChannel);
}

void handleSendFailure(uint32_t now) {
  awaitingAck = false;
  if (!sweeping) {
    consecutiveFailures++;
    Serial.printf("Kanan belum membalas di kanal %u (%u/%u).\n",
      currentChannel, consecutiveFailures, FAILS_BEFORE_SWEEP);
    if (consecutiveFailures >= FAILS_BEFORE_SWEEP) {
      sweeping = true;
      sweepSteps = 0;
      Serial.println("Mulai pindai kanal 1..13.");
      hopNextChannel();
    }
    return;
  }
  sweepSteps++;
  if (sweepSteps >= MAX_CHANNEL) {
    sweepSteps = 0;
    sweepPauseUntil = now + SWEEP_PAUSE_MS;
    Serial.println("Pindai 1..13 selesai tanpa ACK; jeda sebentar.");
  }
  hopNextChannel();
}

void startNextPacket(uint32_t now) {
  pendingPacket = {};
  pendingPacket.magic = PACKET_MAGIC;
  pendingPacket.version = PACKET_VERSION;
  pendingPacket.type = PACKET_SAMPLE;
  pendingPacket.validMask = uint32_t(now - sampledAt) < LOCAL_TIMEOUT_MS ? validMask : 0;
  pendingPacket.bootId = bootId;
  pendingPacket.sequence = ++sequence;
  memcpy(pendingPacket.temperature, temperature, sizeof(temperature));
  pendingSampledAt = sampledAt;
  for (int i = 0; i < 2; i++) {
    pendingPacket.humidity[i] = dht[i].humidity;
    pendingPacket.dhtTemperature[i] = dht[i].temperature;
    pendingPacket.humidityAgeMs[i] = dht[i].haveSample ? now - dht[i].sampledAt : UINT32_MAX;
    pendingHumiditySampledAt[i] = dht[i].sampledAt;
    if (dht[i].valid && pendingPacket.humidityAgeMs[i] < HUMIDITY_LOCAL_TIMEOUT_MS)
      pendingPacket.humidityValidMask |= uint8_t(1U << i);
  }
  lastSend = now;
  attempts = 0;
  ackReceived = false;
  awaitingAck = true;
  if (!sweeping) {
    Serial.printf("ch=%u S4=%.2f S5=%.2f S6=%.2f mask=%u | H3=%.2f H4=%.2f RHmask=%u seq=%lu\n",
      currentChannel, temperature[0], temperature[1], temperature[2], pendingPacket.validMask,
      dht[0].humidity, dht[1].humidity, pendingPacket.humidityValidMask, (unsigned long)sequence);
  }
  sendAttempt();
}

void serviceRadio() {
  WirePacket ack;
  while (xQueueReceive(ackQueue, &ack, 0) == pdTRUE) {
    if (awaitingAck && ack.bootId == pendingPacket.bootId && ack.sequence == pendingPacket.sequence) {
      ackReceived = true;
      Serial.printf("ACK kanan ch=%u seq=%lu diterima\n", currentChannel, (unsigned long)ack.sequence);
    }
  }
  if (awaitingAck && ackReceived) {
    markDelivered();
    return;
  }
  uint32_t now = millis();
  uint8_t maxAttempts = sweeping ? SWEEP_ATTEMPTS : MAX_ATTEMPTS;
  if (awaitingAck && uint32_t(now - lastAttempt) >= ACK_WAIT_MS) {
    if (attempts < maxAttempts) sendAttempt();
    else handleSendFailure(now);
  }
  if (!haveSample || awaitingAck) return;
  if (sweeping) {
    if (int32_t(now - sweepPauseUntil) < 0) return;
  } else if (uint32_t(now - lastSend) < SEND_MS) {
    return;
  }
  startNextPacket(now);
}

void stopWithError(const char *message) {
  Serial.println(message);
  while (true) delay(1000);
}

void setup() {
  Serial.begin(115200);
  Serial.println("COSTMOSYS ESP KIRI v3");
  WiFi.mode(WIFI_STA);
  WiFi.disconnect(false, false);
  WiFi.setSleep(false);
  Serial.printf("MAC STA ESP KIRI: %s\n", WiFi.macAddress().c_str());
  bool allZero = true;
  for (int i = 0; i < 6; i++) if (RIGHT_MAC[i]) allZero = false;
  if (allZero || (RIGHT_MAC[0] & 1U)) stopWithError("ISI RIGHT_MAC dengan MAC STA kanan dahulu.");
  uint8_t startChannel = loadChannel();
  if (!setRadioChannel(startChannel)) stopWithError("Gagal mengatur kanal radio.");
  ackQueue = xQueueCreate(1, sizeof(WirePacket));
  otaQueue = xQueueCreate(1, sizeof(OtaCmdPacket));
  if (!ackQueue || !otaQueue || esp_now_init() != ESP_OK) stopWithError("Gagal memulai queue / ESP-NOW.");
  esp_now_register_recv_cb(onReceive);
  esp_now_register_send_cb(onSent);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, RIGHT_MAC, 6);
  peer.channel = 0;
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = false;
  if (esp_now_add_peer(&peer) != ESP_OK) stopWithError("Gagal memasangkan ESP kanan.");
  bootId = esp_random();
  Serial.printf("COSTMOSYS ESP-NOW v3 kanal %u; tanpa login Wi-Fi/Firebase.\n", currentChannel);
  beginHumidity();
  scanSensors();
  beginConversion();
}

void loop() {
  OtaCmdPacket otaCmd;
  if (otaQueue && xQueueReceive(otaQueue, &otaCmd, 0) == pdTRUE) {
    runOtaUpdate(otaCmd);
  }
  serviceRadio();
  serviceSensors();
  serviceHumidity();
  delay(5);
}
