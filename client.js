window.__ModuleLoader__.load({
  id: '@local/deepseek-tariff-widget',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'deepseekTariff';
    const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
    const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;
    const HOUR_MS = 60 * 60 * 1000;
    const MINUTE_MS = 60 * 1000;
    const FINANCE_REFRESH_MS = 60 * 1000;
    const FINANCE_REQUEST_TIMEOUT_MS = 45 * 1000;
    const SPEND_SCAN_BUDGET_MS = 15 * 1000;
    const BROAD_RESCAN_MS = 5 * MINUTE_MS;
    const BROAD_RESCAN_WINDOW_MS = 24 * HOUR_MS;
    const SESSION_SCAN_SLACK_MS = 5 * MINUTE_MS;
    const MAX_SESSIONS_PER_SCAN = 60;
    const MAX_HISTORY_PAGES = 20;
    const FALLBACK_CLIENT_VERSION = '0.4.0-rc.1';
    const CLOCK_REFRESH_MS = 5 * 60 * 1000;
    const TIME_ROUTE = '/plugins/deepseek-tariff-widget/time';
    const FALLBACK_TIME_URL = 'https://timeapi.io/api/Time/current/zone?timeZone=Europe/Moscow';

    // Official DeepSeek billing windows in Beijing time. The widget displays
    // them in Moscow time as 04:00–07:00 and 09:00–13:00.
    const PEAK_WINDOWS = [
      {
        startMinute: 9 * 60,
        endMinute: 12 * 60,
        displayStartMinute: 4 * 60,
        displayEndMinute: 7 * 60,
      },
      {
        startMinute: 14 * 60,
        endMinute: 18 * 60,
        displayStartMinute: 9 * 60,
        displayEndMinute: 13 * 60,
      },
    ];

    // Official days off announced by China's State Council. Only weekdays matter
    // for DeepSeek's schedule; weekends are always off-peak, including make-up
    // working weekends. Sources are listed in README.md.
    const HOLIDAY_RANGES = {
      2026: [
        ['2026-01-01', '2026-01-03'], // New Year
        ['2026-02-15', '2026-02-23'], // Spring Festival
        ['2026-04-04', '2026-04-06'], // Qingming
        ['2026-05-01', '2026-05-05'], // Labour Day
        ['2026-06-19', '2026-06-21'], // Dragon Boat Festival
        ['2026-09-25', '2026-09-27'], // Mid-Autumn Festival
        ['2026-10-01', '2026-10-07'], // National Day
      ],
      2027: [
        ['2027-01-01', '2027-01-03'], // New Year
        ['2027-02-05', '2027-02-13'], // Spring Festival
        ['2027-04-03', '2027-04-05'], // Qingming
        ['2027-05-01', '2027-05-05'], // Labour Day
        ['2027-06-09', '2027-06-09'], // Dragon Boat Festival
        ['2027-09-15', '2027-09-15'], // Mid-Autumn Festival
        ['2027-10-01', '2027-10-07'], // National Day
      ],
    };

    // Official DeepSeek list prices in CNY per million tokens, from
    // https://api-docs.deepseek.com/zh-cn/quick_start/pricing/ (checked 2026-12-27).
    // Off-peak rates are exactly half of peak rates; cache writes are not billed.
    const DEEPSEEK_PRICES_CNY_PER_MILLION = {
      flash: {
        cheap: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
        expensive: { cacheHit: 0.04, cacheMiss: 2, output: 8 },
      },
      pro: {
        cheap: { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
        expensive: { cacheHit: 0.3, cacheMiss: 9, output: 27 },
      },
    };
    const FLASH_MODEL_IDS = new Set([
      'deepseek-flash',
      'deepseek-v4-flash',
      'deepseek-v4-flash-vision-exp',
      'deepseek-chat',
      'deepseek-reasoner',
    ]);
    const PRO_MODEL_IDS = new Set(['deepseek-v4-pro']);
    const DEEPSEEK_ROUTE = /^deepseek(?:-|$)/;
    const CURRENCY_SYMBOLS = { USD: '$', CNY: '¥' };

    const DICTIONARIES = {
      en: {
        'brand': 'DeepSeek API',
        'status.cheap': 'Cheap time now',
        'status.expensive': 'Expensive time now',
        'countdown.toCheap': 'Cheap rate in',
        'countdown.toExpensive': 'Expensive rate in',
        'meta.peak': 'Peak: 04:00–07:00, 09:00–13:00 (Moscow)',
        'meta.weekend': 'Chinese weekend — cheap rate all day',
        'meta.holiday': 'Chinese public holiday — cheap rate all day',
        'meta.calendarMissing': "China's holidays for {year} aren't included: weekday-only estimate",
        'gauge.cheap': 'cheap',
        'gauge.peak': 'peak',
        'gauge.now': 'MSK {time}',
        'gauge.noPeaks': 'no peaks today',
        'gauge.aria': 'Moscow 24-hour timeline, now {time}. Green is the cheap rate, red marks peaks: {peaks}.',
        'clock.unsynced': 'Time is not synced',
        'finance.spend': 'DSH spend (1 h)',
        'finance.balance': 'Balance',
        'finance.loading': '…',
        'finance.signedOut': 'Signed out',
        'finance.failed': 'Unavailable',
        'finance.partialValue': '{value} · partial',
        'finance.tooltip': 'DSH spend is an estimate for the last 60 minutes from DSH session logs, in yuan at official DeepSeek list prices as of 2026-12-27. Other DeepSeek clients and calls without recorded usage are not included. Balance is the current DeepSeek account total (topped-up and granted credit) in every currency with a non-zero wallet.',
        'duration.hours': '{hours}:{minutes}:{seconds}',
        'duration.days': '{days}d {hours}:{minutes}:{seconds}',
        'widget.aria': '{status}. {label}: {countdown}. {spendLabel}: {spendValue}. {balanceLabel}: {balanceValue}.',
        'widget.tooltip': 'The off-peak rate is half of the peak rate. Peak hours are 04:00–07:00 and 09:00–13:00 Moscow time on weekdays, excluding Chinese public holidays. Source: the official DeepSeek API pricing page.',
      },
      ru: {
        'brand': 'DeepSeek API',
        'status.cheap': 'Сейчас дешёвое время',
        'status.expensive': 'Сейчас дорогое время',
        'countdown.toCheap': 'До дешёвого тарифа',
        'countdown.toExpensive': 'До дорогого тарифа',
        'meta.peak': 'Пик: 04:00–07:00, 09:00–13:00 (Москва)',
        'meta.weekend': 'Выходные по календарю КНР — дешёвый тариф весь день',
        'meta.holiday': 'Праздник по календарю КНР — дешёвый тариф весь день',
        'meta.calendarMissing': 'Праздники КНР за {year} год не учтены: расчёт по будням',
        'gauge.cheap': 'дёшево',
        'gauge.peak': 'пик',
        'gauge.now': 'МСК {time}',
        'gauge.noPeaks': 'сегодня без пиков',
        'gauge.aria': 'Шкала суток по Москве, сейчас {time}. Зелёный — дешёвый тариф, красный — пиковые часы: {peaks}.',
        'clock.unsynced': 'Время не синхронизировано',
        'finance.spend': 'Расход DSH за 1 ч',
        'finance.balance': 'Остаток',
        'finance.loading': '…',
        'finance.signedOut': 'Нет входа',
        'finance.failed': 'Недоступно',
        'finance.partialValue': '{value} · неполно',
        'finance.tooltip': 'Расход DSH — оценка за последние 60 минут по журналам сессий DSH в юанях по официальным ценам DeepSeek на 27.12.2026. Другие клиенты DeepSeek и вызовы без данных об использовании токенов не включаются. Остаток — текущий баланс аккаунта DeepSeek (пополнение и бонусы) по всем валютам с ненулевой суммой.',
        'duration.hours': '{hours}:{minutes}:{seconds}',
        'duration.days': '{days} д {hours}:{minutes}:{seconds}',
        'widget.aria': '{status}. {label}: {countdown}. {spendLabel}: {spendValue}. {balanceLabel}: {balanceValue}.',
        'widget.tooltip': 'Дешёвый тариф стоит вдвое меньше дорогого. Пиковые часы: 04:00–07:00 и 09:00–13:00 по московскому времени по будням, кроме праздников КНР. Источник: официальная страница цен DeepSeek API.',
      },
    };

    // Floating widget in the bottom-right corner.
    const CARD_STYLE = {
      position: 'fixed',
      right: 'max(12px, env(safe-area-inset-right))',
      bottom: 'max(12px, env(safe-area-inset-bottom))',
      boxSizing: 'border-box',
      width: '304px',
      maxWidth: 'calc(100vw - 24px)',
      padding: '10px 12px 11px',
      borderRadius: '12px',
      border: '1px solid var(--dsw-alias-border-l2)',
      background: 'var(--dsw-alias-bg-layer-1)',
      boxShadow: 'var(--dsw-elevation-panel, none)',
      color: 'var(--dsw-alias-label-primary)',
      fontFamily: 'inherit',
      fontSize: '12px',
      lineHeight: '16px',
      textAlign: 'start',
      pointerEvents: 'auto',
    };
    const HEADER_ROW_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: '10px',
      rowGap: '2px',
    };
    const BRAND_GROUP_STYLE = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      minWidth: 0,
    };
    const BRAND_STYLE = {
      fontSize: '11px',
      lineHeight: '16px',
      fontWeight: 600,
      letterSpacing: '0.01em',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
    };
    const STATUS_STYLE = {
      fontSize: '12px',
      lineHeight: '16px',
      fontWeight: 600,
      color: 'var(--dsw-alias-label-primary)',
    };
    const DATE_ROW_STYLE = {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: '10px',
      rowGap: '2px',
      marginTop: '6px',
      fontSize: '11px',
      lineHeight: '15px',
      fontVariantNumeric: 'tabular-nums',
    };
    const DATE_TEXT_STYLE = {
      color: 'var(--dsw-alias-label-primary)',
      fontWeight: 600,
    };
    const DATE_TIME_STYLE = {
      color: 'var(--dsw-alias-label-secondary)',
      fontWeight: 600,
      whiteSpace: 'nowrap',
    };
    const COUNTDOWN_ROW_STYLE = {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: '12px',
      rowGap: '2px',
      marginTop: '6px',
    };
    const COUNTDOWN_LABEL_STYLE = {
      fontSize: '11px',
      lineHeight: '16px',
      fontWeight: 500,
      color: 'var(--dsw-alias-label-secondary)',
    };
    const TIMER_STYLE = {
      fontSize: '17px',
      lineHeight: '20px',
      fontWeight: 600,
      letterSpacing: '0.01em',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
      color: 'var(--dsw-alias-label-primary)',
    };
    const GAUGE_STYLE = { marginTop: '8px' };
    const GAUGE_META_ROW_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: '10px',
      rowGap: '2px',
      fontSize: '11px',
      lineHeight: '14px',
      color: 'var(--dsw-alias-label-secondary)',
    };
    const LEGEND_GROUP_STYLE = {
      display: 'inline-flex',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: '10px',
      rowGap: '2px',
      minWidth: 0,
    };
    const LEGEND_ITEM_STYLE = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      whiteSpace: 'nowrap',
    };
    const LEGEND_DOT_STYLE = {
      width: '6px',
      height: '6px',
      borderRadius: '999px',
      flex: 'none',
    };
    const GAUGE_NOTE_STYLE = {
      marginLeft: 'auto',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
    };
    const TIMELINE_STYLE = {
      position: 'relative',
      height: '10px',
      marginTop: '2px',
    };
    const TIMELINE_LABEL_ROW_STYLE = {
      position: 'relative',
      height: '12px',
      marginTop: '4px',
    };
    const TIMELINE_LABEL_STYLE = {
      position: 'absolute',
      top: 0,
      transform: 'translateX(-50%)',
      fontSize: '10px',
      lineHeight: '12px',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums',
    };
    const TIMELINE_TRACK_STYLE = {
      position: 'absolute',
      inset: 0,
      overflow: 'hidden',
      borderRadius: '999px',
      background: 'var(--dsw-alias-state-success-primary)',
    };
    const TIMELINE_PEAK_STYLE = {
      position: 'absolute',
      top: 0,
      bottom: 0,
      background: 'var(--dsw-alias-state-error-primary)',
    };
    const TIMELINE_MARKER_STYLE = {
      position: 'absolute',
      top: '50%',
      width: '10px',
      height: '10px',
      boxSizing: 'border-box',
      borderRadius: '999px',
      border: '2px solid var(--dsw-alias-bg-layer-1)',
      background: 'var(--dsw-alias-label-primary)',
      transform: 'translate(-50%, -50%)',
    };
    const TIMELINE_AXIS_STYLE = {
      position: 'relative',
      height: '12px',
      marginTop: '2px',
      fontSize: '10px',
      lineHeight: '12px',
      color: 'var(--dsw-alias-label-secondary)',
      fontVariantNumeric: 'tabular-nums',
    };
    const TIMELINE_EDGE_STYLE = {
      position: 'absolute',
      top: 0,
      fontSize: '10px',
      lineHeight: '12px',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums',
    };
    const FINANCE_ROW_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '2px',
      marginTop: '8px',
      paddingTop: '7px',
      borderTop: '1px solid var(--dsw-alias-border-l1)',
    };
    const FINANCE_LINE_STYLE = {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      columnGap: '12px',
      minWidth: 0,
    };
    const FINANCE_LABEL_STYLE = {
      fontSize: '11px',
      lineHeight: '16px',
      fontWeight: 500,
      color: 'var(--dsw-alias-label-secondary)',
    };
    const FINANCE_VALUE_STYLE = {
      fontSize: '13px',
      lineHeight: '18px',
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
      color: 'var(--dsw-alias-label-primary)',
      whiteSpace: 'nowrap',
      textAlign: 'end',
    };
    const META_STYLE = {
      marginTop: '5px',
      fontSize: '11px',
      lineHeight: '15px',
      color: 'var(--dsw-alias-label-secondary)',
      overflowWrap: 'anywhere',
    };

    function pad2(value) {
      return String(value).padStart(2, '0');
    }

    function hasHolidayCalendar(year) {
      return Object.prototype.hasOwnProperty.call(HOLIDAY_RANGES, year);
    }

    function dateKey(year, month, day) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }

    function isHoliday(year, month, day) {
      const ranges = HOLIDAY_RANGES[year];
      if (ranges === undefined) return false;
      const key = dateKey(year, month, day);
      for (const [from, to] of ranges) {
        if (key >= from && key <= to) return true;
      }
      return false;
    }

    function zonedParts(ms, offsetMs) {
      const date = new Date(ms + offsetMs);
      const year = date.getUTCFullYear();
      const month = date.getUTCMonth() + 1;
      const day = date.getUTCDate();
      const hour = date.getUTCHours();
      const minute = date.getUTCMinutes();
      const second = date.getUTCSeconds();
      const millisecond = date.getUTCMilliseconds();
      return {
        year,
        month,
        day,
        weekday: date.getUTCDay(),
        millisecondOfDay: (((hour * 60 + minute) * 60 + second) * 1000) + millisecond,
        dayStartMs: Date.UTC(year, month - 1, day) - offsetMs,
      };
    }

    // Moscow has used UTC+3 without daylight saving time since 2014.
    function moscowParts(ms) {
      return zonedParts(ms, MOSCOW_OFFSET_MS);
    }

    // The official DeepSeek billing schedule is evaluated in Beijing time.
    function beijingParts(ms) {
      return zonedParts(ms, BEIJING_OFFSET_MS);
    }

    function getState(now) {
      const local = beijingParts(now);
      const holiday = isHoliday(local.year, local.month, local.day);
      const weekend = local.weekday === 0 || local.weekday === 6;
      let activePeak = null;

      if (!weekend && !holiday) {
        for (const peak of PEAK_WINDOWS) {
          if (local.millisecondOfDay >= peak.startMinute * MINUTE_MS
            && local.millisecondOfDay < peak.endMinute * MINUTE_MS) {
            activePeak = peak;
            break;
          }
        }
      }

      if (activePeak !== null) {
        const nextChangeAt = local.dayStartMs + activePeak.endMinute * MINUTE_MS;
        return {
          phase: 'expensive',
          nextChangeAt,
          nextPhase: 'cheap',
          holiday,
          weekend,
          currentYearKnown: hasHolidayCalendar(local.year),
          missingCalendarYear: hasHolidayCalendar(local.year) ? null : local.year,
        };
      }

      // Off-peak: find the start of the next weekday peak window.
      let dayStartMs = local.dayStartMs;
      let nextPeak = null;
      for (let offset = 0; offset <= 370 && nextPeak === null; offset += 1) {
        const day = beijingParts(dayStartMs + 12 * 60 * 60 * 1000);
        const isWeekday = day.weekday >= 1 && day.weekday <= 5;
        if (isWeekday && !isHoliday(day.year, day.month, day.day)) {
          for (const peak of PEAK_WINDOWS) {
            const candidate = dayStartMs + peak.startMinute * MINUTE_MS;
            if (candidate > now) {
              nextPeak = { at: candidate, year: day.year };
              break;
            }
          }
        }
        dayStartMs += DAY_MS;
      }

      // A weekday peak always exists within a week; this only guards corrupted input.
      if (nextPeak === null) {
        nextPeak = {
          at: local.dayStartMs + 7 * DAY_MS + PEAK_WINDOWS[0].startMinute * MINUTE_MS,
          year: beijingParts(local.dayStartMs + 7 * DAY_MS).year,
        };
      }

      const missingCalendarYear = !hasHolidayCalendar(local.year)
        ? local.year
        : (!hasHolidayCalendar(nextPeak.year) ? nextPeak.year : null);

      return {
        phase: 'cheap',
        nextChangeAt: nextPeak.at,
        nextPhase: 'expensive',
        holiday,
        weekend,
        currentYearKnown: hasHolidayCalendar(local.year),
        missingCalendarYear,
      };
    }

    function formatCountdown(remainingMs, t) {
      const totalSeconds = Math.ceil(Math.max(0, remainingMs) / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      const params = {
        days: String(days),
        hours: pad2(hours),
        minutes: pad2(minutes),
        seconds: pad2(seconds),
      };
      return t(days > 0 ? 'duration.days' : 'duration.hours', params);
    }

    function formatMinuteOfDay(totalMinutes) {
      const minutes = ((Math.trunc(totalMinutes) % 1440) + 1440) % 1440;
      return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
    }

    function formatMoscowClock(now) {
      const local = moscowParts(now);
      return formatMinuteOfDay(Math.floor(local.millisecondOfDay / MINUTE_MS));
    }

    function formatMoscowDate(now, locale) {
      try {
        const text = new Intl.DateTimeFormat(numberLocale(locale), {
          timeZone: 'Europe/Moscow',
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        }).format(new Date(now));
        return text.charAt(0).toUpperCase() + text.slice(1);
      } catch {
        const local = moscowParts(now);
        return `${pad2(local.day)}.${pad2(local.month)}.${local.year}`;
      }
    }

    async function fetchTimeFromHost(fetchImpl = globalThis.fetch, locationLike = globalThis.location) {
      if (!locationLike || !/^https?:$/.test(locationLike.protocol)) {
        throw new Error('no HTTP origin for host time route');
      }
      const origin = String(locationLike.origin).replace(/\/$/, '');
      const response = await fetchImpl(`${origin}${TIME_ROUTE}`, {
        cache: 'no-store',
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`host time route returned HTTP ${response.status}`);
      const data = await response.json();
      if (!data || data.ok !== true || !Number.isFinite(data.now)) {
        throw new Error('host time route returned an invalid sample');
      }
      return data.now;
    }

    async function fetchTimeFromFallback(fetchImpl = globalThis.fetch) {
      const response = await fetchImpl(FALLBACK_TIME_URL, {
        cache: 'no-store',
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`fallback time source returned HTTP ${response.status}`);
      const data = await response.json();
      const now = Date.UTC(
        Number(data.year),
        Number(data.month) - 1,
        Number(data.day),
        Number(data.hour),
        Number(data.minute),
        Number(data.seconds),
        Number(data.milliSeconds) || 0,
      ) - MOSCOW_OFFSET_MS;
      if (!Number.isFinite(now)) throw new Error('fallback time source returned an invalid sample');
      return now;
    }

    function getDayTimeline(now) {
      const local = moscowParts(now);
      const firstPeakStart = local.dayStartMs
        + PEAK_WINDOWS[0].displayStartMinute * MINUTE_MS;
      const hasPeaks = getState(firstPeakStart).phase === 'expensive';
      const peaks = hasPeaks
        ? PEAK_WINDOWS.map(peak => ({
          from: formatMinuteOfDay(peak.displayStartMinute),
          to: formatMinuteOfDay(peak.displayEndMinute),
          leftFraction: peak.displayStartMinute / 1440,
          widthFraction: (peak.displayEndMinute - peak.displayStartMinute) / 1440,
        }))
        : [];
      return {
        peaks,
        now: formatMinuteOfDay(local.millisecondOfDay / MINUTE_MS),
        nowFraction: Math.min(1, Math.max(0, local.millisecondOfDay / DAY_MS)),
      };
    }

    function positiveNumber(value) {
      const number = Number(value);
      return Number.isFinite(number) && number > 0 ? number : 0;
    }

    function pricingTierForModel(model) {
      if (typeof model !== 'string') return null;
      if (PRO_MODEL_IDS.has(model)) return 'pro';
      if (FLASH_MODEL_IDS.has(model)) return 'flash';
      return null;
    }

    /**
     * Price one durable Session event at the tariff in force when the event was
     * recorded. Non-model events are free; an unrecognised DeepSeek model is
     * reported as unpriced so the aggregate can mark the estimate incomplete.
     */
    function priceAssistantEvent(event, recordedToRealOffsetMs = 0) {
      if (!event || event.type !== 'assistant/message') {
        return { costCny: 0, priced: true };
      }
      const data = event.data;
      const usage = data && data.usage;
      const source = data && data.message && data.message.source;
      if (!usage || !source) return { costCny: 0, priced: true };
      if (typeof source.provider !== 'string' || !DEEPSEEK_ROUTE.test(source.provider)) {
        return { costCny: 0, priced: true };
      }
      const tierName = pricingTierForModel(source.model);
      if (tierName === null) return { costCny: 0, priced: false };
      const at = Number(event.time) + recordedToRealOffsetMs;
      if (!Number.isFinite(at)) return { costCny: 0, priced: false };

      const state = getState(at);
      if (!state.currentYearKnown) return { costCny: 0, priced: false };
      const rates = DEEPSEEK_PRICES_CNY_PER_MILLION[tierName][state.phase];
      const cacheMissTokens = positiveNumber(usage.inputTokens);
      const cacheHitTokens = positiveNumber(usage.cacheReadTokens);
      const outputTokens = positiveNumber(usage.outputTokens);
      // cacheWriteTokens is deliberately absent: DeepSeek does not bill cache writes.
      const costCny = (
        cacheMissTokens * rates.cacheMiss
        + cacheHitTokens * rates.cacheHit
        + outputTokens * rates.output
      ) / 1_000_000;
      return { costCny, priced: true };
    }

    function summarizeUsageEvents(events, cutoff, now, recordedToRealOffsetMs = 0) {
      let costCny = 0;
      let priced = true;
      for (const event of events) {
        if (!event || event.type !== 'assistant/message') continue;
        const recordedAt = Number(event.time);
        const at = recordedAt + recordedToRealOffsetMs;
        if (!Number.isFinite(recordedAt) || !Number.isFinite(at) || at < cutoff || at > now) continue;
        const result = priceAssistantEvent(event, recordedToRealOffsetMs);
        costCny += result.costCny;
        if (!result.priced) priced = false;
      }
      return { costCny, partial: !priced };
    }

    function summarizeAccountBalance(balance) {
      if (balance === null || balance === undefined) {
        return { state: 'signed-out', wallets: [] };
      }
      if (balance.status !== 'ready') {
        return { state: 'failed', wallets: [] };
      }

      const totals = new Map();
      for (const wallets of [balance.value, balance.bonusWallets]) {
        if (!Array.isArray(wallets)) continue;
        for (const wallet of wallets) {
          if (!wallet || (wallet.currency !== 'USD' && wallet.currency !== 'CNY')) continue;
          const amount = Number(wallet.balance);
          if (!Number.isFinite(amount)) continue;
          totals.set(wallet.currency, (totals.get(wallet.currency) || 0) + amount);
        }
      }

      const wallets = ['USD', 'CNY']
        .filter(currency => totals.has(currency) && totals.get(currency) !== 0)
        .map(currency => ({ currency, amount: totals.get(currency) }));
      return {
        state: 'ready',
        wallets: wallets.length > 0 ? wallets : [{ currency: 'USD', amount: 0 }],
      };
    }

    function sessionAddress(summary) {
      if (summary.origin === 'subagent') {
        if (typeof summary.parentSessionId !== 'string' || summary.parentSessionId.length === 0) {
          return null;
        }
        return {
          kind: 'subagent',
          parentSessionId: summary.parentSessionId,
          childSessionId: summary.sessionId,
          mode: 'unknown',
        };
      }
      return { kind: 'session', sessionId: summary.sessionId };
    }

    async function readSessionUsage(ctx, summary, cutoff, now, signal, recordedToRealOffsetMs = 0) {
      const address = sessionAddress(summary);
      if (address === null) return { costCny: 0, partial: true, lastUsageAt: 0 };

      let costCny = 0;
      let partial = false;
      let lastUsageAt = 0;
      let beforeSeq;
      let hasMore = false;
      let pages = 0;

      while (pages < MAX_HISTORY_PAGES) {
        signal.throwIfAborted();
        const request = { address };
        if (beforeSeq !== undefined) request.beforeSeq = beforeSeq;
        const result = await ctx.remote.session.events(request, signal);
        if (!result.ok) throw new Error('session history unavailable');
        const records = Array.isArray(result.value && result.value.records)
          ? result.value.records
          : [];
        hasMore = result.value && result.value.hasMore === true;
        if (records.length === 0) break;

        let minSeq = Infinity;
        let reachedCutoff = false;
        for (const record of records) {
          const event = record && typeof record === 'object' && record.event
            ? record.event
            : record;
          if (!event || typeof event !== 'object') continue;
          const seq = Number(event.seq);
          if (Number.isFinite(seq)) minSeq = Math.min(minSeq, seq);
          const at = Number(event.time);
          if (Number.isFinite(at) && at < cutoff) {
            reachedCutoff = true;
            continue;
          }
          if (event.type !== 'assistant/message' || !Number.isFinite(at) || at > now) continue;
          const priced = priceAssistantEvent(event, recordedToRealOffsetMs);
          costCny += priced.costCny;
          if (!priced.priced) partial = true;
          if (at > lastUsageAt) lastUsageAt = at;
        }

        pages += 1;
        if (!hasMore || reachedCutoff) break;
        if (!Number.isFinite(minSeq) || (beforeSeq !== undefined && minSeq >= beforeSeq)) {
          partial = true;
          break;
        }
        beforeSeq = minSeq;
      }

      if (pages >= MAX_HISTORY_PAGES && hasMore) partial = true;
      return { costCny, partial, lastUsageAt };
    }

    function numberLocale(locale) {
      return typeof locale === 'string' && locale.toLowerCase().startsWith('ru')
        ? 'ru-RU'
        : 'en-US';
    }

    function formatNumber(value, digits, locale) {
      const options = {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      };
      try {
        return new Intl.NumberFormat(numberLocale(locale), options).format(value);
      } catch {
        return value.toFixed(digits);
      }
    }

    function formatMoney(amount, currency, digits, locale) {
      if (!Number.isFinite(amount)) return '—';
      const symbol = CURRENCY_SYMBOLS[currency] || `${currency} `;
      const sign = amount < 0 ? '-' : '';
      return `${sign}${symbol}${formatNumber(Math.abs(amount), digits, locale)}`;
    }

    function formatCnySpend(amount, locale) {
      if (!Number.isFinite(amount)) return '—';
      const digits = amount > 0 && amount < 0.01 ? 4 : 2;
      if (amount > 0 && Number(amount.toFixed(digits)) === 0) {
        return `≈ <${formatMoney(0.0001, 'CNY', 4, locale)}`;
      }
      return `≈ ${formatMoney(amount, 'CNY', digits, locale)}`;
    }

    function formatBalanceAmount(balance, locale) {
      if (!balance || balance.state !== 'ready' || !Array.isArray(balance.wallets)) return null;
      const parts = [];
      for (const wallet of balance.wallets) {
        if (!wallet || !Number.isFinite(wallet.amount)) continue;
        const abs = Math.abs(wallet.amount);
        const digits = abs > 0 && abs < 0.01 ? 4 : 2;
        parts.push(formatMoney(wallet.amount, wallet.currency, digits, locale));
      }
      return parts.length > 0 ? parts.join(' · ') : null;
    }

    function TariffWidget({
      t, loadBalance, loadSpend, getLocale, clockNow, syncClock, getClockState,
    }) {
      const [now, setNow] = React.useState(() => clockNow());
      const [finance, setFinance] = React.useState(() => ({
        balance: { state: 'loading', wallets: [] },
        spend: { state: 'loading', cny: null, partial: false },
      }));
      const loadersRef = React.useRef({ loadBalance, loadSpend });
      loadersRef.current = { loadBalance, loadSpend };
      const clockRef = React.useRef({ clockNow, syncClock, getClockState });
      clockRef.current = { clockNow, syncClock, getClockState };

      React.useEffect(() => {
        let disposed = false;
        const tick = () => {
          if (!disposed) setNow(clockRef.current.clockNow());
        };
        tick();
        void clockRef.current.syncClock().then(tick);
        const timer = setInterval(tick, 1000);
        const syncTimer = setInterval(() => {
          void clockRef.current.syncClock().then(tick);
        }, CLOCK_REFRESH_MS);
        return () => {
          disposed = true;
          clearInterval(timer);
          clearInterval(syncTimer);
        };
      }, []);

      React.useEffect(() => {
        let disposed = false;
        let inFlight = false;
        let controller = null;

        const refresh = async () => {
          if (disposed || inFlight) return;
          inFlight = true;
          const requestController = new AbortController();
          controller = requestController;
          const signal = requestController.signal;
          const loaders = loadersRef.current;
          const applyResult = (key, value) => {
            if (disposed || signal.aborted) return;
            setFinance(previous => ({ ...previous, [key]: value }));
          };

          const balanceTask = Promise.resolve()
            .then(() => loaders.loadBalance(signal))
            .then(
              value => applyResult('balance', value),
              () => applyResult('balance', {
                state: 'failed', wallets: [],
              }),
            );
          const spendTask = Promise.resolve()
            .then(() => loaders.loadSpend(signal))
            .then(
              value => applyResult('spend', value),
              () => applyResult('spend', {
                state: 'failed', cny: null, partial: false,
              }),
            );

          // A hung session-history RPC must not leave the widget saying "…" forever.
          let timeoutId;
          const timedOut = new Promise(resolve => {
            timeoutId = setTimeout(() => {
              requestController.abort();
              if (!disposed) {
                setFinance(previous => ({
                  ...previous,
                  balance: previous.balance.state === 'loading'
                    ? { state: 'failed', wallets: [] }
                    : previous.balance,
                  spend: previous.spend.state === 'loading'
                    ? { state: 'failed', cny: null, partial: false }
                    : previous.spend,
                }));
              }
              resolve();
            }, FINANCE_REQUEST_TIMEOUT_MS);
          });
          await Promise.race([
            Promise.allSettled([balanceTask, spendTask]),
            timedOut,
          ]);
          clearTimeout(timeoutId);
          inFlight = false;
        };

        void clockRef.current.syncClock().then(refresh);
        const financeTimer = setInterval(() => { void refresh(); }, FINANCE_REFRESH_MS);
        return () => {
          disposed = true;
          if (controller !== null) controller.abort();
          clearInterval(financeTimer);
        };
      }, []);

      const state = getState(now);
      const countdown = formatCountdown(state.nextChangeAt - now, t);
      const status = t(state.phase === 'cheap' ? 'status.cheap' : 'status.expensive');
      const countdownLabel = t(
        state.phase === 'cheap' ? 'countdown.toExpensive' : 'countdown.toCheap',
      );
      const clockState = typeof getClockState === 'function'
        ? getClockState()
        : { synced: true, error: false };
      const meta = clockState.error && !clockState.synced
        ? t('clock.unsynced')
        : (state.missingCalendarYear !== null
          ? t('meta.calendarMissing', { year: String(state.missingCalendarYear) })
          : (state.holiday
            ? t('meta.holiday')
            : (state.weekend ? t('meta.weekend') : t('meta.peak'))));
      const accent = state.phase === 'cheap'
        ? 'var(--dsw-alias-state-success-primary)'
        : 'var(--dsw-alias-state-warn-primary)';

      const locale = typeof getLocale === 'function' ? getLocale() : 'en';
      const dateText = formatMoscowDate(now, locale);
      const spendBaseText = finance.spend.state === 'ready'
        ? formatCnySpend(finance.spend.cny, locale)
        : t(finance.spend.state === 'loading' ? 'finance.loading' : 'finance.failed');
      const spendText = finance.spend.state === 'ready' && finance.spend.partial
        ? t('finance.partialValue', { value: spendBaseText })
        : spendBaseText;
      const balanceText = finance.balance.state === 'loading'
        ? t('finance.loading')
        : (finance.balance.state === 'signed-out'
          ? t('finance.signedOut')
          : (finance.balance.state === 'failed'
            ? t('finance.failed')
            : (formatBalanceAmount(finance.balance, locale) || t('finance.failed'))));
      const spendLabel = t('finance.spend');
      const balanceLabel = t('finance.balance');
      const busy = finance.balance.state === 'loading' || finance.spend.state === 'loading';
      const timeline = getDayTimeline(now);
      const peaksLabel = timeline.peaks.length > 0
        ? timeline.peaks.map(peak => `${peak.from}–${peak.to}`).join(', ')
        : t('gauge.noPeaks');
      const gaugeAria = t('gauge.aria', { time: timeline.now, peaks: peaksLabel });

      return h('aside', {
        role: 'group',
        'aria-label': t('widget.aria', {
          status,
          label: countdownLabel,
          countdown,
          spendLabel,
          spendValue: spendText,
          balanceLabel,
          balanceValue: balanceText,
        }),
        'aria-description': t('finance.tooltip'),
        'aria-busy': busy ? 'true' : 'false',
        title: t('widget.tooltip'),
        'data-tariff-widget': 'deepseek',
        style: CARD_STYLE,
      },
      h('div', { style: HEADER_ROW_STYLE },
        h('span', { style: BRAND_GROUP_STYLE },
          h('span', {
            'aria-hidden': true,
            style: {
              flex: 'none',
              width: '7px',
              height: '7px',
              borderRadius: '999px',
              background: accent,
              boxShadow: `0 0 0 3px color-mix(in srgb, ${accent} 18%, transparent)`,
            },
          }),
          h('span', { style: BRAND_STYLE }, t('brand')),
        ),
        h('span', { style: STATUS_STYLE }, status),
      ),
      h('div', { style: DATE_ROW_STYLE },
        h('span', { style: DATE_TEXT_STYLE }, dateText),
        h('span', { style: DATE_TIME_STYLE },
          t('gauge.now', { time: timeline.now })),
      ),
      h('div', { style: COUNTDOWN_ROW_STYLE },
        h('span', { style: COUNTDOWN_LABEL_STYLE }, countdownLabel),
        h('span', { style: TIMER_STYLE }, countdown),
      ),
      h('div', { style: GAUGE_STYLE },
        h('div', { style: GAUGE_META_ROW_STYLE },
          h('span', { style: LEGEND_GROUP_STYLE },
            h('span', { style: LEGEND_ITEM_STYLE },
              h('span', {
                'aria-hidden': true,
                style: {
                  ...LEGEND_DOT_STYLE,
                  background: 'var(--dsw-alias-state-success-primary)',
                },
              }),
              t('gauge.cheap'),
            ),
            h('span', { style: LEGEND_ITEM_STYLE },
              h('span', {
                'aria-hidden': true,
                style: {
                  ...LEGEND_DOT_STYLE,
                  background: 'var(--dsw-alias-state-error-primary)',
                },
              }),
              t('gauge.peak'),
            ),
          ),
          timeline.peaks.length === 0
            ? h('span', { style: GAUGE_NOTE_STYLE }, t('gauge.noPeaks'))
            : null,
        ),
        timeline.peaks.length > 0
          ? h('div', { style: TIMELINE_LABEL_ROW_STYLE, 'aria-hidden': true },
            ...timeline.peaks.map((peak, index) => h('span', {
              key: `start-${index}`,
              style: {
                ...TIMELINE_LABEL_STYLE,
                left: `${peak.leftFraction * 100}%`,
              },
            }, peak.from)))
          : null,
        h('div', {
          role: 'img',
          'aria-label': gaugeAria,
          style: TIMELINE_STYLE,
        },
        h('div', { style: TIMELINE_TRACK_STYLE, 'aria-hidden': true },
          ...timeline.peaks.map((peak, index) => h('span', {
            key: `peak-${index}`,
            style: {
              ...TIMELINE_PEAK_STYLE,
              left: `${peak.leftFraction * 100}%`,
              width: `${peak.widthFraction * 100}%`,
            },
          }))),
        h('span', {
          'aria-hidden': true,
          style: {
            ...TIMELINE_MARKER_STYLE,
            left: `${timeline.nowFraction * 100}%`,
          },
        })),
        h('div', { style: TIMELINE_AXIS_STYLE, 'aria-hidden': true },
          h('span', { style: { ...TIMELINE_EDGE_STYLE, left: 0 } }, '00:00'),
          ...timeline.peaks.map((peak, index) => h('span', {
            key: `end-${index}`,
            style: {
              ...TIMELINE_LABEL_STYLE,
              left: `${(peak.leftFraction + peak.widthFraction) * 100}%`,
            },
          }, peak.to)),
          h('span', { style: { ...TIMELINE_EDGE_STYLE, right: 0 } }, '24:00')),
      ),
      h('div', { style: FINANCE_ROW_STYLE, title: t('finance.tooltip') },
        h('div', { style: FINANCE_LINE_STYLE },
          h('span', { style: FINANCE_LABEL_STYLE }, spendLabel),
          h('span', { style: FINANCE_VALUE_STYLE }, spendText),
        ),
        h('div', { style: FINANCE_LINE_STYLE },
          h('span', { style: FINANCE_LABEL_STYLE }, balanceLabel),
          h('span', { style: FINANCE_VALUE_STYLE }, balanceText),
        ),
      ),
      h('div', { style: META_STYLE }, meta));
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(NS, DICTIONARIES),
        'deepseek tariff: dictionaries',
      );

      const clientVersion = typeof process !== 'undefined'
        && process.env
        && typeof process.env.DSH_CLIENT_VERSION === 'string'
        && process.env.DSH_CLIENT_VERSION.length > 0
        ? process.env.DSH_CLIENT_VERSION
        : FALLBACK_CLIENT_VERSION;
      const getLocale = () => ctx.locale.getLocale().active;
      const trackedSessions = new Map();
      let lastBroadScanAt = 0;
      const clock = { offsetMs: 0, synced: false, error: false };
      let clockSyncPromise = null;
      const clockNow = () => Date.now() + clock.offsetMs;
      const getClockState = () => ({ synced: clock.synced, error: clock.error });
      const syncClock = () => {
        if (clockSyncPromise !== null) return clockSyncPromise;
        clockSyncPromise = (async () => {
          try {
            let sampleNow;
            try {
              sampleNow = await fetchTimeFromHost();
            } catch {
              sampleNow = await fetchTimeFromFallback();
            }
            clock.offsetMs = sampleNow - Date.now();
            clock.synced = true;
            clock.error = false;
          } catch {
            clock.error = true;
          } finally {
            clockSyncPromise = null;
          }
        })();
        return clockSyncPromise;
      };

      const loadBalance = async (signal) => {
        const result = await ctx.remote.account.getBalance({
          version: clientVersion,
          locale: getLocale(),
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        });
        if (signal.aborted) return { state: 'failed', wallets: [] };
        if (!result.ok) return { state: 'failed', wallets: [] };
        return summarizeAccountBalance(result.value);
      };

      const loadSpend = async (signal) => {
        const now = Date.now();
        const cutoff = now - HOUR_MS;
        const listResult = await ctx.remote.session.list({}, signal);
        if (signal.aborted) return { state: 'failed', cny: null, partial: false };
        if (!listResult.ok) return { state: 'failed', cny: null, partial: false };
        const items = Array.isArray(listResult.value && listResult.value.items)
          ? listResult.value.items
          : [];

        const broadScan = now - lastBroadScanAt >= BROAD_RESCAN_MS;
        const recentFloor = cutoff - SESSION_SCAN_SLACK_MS;
        const broadFloor = cutoff - BROAD_RESCAN_WINDOW_MS;
        const candidates = [];
        for (const summary of items) {
          if (!summary || typeof summary.sessionId !== 'string') continue;
          const updatedAt = Number(summary.updatedAt);
          const trackedAt = trackedSessions.get(summary.sessionId) || 0;
          if (summary.running === true
            || (Number.isFinite(updatedAt) && updatedAt >= recentFloor)
            || (broadScan && Number.isFinite(updatedAt) && updatedAt >= broadFloor)
            || trackedAt >= cutoff) {
            candidates.push(summary);
          }
        }
        const priority = (summary) => {
          if ((trackedSessions.get(summary.sessionId) || 0) >= cutoff) return 2;
          return summary.running === true ? 1 : 0;
        };
        candidates.sort((left, right) => (
          priority(right) - priority(left)
          || (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0)
        ));
        if (broadScan) lastBroadScanAt = now;

        let cny = 0;
        let partial = candidates.length > MAX_SESSIONS_PER_SCAN;
        const scanStartedAt = Date.now();
        for (const summary of candidates.slice(0, MAX_SESSIONS_PER_SCAN)) {
          if (signal.aborted) return { state: 'failed', cny: null, partial: false };
          if (Date.now() - scanStartedAt >= SPEND_SCAN_BUDGET_MS) {
            partial = true;
            break;
          }
          try {
            const result = await readSessionUsage(
              ctx, summary, cutoff, now, signal, clock.offsetMs,
            );
            cny += result.costCny;
            if (result.partial) partial = true;
            if (result.lastUsageAt > (trackedSessions.get(summary.sessionId) || 0)) {
              trackedSessions.set(summary.sessionId, result.lastUsageAt);
            }
          } catch {
            if (signal.aborted) return { state: 'failed', cny: null, partial: false };
            partial = true;
          }
        }
        for (const [sessionId, lastUsageAt] of trackedSessions) {
          if (lastUsageAt < cutoff) trackedSessions.delete(sessionId);
        }
        return { state: 'ready', cny, partial };
      };

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'deepseek-tariff-widget',
        order: 50,
        locale: NS,
        inject: () => ({
          loadBalance, loadSpend, getLocale, clockNow, syncClock, getClockState,
        }),
      }, TariffWidget));
    }

    const plugin = {
      inject: ['slots', 'locale', 'remote', 'remote:account', 'remote:session'],
      apply,
    };

    // Non-enumerable seam for the bundled Node tests; the Client loader ignores it.
    Object.defineProperty(plugin, '__test', {
      value: Object.freeze({
        getState,
        getOfficialState: getState,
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
        DEEPSEEK_PRICES_CNY_PER_MILLION,
      }),
    });
    return plugin;
  },
});
