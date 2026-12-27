import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { apply as applyHost, fetchNetworkTime } from '../index.js';

const packageDir = new URL('../', import.meta.url);
const readText = (name) => readFileSync(new URL(name, packageDir), 'utf8');
const readJson = (name) => JSON.parse(readText(name));
const at = (iso) => Date.parse(iso);
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function loadClient(options = {}) {
  const source = readText('client.js');
  let definition;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        },
      },
    },
  };
  if (options.now !== undefined) {
    const fixedNow = options.now;
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(fixedNow);
        else super(...args);
      }

      static now() {
        return fixedNow;
      }
    }
    sandbox.Date = FixedDate;
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });

  assert.ok(definition, 'client.js must register a module with the Client loader');
  assert.equal(definition.id, '@local/deepseek-tariff-widget');

  const plugin = definition.factory((name) => {
    if (name === 'react') {
      return {
        createElement() {},
        useEffect() {},
        useRef() {},
        useState() {},
      };
    }
    throw new Error(`unexpected runtime module: ${name}`);
  });
  return { definition, plugin };
}

const { plugin } = loadClient();
const {
  getState,
  getOfficialState,
  getDayTimeline,
  formatMoscowClock,
  formatMoscowDate,
  fetchTimeFromHost,
  fetchTimeFromFallback,
  formatCountdown,
  priceAssistantEvent,
  summarizeUsageEvents,
  summarizeAccountBalance,
  sessionAddress,
  formatMoney,
  formatCnySpend,
  formatBalanceAmount,
  DICTIONARIES,
  HOLIDAY_RANGES,
} = plugin.__test;

function translate(dictionary) {
  return (key, params) => {
    const template = dictionary[key];
    assert.equal(typeof template, 'string', `missing dictionary key: ${key}`);
    if (params === undefined) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => (
      name in params ? String(params[name]) : match
    ));
  };
}

const tRu = translate(DICTIONARIES.ru);
const tEn = translate(DICTIONARIES.en);

function assertClose(actual, expected, epsilon = 1e-12) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`,
  );
}

const plain = value => JSON.parse(JSON.stringify(value));

function usageEvent({
  time,
  seq = 1,
  inputTokens = 0,
  outputTokens = 0,
  cacheReadTokens = 0,
  cacheWriteTokens = 0,
  model = 'deepseek-flash',
  provider = 'deepseek-account',
  type = 'assistant/message',
}) {
  return {
    type,
    seq,
    time: typeof time === 'number' ? time : at(time),
    data: {
      message: { source: { kind: 'model', provider, model } },
      usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
    },
  };
}

test('manifest declares Host, Client, remotes, locales, and artwork', () => {
  const manifest = readJson('package.json');
  assert.equal(manifest.name, '@local/deepseek-tariff-widget');
  assert.equal(manifest.version, '1.5.0');
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-api-remotes'));
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'));
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'));
  assert.equal(manifest.engines.dsh, '^0.4.0-rc.1');

  for (const path of [
    'index.js',
    'client.js',
    'cordis.patch.yml',
    'icon.svg',
    'README.md',
    'locale/en.json',
    'locale/ru.json',
    'tests/tariff-widget.test.mjs',
  ]) {
    assert.ok(readText(path).length > 0, `${path} must exist and not be empty`);
  }
  assert.match(readText('cordis.patch.yml'), /name: '@local\/deepseek-tariff-widget'/);
  assert.ok(readText('icon.svg').startsWith('<svg'));
  assert.ok(readJson('locale/ru.json').meta.title.includes('DeepSeek'));
  assert.ok(readJson('locale/en.json').meta.title.includes('DeepSeek'));
});

test('plugin registers dictionaries and the floating widget with finance loaders', () => {
  assert.deepEqual(Array.from(plugin.inject), [
    'slots', 'locale', 'remote', 'remote:account', 'remote:session',
  ]);

  const effects = [];
  const injections = [];
  const slots = [];
  let dictionaryRegistration;
  const ctx = {
    effect(fn, label) {
      effects.push(label);
      return fn();
    },
    locale: {
      register(ns, dictionaries) {
        dictionaryRegistration = { ns, dictionaries };
        return () => {};
      },
      getLocale() {
        return { active: 'ru' };
      },
    },
    slots: {
      inject(name, callback) {
        injections.push(name);
        return callback();
      },
      register(options, component) {
        slots.push({ options, component });
        return () => {};
      },
    },
    remote: {
      account: {},
      session: {},
    },
  };

  plugin.apply(ctx);
  assert.deepEqual(effects, ['deepseek tariff: dictionaries']);
  assert.equal(dictionaryRegistration.ns, 'deepseekTariff');
  assert.deepEqual(Object.keys(dictionaryRegistration.dictionaries), ['en', 'ru']);
  assert.deepEqual(injections, ['shell.overlay']);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].options.name, 'shell.overlay');
  assert.equal(slots[0].options.id, 'deepseek-tariff-widget');
  assert.equal(slots[0].options.order, 50);
  assert.equal(slots[0].options.locale, 'deepseekTariff');
  assert.equal(typeof slots[0].component, 'function');

  const injected = slots[0].options.inject();
  assert.equal(typeof injected.loadBalance, 'function');
  assert.equal(typeof injected.loadSpend, 'function');
  assert.equal(injected.getLocale(), 'ru');
});

test('localized dictionaries have the same complete key set', () => {
  const enKeys = Object.keys(DICTIONARIES.en).sort();
  const ruKeys = Object.keys(DICTIONARIES.ru).sort();
  assert.deepEqual(ruKeys, enKeys);
  for (const dictionary of [DICTIONARIES.en, DICTIONARIES.ru]) {
    for (const key of enKeys) {
      assert.equal(typeof dictionary[key], 'string');
      assert.ok(dictionary[key].trim().length > 0, `${key} must be non-empty`);
    }
  }
});

test('official billing schedule: weekday peak boundaries in Beijing time', () => {
  // Monday, 28 December 2026. Beijing is UTC+8.
  let state = getOfficialState(at('2026-12-28T00:59:59Z'));
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextPhase, 'expensive');
  assert.equal(state.nextChangeAt, at('2026-12-28T01:00:00Z'));

  state = getOfficialState(at('2026-12-28T01:00:00Z'));
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextPhase, 'cheap');
  assert.equal(state.nextChangeAt, at('2026-12-28T04:00:00Z'));

  state = getOfficialState(at('2026-12-28T03:59:59.999Z'));
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextChangeAt, at('2026-12-28T04:00:00Z'));

  state = getOfficialState(at('2026-12-28T04:00:00Z'));
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextPhase, 'expensive');
  assert.equal(state.nextChangeAt, at('2026-12-28T06:00:00Z'));

  state = getOfficialState(at('2026-12-28T06:00:00Z'));
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextPhase, 'cheap');
  assert.equal(state.nextChangeAt, at('2026-12-28T10:00:00Z'));

  state = getOfficialState(at('2026-12-28T10:00:00Z'));
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextPhase, 'expensive');
  assert.equal(state.nextChangeAt, at('2026-12-29T01:00:00Z'));
  assert.equal(state.missingCalendarYear, null);
  assert.equal(state.currentYearKnown, true);
});

test('official billing schedule: weekends are cheap all day', () => {
  let state = getOfficialState(at('2026-12-25T10:00:00Z')); // Friday 18:00 Beijing
  assert.equal(state.phase, 'cheap');
  assert.equal(state.weekend, false);
  assert.equal(state.nextChangeAt, at('2026-12-28T01:00:00Z'));

  state = getOfficialState(at('2026-12-26T02:00:00Z')); // Saturday 10:00 Beijing
  assert.equal(state.phase, 'cheap');
  assert.equal(state.weekend, true);
  assert.equal(state.missingCalendarYear, null);
  assert.equal(state.nextChangeAt, at('2026-12-28T01:00:00Z'));

  state = getOfficialState(at('2026-12-27T17:05:52Z')); // Sunday 17:05 in LA, Monday 01:05 in Beijing
  assert.equal(state.phase, 'cheap');
  assert.equal(state.weekend, false);
  assert.equal(state.nextChangeAt, at('2026-12-28T01:00:00Z'));
});

test('official billing schedule: 2026 Spring Festival makes weekdays cheap until 24 February', () => {
  const state = getOfficialState(at('2026-02-17T02:00:00Z')); // Tuesday 10:00 Beijing
  assert.equal(state.phase, 'cheap');
  assert.equal(state.holiday, true);
  assert.equal(state.nextChangeAt, at('2026-02-24T01:00:00Z'));

  const lastHoliday = getOfficialState(at('2026-02-23T02:00:00Z')); // Monday 10:00, still 23 Feb in Beijing
  assert.equal(lastHoliday.phase, 'cheap');
  assert.equal(lastHoliday.holiday, true);
  assert.equal(lastHoliday.nextChangeAt, at('2026-02-24T01:00:00Z'));
});

test('official billing schedule: 2027 holidays and make-up working weekends', () => {
  let state = getOfficialState(at('2027-01-01T02:00:00Z')); // New Year, Friday 10:00 Beijing
  assert.equal(state.phase, 'cheap');
  assert.equal(state.holiday, true);
  assert.equal(state.nextChangeAt, at('2027-01-04T01:00:00Z'));

  state = getOfficialState(at('2027-02-08T02:00:00Z')); // Spring Festival, Monday 10:00 Beijing
  assert.equal(state.phase, 'cheap');
  assert.equal(state.holiday, true);
  assert.equal(state.nextChangeAt, at('2027-02-15T01:00:00Z'));

  state = getOfficialState(at('2027-05-08T02:00:00Z')); // Saturday make-up workday
  assert.equal(state.phase, 'cheap');
  assert.equal(state.weekend, true);
  assert.equal(state.holiday, false);
  assert.equal(state.nextChangeAt, at('2027-05-10T01:00:00Z'));

  for (const iso of ['2027-06-09T02:00:00Z', '2027-09-15T02:00:00Z']) {
    state = getOfficialState(at(iso));
    assert.equal(state.phase, 'cheap');
    assert.equal(state.holiday, true);
  }
});

test('official billing schedule: unsupported years fall back and report the missing calendar year', () => {
  // Friday, 31 December 2027, 18:00 Beijing: next peak falls in 2028.
  let state = getOfficialState(at('2027-12-31T10:00:00Z'));
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextChangeAt, at('2028-01-03T01:00:00Z'));
  assert.equal(state.missingCalendarYear, 2028);

  // Monday, 3 January 2028, 10:00 Beijing: treated as a regular weekday peak.
  state = getOfficialState(at('2028-01-03T02:00:00Z'));
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextChangeAt, at('2028-01-03T04:00:00Z'));
  assert.equal(state.missingCalendarYear, 2028);
  assert.equal(state.currentYearKnown, false);
});

test('Moscow display: official peaks are 04:00–07:00 and 09:00–13:00; 09:57 is expensive', () => {
  // Monday, 28 December 2026. Moscow is UTC+3.
  let state = getState(at('2026-12-28T00:59:59Z')); // 03:59:59 MSK
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextPhase, 'expensive');
  assert.equal(state.nextChangeAt, at('2026-12-28T01:00:00Z')); // 04:00 MSK

  state = getState(at('2026-12-28T01:00:00Z')); // 04:00 MSK
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextPhase, 'cheap');
  assert.equal(state.nextChangeAt, at('2026-12-28T04:00:00Z')); // 07:00 MSK

  state = getState(at('2026-12-28T04:00:00Z')); // 07:00 MSK
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextPhase, 'expensive');
  assert.equal(state.nextChangeAt, at('2026-12-28T06:00:00Z')); // 09:00 MSK

  state = getState(at('2026-12-28T06:00:00Z')); // 09:00 MSK
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextPhase, 'cheap');
  assert.equal(state.nextChangeAt, at('2026-12-28T10:00:00Z')); // 13:00 MSK

  const userExample = at('2026-12-28T06:57:00Z'); // 09:57 MSK
  state = getState(userExample);
  assert.equal(state.phase, 'expensive');
  assert.equal(state.nextPhase, 'cheap');
  assert.equal(state.nextChangeAt, at('2026-12-28T10:00:00Z'));
  assert.equal(formatCountdown(state.nextChangeAt - userExample, tRu), '03:03:00');

  state = getState(at('2026-12-28T10:00:00Z')); // 13:00 MSK
  assert.equal(state.phase, 'cheap');
  assert.equal(state.nextChangeAt, at('2026-12-29T01:00:00Z')); // next day 04:00 MSK
});

test('day timeline marks both official peaks in Moscow time and the current point', () => {
  let timeline = getDayTimeline(at('2026-12-28T06:57:00Z')); // Monday 09:57 MSK
  assert.equal(timeline.now, '09:57');
  assert.equal(formatMoscowClock(at('2026-12-28T06:57:00Z')), '09:57');
  assertClose(timeline.nowFraction, (9 * 60 + 57) / 1440);
  assert.deepEqual(plain(timeline.peaks.map(peak => [peak.from, peak.to])), [
    ['04:00', '07:00'],
    ['09:00', '13:00'],
  ]);
  assertClose(timeline.peaks[0].leftFraction, (4 * 60) / 1440);
  assertClose(timeline.peaks[0].widthFraction, (3 * 60) / 1440);
  assertClose(timeline.peaks[1].leftFraction, (9 * 60) / 1440);
  assertClose(timeline.peaks[1].widthFraction, (4 * 60) / 1440);

  // A weekend has no red peak bands: the whole day is cheap.
  timeline = getDayTimeline(at('2026-12-26T12:00:00Z')); // Saturday 15:00 MSK
  assert.equal(timeline.now, '15:00');
  assert.equal(timeline.peaks.length, 0);

  // A Chinese public holiday is cheap all day as well.
  timeline = getDayTimeline(at('2026-02-17T06:30:00Z')); // Tuesday 09:30 MSK, Spring Festival
  assert.equal(timeline.now, '09:30');
  assert.equal(timeline.peaks.length, 0);
});

test('Moscow weekend is cheap all day, has no red bands, and shows weekday/date', () => {
  const sundayMoscow = at('2026-12-27T11:16:00Z'); // Sunday 14:16 MSK; Beijing 19:16 Sunday
  const state = getState(sundayMoscow);
  assert.equal(state.phase, 'cheap');
  assert.equal(state.weekend, true);
  assert.equal(state.nextChangeAt, at('2026-12-28T01:00:00Z')); // Monday 04:00 MSK
  const timeline = getDayTimeline(sundayMoscow);
  assert.equal(timeline.now, '14:16');
  assert.equal(timeline.peaks.length, 0);
  assert.match(formatMoscowDate(sundayMoscow, 'ru'), /Воскресенье.*27 декабря/);
  assert.match(formatMoscowDate(sundayMoscow, 'en'), /Sunday.*December 27/);
});

test('Chinese public holidays are cheap in both the countdown and cost pricing', () => {
  const holiday = at('2026-02-17T06:30:00Z'); // Tuesday 09:30 MSK; Beijing 14:30, Spring Festival
  const state = getState(holiday);
  assert.equal(state.phase, 'cheap');
  assert.equal(state.holiday, true);

  const priced = priceAssistantEvent(usageEvent({
    time: holiday,
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
  }));
  assert.equal(priced.priced, true);
  assertClose(priced.costCny, 5); // Flash off-peak: ¥1 input + ¥4 output per million
});

test('holiday data contains the official 2026 and 2027 date ranges', () => {
  assert.deepEqual(Object.keys(HOLIDAY_RANGES), ['2026', '2027']);
  assert.equal(HOLIDAY_RANGES[2026].length, 7);
  assert.equal(HOLIDAY_RANGES[2027].length, 7);
  assert.deepEqual(Array.from(HOLIDAY_RANGES[2026][1]), ['2026-02-15', '2026-02-23']);
  assert.deepEqual(Array.from(HOLIDAY_RANGES[2027][1]), ['2027-02-05', '2027-02-13']);
});

test('countdown formatting uses localised durations and rounds up the last second', () => {
  assert.equal(formatCountdown(0, tRu), '00:00:00');
  assert.equal(formatCountdown(1, tRu), '00:00:01');
  assert.equal(formatCountdown(500, tRu), '00:00:01');
  assert.equal(formatCountdown(1000, tRu), '00:00:01');
  assert.equal(formatCountdown(1001, tRu), '00:00:02');
  assert.equal(formatCountdown(59 * 60000 + 59000, tRu), '00:59:59');
  assert.equal(formatCountdown(60 * 60000, tRu), '01:00:00');
  assert.equal(formatCountdown((7 * 3600 + 54 * 60 + 30) * 1000, tRu), '07:54:30');
  assert.equal(formatCountdown(24 * 3600 * 1000, tRu), '1 д 00:00:00');
  assert.equal(formatCountdown((2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000, tRu), '2 д 03:04:05');
  assert.equal(formatCountdown((2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000, tEn), '2d 03:04:05');
});

test('Russian and English copy uses Moscow schedule and names both finance values', () => {
  assert.equal(tRu('status.cheap'), 'Сейчас дешёвое время');
  assert.equal(tRu('status.expensive'), 'Сейчас дорогое время');
  assert.equal(tRu('countdown.toCheap'), 'До дешёвого тарифа');
  assert.equal(tRu('countdown.toExpensive'), 'До дорогого тарифа');
  assert.equal(tRu('finance.spend'), 'Расход DSH за 1 ч');
  assert.equal(tEn('finance.spend'), 'DSH spend (1 h)');
  assert.equal(tRu('finance.balance'), 'Остаток');
  assert.equal(tRu('finance.failed'), 'Недоступно');
  assert.equal(tRu('finance.partialValue', { value: '≈ ¥0,04' }), '≈ ¥0,04 · неполно');
  assert.equal(tEn('finance.partialValue', { value: '≈ ¥0.04' }), '≈ ¥0.04 · partial');
  assert.match(tRu('finance.tooltip'), /в юанях/);
  assert.match(tEn('finance.tooltip'), /in yuan/);
  assert.equal(tRu('meta.peak'), 'Пик: 04:00–07:00, 09:00–13:00 (Москва)');
  assert.equal(tEn('meta.peak'), 'Peak: 04:00–07:00, 09:00–13:00 (Moscow)');
  assert.equal(tRu('meta.weekend'), 'Выходные по календарю КНР — дешёвый тариф весь день');
  assert.equal(tEn('meta.weekend'), 'Chinese weekend — cheap rate all day');
  assert.equal(tRu('gauge.cheap'), 'дёшево');
  assert.equal(tRu('gauge.peak'), 'пик');
  assert.equal(tRu('gauge.now', { time: '09:57' }), 'МСК 09:57');
  assert.equal(tEn('gauge.now', { time: '09:57' }), 'MSK 09:57');
  assert.match(tRu('gauge.aria'), /Шкала суток по Москве/);
  assert.match(tEn('gauge.aria'), /Moscow 24-hour timeline/);
  assert.match(tRu('widget.tooltip'), /по московскому времени/);
  assert.match(tEn('widget.tooltip'), /Moscow time/);
  assert.match(tRu('widget.tooltip'), /04:00–07:00 и 09:00–13:00/);
  assert.match(tEn('widget.tooltip'), /04:00–07:00 and 09:00–13:00/);
  assert.doesNotMatch(tRu('meta.peak'), /Пекин/);
  assert.doesNotMatch(tEn('meta.peak'), /Beijing/);

  const now = at('2026-12-28T07:30:00Z'); // Monday 10:30 MSK, inside the 09:00–13:00 peak
  const state = getState(now);
  const countdown = formatCountdown(state.nextChangeAt - now, tRu);
  const aria = tRu('widget.aria', {
    status: tRu('status.expensive'),
    label: tRu('countdown.toCheap'),
    countdown,
    spendLabel: tRu('finance.spend'),
    spendValue: '≈ ¥0,04 · неполно',
    balanceLabel: tRu('finance.balance'),
    balanceValue: '$1,20',
  });
  assert.equal(
    aria,
    'Сейчас дорогое время. До дешёвого тарифа: 02:30:00. Расход DSH за 1 ч: ≈ ¥0,04 · неполно. Остаток: $1,20.',
  );
});

test('event pricing follows official Flash and Pro yuan list prices', () => {
  const offPeak = at('2026-12-28T00:30:00Z'); // Beijing 08:30, cheap
  const peak = at('2026-12-28T01:30:00Z'); // Beijing 09:30, expensive
  const lunch = at('2026-12-28T04:30:00Z'); // Beijing 12:30, cheap

  let priced = priceAssistantEvent(usageEvent({
    time: offPeak, inputTokens: 1_000_000, outputTokens: 1_000_000,
  }));
  assert.equal(priced.priced, true);
  assertClose(priced.costCny, 5);

  priced = priceAssistantEvent(usageEvent({
    time: peak, inputTokens: 1_000_000, outputTokens: 1_000_000,
  }));
  assertClose(priced.costCny, 10);

  priced = priceAssistantEvent(usageEvent({
    time: peak, cacheReadTokens: 1_000_000,
  }));
  assertClose(priced.costCny, 0.04);

  priced = priceAssistantEvent(usageEvent({
    time: lunch,
    model: 'deepseek-v4-pro',
    inputTokens: 1_000_000,
    cacheReadTokens: 1_000_000,
    outputTokens: 1_000_000,
  }));
  assertClose(priced.costCny, 4.5 + 0.15 + 13.5);

  priced = priceAssistantEvent(usageEvent({
    time: peak,
    model: 'deepseek-v4-pro',
    inputTokens: 1_000_000,
    cacheReadTokens: 1_000_000,
    outputTokens: 1_000_000,
  }));
  assertClose(priced.costCny, 9 + 0.3 + 27);

  priced = priceAssistantEvent(usageEvent({
    time: peak, cacheWriteTokens: 1_000_000,
  }));
  assert.equal(priced.costCny, 0);
  assert.equal(priced.priced, true);

  // Session timestamps come from the workstation clock. Shifting a recorded
  // peak-hour timestamp back by an hour must price it at the off-peak rate.
  const shifted = priceAssistantEvent(usageEvent({
    time: at('2026-12-28T01:30:00Z'),
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
  }), -HOUR_MS);
  assertClose(shifted.costCny, 5);
});

test('event pricing respects Chinese holidays, non-DeepSeek routes and unknown models', () => {
  const pricedHoliday = priceAssistantEvent(usageEvent({
    time: at('2026-02-17T02:00:00Z'), // Spring Festival, normally a peak weekday hour
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
  }));
  assertClose(pricedHoliday.costCny, 5);

  const otherProvider = priceAssistantEvent(usageEvent({
    time: at('2026-12-28T01:30:00Z'),
    provider: 'openrouter',
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
  }));
  assert.equal(otherProvider.costCny, 0);
  assert.equal(otherProvider.priced, true);

  const unknownModel = priceAssistantEvent(usageEvent({
    time: at('2026-12-28T01:30:00Z'), model: 'deepseek-future-model',
    inputTokens: 1_000_000,
  }));
  assert.equal(unknownModel.costCny, 0);
  assert.equal(unknownModel.priced, false);

  const nonAssistant = priceAssistantEvent(usageEvent({
    time: at('2026-12-28T01:30:00Z'), type: 'step/end',
    inputTokens: 1_000_000,
  }));
  assert.equal(nonAssistant.costCny, 0);
  assert.equal(nonAssistant.priced, true);

  const unknownYear = priceAssistantEvent(usageEvent({
    time: at('2028-01-03T02:00:00Z'),
    inputTokens: 1_000_000,
  }));
  assert.equal(unknownYear.costCny, 0);
  assert.equal(unknownYear.priced, false);
});

test('hourly aggregation uses the rolling window and marks unknown models as partial', () => {
  const now = at('2026-12-28T04:30:00Z');
  const cutoff = now - HOUR_MS;
  const events = [
    usageEvent({
      time: at('2026-12-28T03:29:59Z'),
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    }),
    usageEvent({
      time: at('2026-12-28T03:45:00Z'),
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    }),
    usageEvent({
      time: at('2026-12-28T04:15:00Z'),
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    }),
    usageEvent({
      time: at('2026-12-28T04:31:00Z'),
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    }),
    usageEvent({
      time: at('2026-12-28T04:20:00Z'),
      type: 'step/end',
      inputTokens: 1_000_000,
    }),
  ];

  let result = summarizeUsageEvents(events, cutoff, now);
  assertClose(result.costCny, 10 + 5);
  assert.equal(result.partial, false);

  result = summarizeUsageEvents([
    usageEvent({
      time: at('2026-12-28T04:15:00Z'),
      inputTokens: 1_000_000,
    }),
    usageEvent({
      time: at('2026-12-28T04:20:00Z'),
      model: 'deepseek-unknown',
      inputTokens: 1_000_000,
    }),
  ], cutoff, now);
  assertClose(result.costCny, 1);
  assert.equal(result.partial, true);
});

test('balance summarises topped-up and granted wallets in every non-zero currency', () => {
  assert.deepEqual(plain(summarizeAccountBalance(null)), {
    state: 'signed-out', wallets: [],
  });
  assert.deepEqual(plain(summarizeAccountBalance({ status: 'failed' })), {
    state: 'failed', wallets: [],
  });

  let balance = summarizeAccountBalance({
    status: 'ready',
    value: [
      { currency: 'USD', balance: '1.50' },
      { currency: 'CNY', balance: '10.00' },
    ],
    bonusWallets: [
      { currency: 'USD', balance: '0.25' },
      { currency: 'CNY', balance: '2.00' },
    ],
  });
  assert.deepEqual(plain(balance), {
    state: 'ready',
    wallets: [
      { currency: 'USD', amount: 1.75 },
      { currency: 'CNY', amount: 12 },
    ],
  });

  balance = summarizeAccountBalance({
    status: 'ready',
    value: [{ currency: 'CNY', balance: '12.00' }],
    bonusWallets: [],
  });
  assert.deepEqual(plain(balance), {
    state: 'ready', wallets: [{ currency: 'CNY', amount: 12 }],
  });

  balance = summarizeAccountBalance({
    status: 'ready',
    value: [
      { currency: 'USD', balance: '0E-16' },
      { currency: 'CNY', balance: '3.50' },
    ],
    bonusWallets: [],
  });
  assert.deepEqual(plain(balance), {
    state: 'ready', wallets: [{ currency: 'CNY', amount: 3.5 }],
  });

  balance = summarizeAccountBalance({
    status: 'ready', value: [], bonusWallets: [],
  });
  assert.deepEqual(plain(balance), {
    state: 'ready', wallets: [{ currency: 'USD', amount: 0 }],
  });
});

test('money formatting uses locale separators and a precise small yuan estimate', () => {
  assert.equal(formatMoney(5.2, 'USD', 2, 'en'), '$5.20');
  assert.equal(formatMoney(5.2, 'USD', 2, 'ru'), '$5,20');
  assert.equal(formatMoney(12, 'CNY', 2, 'ru'), '¥12,00');
  assert.equal(formatMoney(-1, 'USD', 2, 'en'), '-$1.00');

  assert.equal(formatCnySpend(0, 'ru'), '≈ ¥0,00');
  assert.equal(formatCnySpend(0.04, 'ru'), '≈ ¥0,04');
  assert.equal(formatCnySpend(0.0018, 'en'), '≈ ¥0.0018');
  assert.equal(formatCnySpend(0.0018, 'ru'), '≈ ¥0,0018');
  assert.equal(formatCnySpend(0.00001, 'en'), '≈ <¥0.0001');
  assert.equal(formatCnySpend(0.00001, 'ru'), '≈ <¥0,0001');

  assert.equal(formatBalanceAmount({
    state: 'ready', wallets: [{ currency: 'USD', amount: 5.2 }],
  }, 'ru'), '$5,20');
  assert.equal(formatBalanceAmount({
    state: 'ready',
    wallets: [
      { currency: 'USD', amount: 5.2 },
      { currency: 'CNY', amount: 100 },
    ],
  }, 'ru'), '$5,20 · ¥100,00');
  assert.equal(formatBalanceAmount({
    state: 'ready', wallets: [{ currency: 'USD', amount: 0.005 }],
  }, 'en'), '$0.0050');
  assert.equal(formatBalanceAmount({ state: 'signed-out', wallets: [] }, 'en'), null);
});

test('subagent summaries receive a subagent history address', () => {
  assert.deepEqual(plain(sessionAddress({ sessionId: 'top', origin: 'user' })), {
    kind: 'session', sessionId: 'top',
  });
  assert.deepEqual(plain(sessionAddress({
    sessionId: 'child', origin: 'subagent', parentSessionId: 'top',
  })), {
    kind: 'subagent',
    parentSessionId: 'top',
    childSessionId: 'child',
    mode: 'unknown',
  });
  assert.equal(sessionAddress({ sessionId: 'child', origin: 'subagent' }), null);
});

test('host reads authoritative time from the timeanddate Date header', async () => {
  let called;
  const sample = await fetchNetworkTime(async (url, options) => {
    called = { url, options };
    return {
      ok: true,
      status: 200,
      headers: new Headers({ date: 'Sun, 27 Dec 2026 11:13:46 GMT' }),
    };
  });
  assert.equal(called.url, 'https://www.timeanddate.com/worldclock/russia/moscow');
  assert.equal(called.options.method, 'HEAD');
  assert.equal(called.options.redirect, 'follow');
  const base = at('2026-12-27T11:13:46Z');
  assert.ok(sample.now >= base + 500 && sample.now < base + 5000);
  assert.equal(sample.source, 'https://www.timeanddate.com/worldclock/russia/moscow');
  assert.ok(Number.isFinite(sample.fetchedAt));
  assert.ok(Number.isFinite(sample.rttMs));
});

test('host plugin registers an anonymous exact time route', () => {
  const routes = [];
  applyHost({
    effect(fn) {
      return fn();
    },
    webServer: {
      register(route) {
        routes.push(route);
        return () => {};
      },
    },
  });
  assert.equal(routes.length, 1);
  assert.equal(routes[0].kind, 'exact');
  assert.equal(routes[0].path, '/plugins/deepseek-tariff-widget/time');
  assert.equal(routes[0].auth, 'anonymous');
  assert.equal(typeof routes[0].resource, 'function');
});

test('client time helpers read the host sample and the Moscow fallback', async () => {
  let requested;
  const now = await fetchTimeFromHost(async (url, options) => {
    requested = { url, options };
    return new Response(JSON.stringify({ ok: true, now: 123456789000 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }, { protocol: 'http:', origin: 'http://127.0.0.1:59102' });
  assert.equal(now, 123456789000);
  assert.equal(requested.url, 'http://127.0.0.1:59102/plugins/deepseek-tariff-widget/time');
  assert.equal(requested.options.cache, 'no-store');

  const fallback = await fetchTimeFromFallback(async () => new Response(JSON.stringify({
    year: 2026,
    month: 12,
    day: 27,
    hour: 14,
    minute: 16,
    seconds: 45,
    milliSeconds: 250,
  }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  }));
  assert.equal(fallback, at('2026-12-27T11:16:45.250Z'));
});

test('loaders read account balance, aggregate recent sessions, paginate history, and skip old rows on rescan', async () => {
  const fixedNow = at('2026-12-28T04:30:00Z');
  const { plugin: fixedPlugin } = loadClient({ now: fixedNow });
  const calls = { list: 0, events: [], balances: [] };
  let registered;

  const mainFirstPage = [
    {
      type: 'event',
      event: usageEvent({
        time: at('2026-12-28T04:15:00Z'),
        seq: 11,
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
      }),
    },
    { type: 'event', event: { type: 'step/end', seq: 10, time: at('2026-12-28T04:14:59Z'), data: {} } },
  ];
  const mainSecondPage = [
    {
      type: 'event',
      event: usageEvent({
        time: at('2026-12-28T03:45:00Z'),
        seq: 9,
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
      }),
    },
    { type: 'event', event: { type: 'step/end', seq: 8, time: at('2026-12-28T03:20:00Z'), data: {} } },
  ];
  const childPage = [{
    type: 'event',
    event: usageEvent({
      time: at('2026-12-28T04:10:00Z'),
      seq: 2,
      inputTokens: 500_000,
    }),
  }];
  const oldPage = [{
    type: 'event',
    event: usageEvent({
      time: at('2026-12-28T02:30:00Z'),
      seq: 1,
      inputTokens: 1_000_000,
    }),
  }];

  const ctx = {
    effect(fn) {
      return fn();
    },
    locale: {
      register() {
        return () => {};
      },
      getLocale() {
        return { active: 'ru' };
      },
    },
    slots: {
      inject(name, callback) {
        assert.equal(name, 'shell.overlay');
        return callback();
      },
      register(options) {
        registered = options;
        return () => {};
      },
    },
    remote: {
      account: {
        async getBalance(metadata) {
          calls.balances.push(metadata);
          return {
            ok: true,
            value: {
              status: 'ready',
              value: [
                { currency: 'USD', balance: '1.50' },
                { currency: 'CNY', balance: '10.00' },
              ],
              bonusWallets: [
                { currency: 'USD', balance: '0.25' },
                { currency: 'CNY', balance: '2.00' },
              ],
            },
          };
        },
      },
      session: {
        async list(request, signal) {
          calls.list += 1;
          assert.deepEqual(plain(request), {});
          assert.ok(signal);
          return {
            ok: true,
            value: {
              items: [
                { sessionId: 's-main', updatedAt: fixedNow - 5 * MINUTE_MS, running: false },
                {
                  sessionId: 's-child',
                  parentSessionId: 's-main',
                  origin: 'subagent',
                  updatedAt: fixedNow - 10 * MINUTE_MS,
                  running: false,
                },
                { sessionId: 's-old', updatedAt: fixedNow - 3 * HOUR_MS, running: false },
                { sessionId: 's-ancient', updatedAt: fixedNow - 48 * HOUR_MS, running: false },
              ],
            },
          };
        },
        async events(request, signal) {
          calls.events.push(request);
          assert.ok(signal);
          if (request.address.kind === 'subagent') {
            assert.deepEqual(plain(request.address), {
              kind: 'subagent',
              parentSessionId: 's-main',
              childSessionId: 's-child',
              mode: 'unknown',
            });
            return { ok: true, value: { records: childPage, hasMore: false } };
          }
          if (request.address.sessionId === 's-main') {
            if (request.beforeSeq === undefined) {
              return { ok: true, value: { records: mainFirstPage, hasMore: true } };
            }
            assert.equal(request.beforeSeq, 10);
            return { ok: true, value: { records: mainSecondPage, hasMore: true } };
          }
          if (request.address.sessionId === 's-old') {
            return { ok: true, value: { records: oldPage, hasMore: false } };
          }
          if (request.address.sessionId === 's-ancient') {
            throw new Error('an old idle session must not enter the hourly scan');
          }
          throw new Error(`unexpected session address: ${JSON.stringify(request.address)}`);
        },
      },
    },
  };

  fixedPlugin.apply(ctx);
  const loaders = registered.inject();
  const signal = new AbortController().signal;

  const balance = await loaders.loadBalance(signal);
  assert.deepEqual(plain(balance), {
    state: 'ready',
    wallets: [
      { currency: 'USD', amount: 1.75 },
      { currency: 'CNY', amount: 12 },
    ],
  });
  assert.equal(calls.balances.length, 1);
  assert.equal(calls.balances[0].version, '0.4.0-rc.1');
  assert.equal(calls.balances[0].locale, 'ru');
  assert.equal(typeof calls.balances[0].timezoneOffsetSeconds, 'number');

  let spend = await loaders.loadSpend(signal);
  assert.equal(spend.state, 'ready');
  assert.equal(spend.partial, false);
  assertClose(spend.cny, 10 + 5 + 0.5);
  assert.equal(calls.list, 1);
  assert.equal(calls.events.filter(request => request.address.sessionId === 's-main').length, 2);
  assert.equal(calls.events.filter(request => request.address.kind === 'subagent').length, 1);
  assert.equal(calls.events.filter(request => request.address.sessionId === 's-old').length, 1);
  assert.equal(calls.events.filter(request => request.address.sessionId === 's-ancient').length, 0);

  const oldCallsBefore = calls.events.filter(request => request.address.sessionId === 's-old').length;
  spend = await loaders.loadSpend(signal);
  assert.equal(spend.state, 'ready');
  assertClose(spend.cny, 10 + 5 + 0.5);
  assert.equal(calls.list, 2);
  assert.equal(
    calls.events.filter(request => request.address.sessionId === 's-old').length,
    oldCallsBefore,
    'an old idle session should not be reread before the next periodic full scan',
  );
});

test('loader reports partial spend for unknown models and failed balance failures', async () => {
  const fixedNow = at('2026-12-28T04:30:00Z');
  const { plugin: fixedPlugin } = loadClient({ now: fixedNow });
  let registered;

  const ctx = {
    effect(fn) {
      return fn();
    },
    locale: {
      register() {
        return () => {};
      },
      getLocale() {
        return { active: 'en' };
      },
    },
    slots: {
      inject(name, callback) {
        return callback();
      },
      register(options) {
        registered = options;
        return () => {};
      },
    },
    remote: {
      account: {
        async getBalance() {
          return { ok: true, value: null };
        },
      },
      session: {
        async list() {
          return {
            ok: true,
            value: {
              items: [{ sessionId: 's-main', updatedAt: fixedNow - MINUTE_MS, running: false }],
            },
          };
        },
        async events() {
          return {
            ok: true,
            value: {
              records: [
                {
                  event: usageEvent({
                    time: at('2026-12-28T04:15:00Z'),
                    seq: 2,
                    inputTokens: 1_000_000,
                  }),
                },
                {
                  event: usageEvent({
                    time: at('2026-12-28T04:20:00Z'),
                    seq: 3,
                    model: 'deepseek-unknown',
                    inputTokens: 1_000_000,
                  }),
                },
              ],
              hasMore: false,
            },
          };
        },
      },
    },
  };

  fixedPlugin.apply(ctx);
  const loaders = registered.inject();
  const signal = new AbortController().signal;
  assert.deepEqual(plain(await loaders.loadBalance(signal)), {
    state: 'signed-out', wallets: [],
  });
  const spend = await loaders.loadSpend(signal);
  assert.equal(spend.state, 'ready');
  assert.equal(spend.partial, true);
  assertClose(spend.cny, 1);
});

test('the package directory is the one under test', () => {
  assert.ok(fileURLToPath(packageDir).endsWith('/deepseek-tariff-widget/'));
});
