import { describe, expect, it } from 'vitest';
import {
  COUNTRY_CODES, CURRENCY_CODES, countryFlag, countryName, countryOptions, currencyDigits, currencyName,
  daysUntil, defaultCurrencyFor, formatDate, fromZonedInputValue, toZonedInputValue, formatDateTime, formatMoney, formatNumber, formatPriceLine, isCountryCode,
  isCurrencyCode, isValidLocale, isValidTimeZone, officialCurrencyFor, relativeTime, suggestedCurrencyFor, timeZoneOptions, toMillis
} from '../src/lib/international';
import { CATALOGUES, en, missingKeys, t } from '../src/lib/i18n';

describe('countries', () => {
  it('lists unique ISO codes that the runtime recognises', () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    expect(COUNTRY_CODES.length).toBeGreaterThan(230);
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    for (const code of COUNTRY_CODES) {
      expect(/^[A-Z]{2}$/.test(code), code).toBe(true);
      expect(names.of(code) !== code, `${code} is not a known region`).toBe(true);
    }
  });
  it('is not limited to Nigeria', () => {
    for (const code of ['NG', 'US', 'GB', 'IN', 'BR', 'DE', 'ZA', 'JP', 'KE', 'AU']) expect(isCountryCode(code)).toBe(true);
    expect(isCountryCode('XX')).toBe(false);
    expect(isCountryCode('ng')).toBe(false);
  });
  it('gives names, flags and sorted options', () => {
    expect(countryName('NG', 'en')).toBe('Nigeria');
    expect(countryFlag('NG')).toBe('🇳🇬');
    expect(countryFlag('x')).toBe('');
    const options = countryOptions('en');
    expect(options).toHaveLength(COUNTRY_CODES.length);
    expect(options[0].name.localeCompare(options[1].name, 'en')).toBeLessThan(1);
  });
});

describe('currencies', () => {
  it('lists unique ISO codes that the runtime recognises across global territories', () => {
    expect(new Set(CURRENCY_CODES).size).toBe(CURRENCY_CODES.length);
    expect(CURRENCY_CODES.length).toBe(154);
    const names = new Intl.DisplayNames(['en'], { type: 'currency' });
    for (const code of CURRENCY_CODES) expect(names.of(code) !== code, `${code} is not a known currency`).toBe(true);
    for (const code of ['NGN', 'USD', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR', 'INR', 'BRL', 'JPY', 'XCG', 'ZWG', 'SLE', 'DZD', 'JMD']) {
      expect(isCurrencyCode(code), code).toBe(true);
    }
    expect(isCurrencyCode('BTC')).toBe(false);
    expect(currencyName('NGN', 'en')).toBe('Nigerian Naira');
  });
  it('knows minor-unit digits', () => {
    expect(currencyDigits('USD')).toBe(2);
    expect(currencyDigits('JPY')).toBe(0);
    expect(currencyDigits('KWD')).toBe(3);
  });
  it('formats money in the provider currency with an explicit code and never converts', () => {
    expect(formatMoney(5000, 'NGN', 'en-US')).toEqual({ text: '₦5,000', code: 'NGN' });
    expect(formatMoney(25, 'USD', 'en-US')).toEqual({ text: '$25', code: 'USD' });
    expect(formatMoney(25.5, 'USD', 'en-US').text).toBe('$25.50');
    expect(formatMoney(1500, 'JPY', 'en-US').text).toBe('¥1,500');
    expect(formatMoney(NaN, 'USD', 'en-US').text).toBe('—');
  });
  it('keeps $ currencies distinguishable through the code', () => {
    expect(formatPriceLine({ priceAmount: 40, currency: 'CAD', pricingType: 'fixed' }, 'en-US')).toMatch(/CAD$/);
    expect(formatPriceLine({ priceAmount: 40, currency: 'AUD', pricingType: 'fixed' }, 'en-US')).toMatch(/AUD$/);
  });
  it('prefixes starting prices and handles missing prices', () => {
    expect(formatPriceLine({ priceAmount: 3000, currency: 'NGN', pricingType: 'starting_at' }, 'en-US')).toBe('From ₦3,000 NGN');
    expect(formatPriceLine({ priceAmount: 3000, currency: 'NGN', pricingType: 'fixed' }, 'en-US')).toBe('₦3,000 NGN');
    expect(formatPriceLine({}, 'en-US')).toBe('Contact for pricing');
  });
});

describe('dates, time zones and numbers', () => {
  const noonUtc = Date.UTC(2026, 11, 12, 13, 0, 0); // 12 Dec 2026 13:00 UTC
  it('shows the same instant in the viewer time zone with the zone name', () => {
    const lagos = formatDateTime(noonUtc, { locale: 'en-GB', timeZone: 'Africa/Lagos' });
    const utc = formatDateTime(noonUtc, { locale: 'en-GB', timeZone: 'UTC' });
    const tokyo = formatDateTime(noonUtc, { locale: 'en-GB', timeZone: 'Asia/Tokyo' });
    expect(lagos).toContain('14:00');
    expect(utc).toContain('13:00');
    expect(tokyo).toContain('22:00');
    expect(lagos).toMatch(/GMT\+1|WAT/);
  });
  it('formats dates by locale', () => {
    expect(formatDate(noonUtc, { locale: 'en-US', timeZone: 'UTC' })).toBe('Dec 12, 2026');
    expect(formatDate(noonUtc, { locale: 'en-GB', timeZone: 'UTC' })).toBe('12 Dec 2026');
    expect(formatDate(undefined)).toBe('');
  });
  it('formats relative time', () => {
    const now = Date.UTC(2026, 11, 12, 13, 0, 0);
    expect(relativeTime(now - 2 * 60_000, now, { locale: 'en' })).toMatch(/2/);
    expect(relativeTime(now - 3 * 3_600_000, now, { locale: 'en' })).toMatch(/3/);
    expect(relativeTime(now - 10_000, now, { locale: 'en' })).toMatch(/now/);
    expect(relativeTime(now - 30 * 86_400_000, now, { locale: 'en-US', timeZone: 'UTC' })).toMatch(/2026/);
    expect(relativeTime(undefined, now)).toBe('');
  });
  it('counts days until a deadline', () => {
    const now = Date.UTC(2026, 11, 1, 0, 0, 0);
    expect(daysUntil(now + 3 * 86_400_000, now)).toBe(3);
    expect(daysUntil(now - 86_400_000, now)).toBe(-1);
    expect(daysUntil(undefined, now)).toBeNull();
  });
  it('validates locales and time zones', () => {
    expect(isValidLocale('en-NG')).toBe(true);
    expect(isValidLocale('not a locale!!')).toBe(false);
    expect(isValidTimeZone('Africa/Lagos')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(timeZoneOptions().length).toBeGreaterThan(5);
  });
  it('converts timestamp shapes and formats numbers', () => {
    expect(toMillis(1234)).toBe(1234);
    expect(toMillis({ seconds: 2 })).toBe(2000);
    expect(toMillis({ toMillis: () => 99 })).toBe(99);
    expect(toMillis(null)).toBe(0);
    expect(formatNumber(1234.56, 'en-US')).toBe('1,234.6');
    expect(formatNumber(1234.56, 'de-DE')).toBe('1.234,6');
  });
});

describe('language catalogue', () => {
  it('has every key defined for the fallback language', () => {
    expect(missingKeys(en)).toEqual([]);
    for (const [code, catalogue] of Object.entries(CATALOGUES)) expect(missingKeys(catalogue), code).toEqual([]);
  });
  it('looks up, interpolates and falls back', () => {
    expect(t('nav.home')).toBe('Home');
    expect(t('does.not.exist')).toBe('does.not.exist');
    expect(en['notice.noPayments']).toContain('not proof of payment');
  });
  it('labels each of the five bottom-navigation items', () => {
    for (const key of ['nav.home', 'nav.marketplace', 'nav.orders', 'nav.messages', 'nav.account']) expect(t(key)).not.toBe(key);
  });
});

describe('datetime-local helpers', () => {
  const noonUtc = Date.UTC(2026, 11, 12, 13, 0, 0);
  it('shows an instant as wall-clock time in a zone', () => {
    expect(toZonedInputValue(noonUtc, 'Africa/Lagos')).toBe('2026-12-12T14:00');
    expect(toZonedInputValue(noonUtc, 'Asia/Tokyo')).toBe('2026-12-12T22:00');
    expect(toZonedInputValue(noonUtc, 'UTC')).toBe('2026-12-12T13:00');
  });
  it('reads typed wall-clock time back as the right instant', () => {
    expect(fromZonedInputValue('2026-12-12T14:00', 'Africa/Lagos')).toBe(noonUtc);
    expect(fromZonedInputValue('2026-12-12T22:00', 'Asia/Tokyo')).toBe(noonUtc);
    expect(fromZonedInputValue('2026-12-12T08:00', 'America/New_York')).toBe(noonUtc);          // EST, UTC-5
    expect(fromZonedInputValue('2026-07-01T09:00', 'America/New_York')).toBe(Date.UTC(2026, 6, 1, 13, 0)); // EDT, UTC-4
  });
  it('round-trips and rejects bad input', () => {
    for (const zone of ['Africa/Lagos', 'Asia/Kolkata', 'Pacific/Auckland', 'America/Sao_Paulo']) {
      expect(fromZonedInputValue(toZonedInputValue(noonUtc, zone), zone)).toBe(noonUtc);
    }
    expect(Number.isNaN(fromZonedInputValue('tomorrow', 'UTC'))).toBe(true);
    expect(Number.isNaN(fromZonedInputValue('', 'UTC'))).toBe(true);
  });
});

describe('default currency and explicit fallback', () => {
  it('maps 242 ISO territories accurately and signals fallback explicitly when unmapped', () => {
    expect(defaultCurrencyFor('NG')).toBe('NGN');
    expect(defaultCurrencyFor('DE')).toBe('EUR');
    expect(defaultCurrencyFor('JP')).toBe('JPY');
    expect(officialCurrencyFor('CW')).toBe('XCG');
    expect(officialCurrencyFor('SX')).toBe('XCG');
    expect(officialCurrencyFor('ZW')).toBe('ZWG');
    expect(officialCurrencyFor('BF')).toBe('XOF');
    expect(officialCurrencyFor('CM')).toBe('XAF');
    expect(officialCurrencyFor('SL')).toBe('SLE');

    // PS has no single exclusive ISO 4217 currency, so an explicit fallback is returned rather than mislabeling.
    expect(officialCurrencyFor('PS')).toBeNull();
    expect(suggestedCurrencyFor('PS')).toEqual({ currency: 'USD', isFallback: true, officialCurrency: null });
    expect(suggestedCurrencyFor('ZZ')).toEqual({ currency: 'USD', isFallback: true, officialCurrency: null });
    expect(suggestedCurrencyFor(undefined)).toEqual({ currency: 'USD', isFallback: true, officialCurrency: null });
    expect(suggestedCurrencyFor('KE')).toEqual({ currency: 'KES', isFallback: false, officialCurrency: 'KES' });
  });
  it('only ever suggests currencies the rules accept and leaves only PS as explicit fallback', () => {
    const unmapped = COUNTRY_CODES.filter(code => officialCurrencyFor(code) === null);
    expect(unmapped).toEqual(['PS']);
    for (const code of COUNTRY_CODES) expect(isCurrencyCode(defaultCurrencyFor(code)), code).toBe(true);
  });
});
