(function (root, factory) {
  const api = factory(typeof module !== 'undefined' && module.exports ? require('./core.js') : root.SCS);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSWeather = api;
})(typeof self !== 'undefined' ? self : globalThis, (SCS) => {
  const REFRESH_MS = 10 * 60 * 1000;
  const MAX_AGE_MS = 60 * 60 * 1000;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);

  function url({ apiKey, lat, lon }) {
    return `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&appid=${encodeURIComponent(apiKey)}`;
  }

  function parse(body, fetchedAt) {
    const tempC = body?.main?.temp, rh = body?.main?.humidity;
    if (!finite(tempC) || !finite(rh) || rh < 0 || rh > 100) return null;
    return { tempC, rh, observedAt: finite(body.dt) ? body.dt * 1000 : fetchedAt, fetchedAt };
  }

  function needed(view) {
    return view.online && (view.validCount === 0 || view.humidityValidCount === 0);
  }

  function climate(view, weather, nowMs) {
    const usable = weather && nowMs - weather.fetchedAt <= MAX_AGE_MS ? weather : null;
    const tempFallback = view.online && view.validCount === 0;
    const rhFallback = view.online && view.humidityValidCount === 0;
    const avg = tempFallback ? (usable ? usable.tempC : null) : view.avg;
    const humidityAvg = rhFallback ? (usable ? usable.rh : null) : view.humidityAvg;
    const thi = tempFallback || rhFallback ? (finite(avg) && finite(humidityAvg) ? SCS.thiOf(avg, humidityAvg) : null) : view.thi;
    return { avg, humidityAvg, thi, tempFallback, rhFallback, observedAt: usable?.observedAt ?? null };
  }

  return { REFRESH_MS, MAX_AGE_MS, url, parse, needed, climate };
});
