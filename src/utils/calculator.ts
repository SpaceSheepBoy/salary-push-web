import { AppLanguage, BenefitSummary, DayStripItem, NextRestInfo, SalarySettings } from '../types';
import { BASELINE_USD_RATES, EQUIVALENCE_CATALOG, formatCurrencyValue, getCurrencySymbol, getExchangeRate } from './constants';

export class EarningsCalculator {
  settings: SalarySettings;
  exchangeRate: number; // from salaryCurrency to displayCurrency

  constructor(settings: SalarySettings, private rates = BASELINE_USD_RATES) {
    this.settings = settings;
    this.exchangeRate = getExchangeRate(settings.salaryCurrency, settings.displayCurrency, rates);
  }

  get annualSalary(): number {
    return this.settings.salaryInputMode === 'monthly'
      ? this.settings.salaryAmount * 12
      : this.settings.salaryAmount;
  }

  get deductionRate(): number {
    if (this.settings.countrySystem === 'france') {
      return this.settings.franceStatus === 'cadre' ? 0.25 : (this.settings.franceStatus === 'non_cadre' ? 0.22 : 0.15);
    }
    if (this.settings.countrySystem === 'china') {
      const fund = (this.settings.chinaHousingFundEnabled ? this.settings.chinaHousingFundRate : 0) / 100;
      const social = this.settings.chinaIncludeSocialSecurity ? 0.105 : 0;
      return fund + social;
    }
    if (this.settings.countrySystem === 'germany') {
      const pension = (this.settings.germanyPensionRate || 9.3) / 100;
      const health = this.settings.germanyIncludeHealth ? 0.10 : 0;
      return pension + health;
    }
    if (this.settings.countrySystem === 'uk') {
      return ((this.settings.ukPensionRate || 5.0) + 8.0) / 100;
    }
    if (this.settings.countrySystem === 'japan') {
      return (this.settings.japanSocialInsuranceRate || 15.0) / 100;
    }
    return (this.settings.customBenefitRate || 10.0) / 100;
  }

  get annualBrut(): number {
    if (this.settings.salaryTaxMode === 'net') {
      return this.annualSalary / Math.max(0.1, 1 - this.deductionRate);
    }
    return this.annualSalary;
  }

  get annualNet(): number {
    if (this.settings.salaryTaxMode === 'net') {
      return this.annualSalary;
    }
    return this.annualSalary * (1 - this.deductionRate);
  }

  get isCountingNet(): boolean {
    return this.settings.tickerBasis !== 'brut';
  }

  get effectiveAnnualSalary(): number {
    return this.isCountingNet ? this.annualNet : this.annualBrut;
  }

  get annualEarnings(): number {
    return this.effectiveAnnualSalary * this.exchangeRate;
  }

  get annualBrutEarnings(): number {
    return this.annualBrut * this.exchangeRate;
  }

  get annualNetEarnings(): number {
    return this.annualNet * this.exchangeRate;
  }

  get monthlySalary(): number {
    return this.settings.salaryInputMode === 'monthly'
      ? this.settings.salaryAmount
      : this.settings.salaryAmount / 12;
  }

  get workHoursPerDay(): number {
    const startMin = this.settings.workStartHour * 60 + this.settings.workStartMinute;
    const endMin = this.settings.workEndHour * 60 + this.settings.workEndMinute;
    return Math.max(0, (endMin - startMin) / 60);
  }

  /**
   * Precise working days calculation:
   * 365 days / 7 = 52.142857 weeks.
   * Total potential working days = 52.142857 * workDaysPerWeek (e.g. 260.71 for 5-day week).
   * Minus statutory public holidays (e.g. 11 days).
   * Minus annual paid leave (e.g. 5-25 days).
   * Minus French RTT days (if applicable).
   * Result = actual working days the user sits at work.
   */
  get workingDaysPerYear(): number {
    const weeksPerYear = 365.25 / 7.0; // 52.1785
    const workDaysPerWeek = this.settings.workDays.length;
    if (workDaysPerWeek === 0) return 0;

    const totalPotentialDays = weeksPerYear * workDaysPerWeek;

    let totalHolidays = Number(this.settings.annualPaidHolidays) + Number(this.settings.annualPublicHolidays);
    if (this.settings.countrySystem === 'france') {
      totalHolidays += Number(this.settings.franceRTTDays);
    }
    return Math.max(1, totalPotentialDays - totalHolidays);
  }

  get workingHoursPerYear(): number {
    return this.workingDaysPerYear * this.workHoursPerDay;
  }

  get dailyEarnings(): number {
    return this.dailyEarningsSalaryCurrency * this.exchangeRate;
  }

  get dailyEarningsSalaryCurrency(): number {
    const workingDays = this.workingDaysPerYear;
    return workingDays > 0 ? this.effectiveAnnualSalary / workingDays : 0;
  }

  get hourlyEarnings(): number {
    return this.workHoursPerDay > 0 ? this.dailyEarnings / this.workHoursPerDay : 0;
  }

  get hourlyEarningsSalaryCurrency(): number {
    return this.workHoursPerDay > 0 ? this.dailyEarningsSalaryCurrency / this.workHoursPerDay : 0;
  }

  get perSecondEarnings(): number {
    return this.hourlyEarnings / 3600;
  }

  isCurrentlyWorking(now: Date = new Date()): boolean {
    const dayOfWeek = now.getDay() + 1; // 1=Sun, 2=Mon...
    if (!this.settings.workDays.includes(dayOfWeek)) return false;

    const currentMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const startMinutes = this.settings.workStartHour * 60 + this.settings.workStartMinute;
    const endMinutes = this.settings.workEndHour * 60 + this.settings.workEndMinute;

    return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
  }

  secondsWorkedToday(now: Date = new Date()): number {
    const dayOfWeek = now.getDay() + 1;
    if (!this.settings.workDays.includes(dayOfWeek)) return 0;

    const start = new Date(now);
    start.setHours(this.settings.workStartHour, this.settings.workStartMinute, 0, 0);

    const end = new Date(now);
    end.setHours(this.settings.workEndHour, this.settings.workEndMinute, 0, 0);

    if (now.getTime() < start.getTime()) return 0;
    const effectiveEnd = Math.min(now.getTime(), end.getTime());
    return Math.max(0, (effectiveEnd - start.getTime()) / 1000);
  }

  secondsUntilEndOfWork(now: Date = new Date()): number {
    if (!this.settings.workDays.includes(now.getDay() + 1) || this.workHoursPerDay <= 0) return 0;

    const end = new Date(now);
    end.setHours(this.settings.workEndHour, this.settings.workEndMinute, 0, 0);
    return Math.max(0, (end.getTime() - now.getTime()) / 1000);
  }

  todayEarnings(now: Date = new Date()): number {
    return this.secondsWorkedToday(now) * this.perSecondEarnings;
  }

  dayProgress(now: Date = new Date()): number {
    const totalSeconds = this.workHoursPerDay * 3600;
    if (totalSeconds <= 0) return 0;
    return Math.min(1.0, this.secondsWorkedToday(now) / totalSeconds);
  }

  benefitSummary(now: Date = new Date()): BenefitSummary {
    const sym = getCurrencySymbol(this.settings.displayCurrency);
    const curr = this.settings.displayCurrency;
    const workHours = this.workHoursPerDay;
    const secondsWorked = this.secondsWorkedToday(now);
    const workingDays = this.workingDaysPerYear;
    const accumulatedFor = (monthlyAmount: number) => {
      if (workHours <= 0 || workingDays <= 0) return 0;
      const perSecond = (monthlyAmount * 12 / workingDays / workHours / 3600) * this.exchangeRate;
      return secondsWorked * perSecond;
    };
    const lang = this.settings.appLanguage;

    if (this.settings.countrySystem === 'china') {
      const housingEnabled = this.settings.chinaHousingFundEnabled;
      const socialEnabled = this.settings.chinaIncludeSocialSecurity;
      const housingRate = housingEnabled ? this.settings.chinaHousingFundRate : 0;
      const socialRate = socialEnabled ? 10 : 0;
      const totalMonthly = this.monthlySalary * ((housingRate * 2 + socialRate) / 100);
      const monthlyDisp = totalMonthly * this.exchangeRate;

      let title = lang === 'zh' ? '公积金' : 'Housing Fund';
      let rateText = housingEnabled ? `${housingRate}%×2` : '0%';
      if (socialEnabled) {
        title = housingEnabled
          ? (lang === 'zh' ? '公积金+社保' : 'Housing+Social')
          : (lang === 'zh' ? '社保' : 'Social Security');
        rateText = housingEnabled ? `${rateText} + ${socialRate}%` : `${socialRate}%`;
      }

      const fmtMonthly = formatCurrencyValue(monthlyDisp, curr, 0);
      const formula = lang === 'zh'
        ? `月入 ${sym}${fmtMonthly} · ${rateText}`
        : `Monthly ${sym}${fmtMonthly} · ${rateText}`;

      return {
        title,
        todayAccumulated: accumulatedFor(totalMonthly),
        monthlyAmount: monthlyDisp,
        formulaText: formula,
      };
    } else if (this.settings.countrySystem === 'france') {
      const cotisationRate = this.settings.franceStatus === 'cadre' ? 0.25 : (this.settings.franceStatus === 'non_cadre' ? 0.22 : 0.15);

      if (this.settings.franceDisplayFocus === 'cotisations') {
        const monthly = (this.annualBrut * cotisationRate) / 12;
        const monthlyDisp = monthly * this.exchangeRate;
        const statusLabel = this.settings.franceStatus === 'cadre' ? 'Cadre' : (this.settings.franceStatus === 'non_cadre' ? 'Non-cadre' : 'Fonctionnaire');
        const fmtMonthly = formatCurrencyValue(monthlyDisp, curr, 0);
        const isBrut = this.settings.salaryTaxMode !== 'net';
        const formula = isBrut
          ? (lang === 'fr' ? `-${fmtMonthly} ${sym}/mois (déduit du brut -${Math.round(cotisationRate * 100)}%)` : `从税前扣除 -${fmtMonthly} ${sym}/月 (-${Math.round(cotisationRate * 100)}%)`)
          : (lang === 'fr' ? `~${fmtMonthly} ${sym}/mois (cotisations ${statusLabel})` : `预估统筹 ~${fmtMonthly} ${sym}/月 (${statusLabel})`);

        return {
          title: lang === 'zh' ? '社保扣缴 Cotisations' : 'Cotisations salariales',
          todayAccumulated: accumulatedFor(monthly),
          monthlyAmount: monthlyDisp,
          formulaText: formula,
        };
      } else if (this.settings.franceDisplayFocus === 'net') {
        const netMonthly = (this.annualNet / 12);
        const netDisp = netMonthly * this.exchangeRate;
        const brutDisp = (this.annualBrut / 12) * this.exchangeRate;
        const brutFmt = formatCurrencyValue(brutDisp, curr, 0);
        const netFmt = formatCurrencyValue(netDisp, curr, 0);

        return {
          title: lang === 'zh' ? '净到手 Net' : 'Net à payer',
          todayAccumulated: accumulatedFor(netMonthly),
          monthlyAmount: netDisp,
          formulaText: `Brut ${brutFmt} ${sym} → Net ${netFmt} ${sym}`,
        };
      } else {
        const monthlyTickets = this.settings.franceDailyTicketRestaurant * (workingDays / 12);
        const monthlyTotal = monthlyTickets + this.settings.franceMonthlyTransport;
        const totalDisp = monthlyTotal * this.exchangeRate;
        const ticketFmt = formatCurrencyValue(this.settings.franceDailyTicketRestaurant * this.exchangeRate, curr, 1);

        return {
          title: lang === 'zh' ? '饭补福利' : 'Tickets Resto',
          todayAccumulated: accumulatedFor(monthlyTotal),
          monthlyAmount: totalDisp,
          formulaText: `Tickets: ${ticketFmt} ${sym}/j + Navigo 50%`,
        };
      }
    } else if (this.settings.countrySystem === 'germany') {
      const pensionRate = (this.settings.germanyPensionRate || 9.3) / 100;
      const totalPensionMonthly = this.monthlySalary * pensionRate * 2.0; // 9.3% AN + 9.3% AG
      const monthlyDisp = totalPensionMonthly * this.exchangeRate;
      const fmtMonthly = formatCurrencyValue(monthlyDisp, curr, 0);

      return {
        title: lang === 'zh' ? '德国法定养老' : (lang === 'de' ? 'Rentenbeitrag' : 'German Pension'),
        todayAccumulated: accumulatedFor(totalPensionMonthly),
        monthlyAmount: monthlyDisp,
        formulaText: `${fmtMonthly} ${sym}/M · 9.3% AN + 9.3% AG`,
      };
    } else if (this.settings.countrySystem === 'uk') {
      const empRate = (this.settings.ukPensionRate || 5.0) / 100;
      const matchRate = (this.settings.ukEmployerMatchRate || 3.0) / 100;
      const totalPensionMonthly = this.monthlySalary * (empRate + matchRate);
      const monthlyDisp = totalPensionMonthly * this.exchangeRate;
      const fmtMonthly = formatCurrencyValue(monthlyDisp, curr, 0);

      return {
        title: lang === 'zh' ? '职业年金 Pension' : 'Workplace Pension',
        todayAccumulated: accumulatedFor(totalPensionMonthly),
        monthlyAmount: monthlyDisp,
        formulaText: `${sym}${fmtMonthly}/mo · 5% + 3% Match`,
      };
    } else if (this.settings.countrySystem === 'japan') {
      const rate = (this.settings.japanSocialInsuranceRate || 15.0) / 100;
      const totalMonthly = this.monthlySalary * rate * 2.0; // 厚生年金+健康保険 劳资对半
      const monthlyDisp = totalMonthly * this.exchangeRate;
      const fmtMonthly = formatCurrencyValue(monthlyDisp, curr, 0);

      return {
        title: lang === 'zh' ? '日本社会保険' : (lang === 'ja' ? '社会保険(年金+健康)' : 'Social Insurance'),
        todayAccumulated: accumulatedFor(totalMonthly),
        monthlyAmount: monthlyDisp,
        formulaText: `${sym}${fmtMonthly}/月 · 厚生年金+健康 折算`,
      };
    } else {
      const rate = this.settings.customBenefitRate / 100;
      const mult = this.settings.customEmployerMatch ? 2.0 : 1.0;
      const totalMonthly = this.monthlySalary * rate * mult;
      const monthlyDisp = totalMonthly * this.exchangeRate;
      const matchText = this.settings.customEmployerMatch ? '×2' : '';
      const fmtMonthly = formatCurrencyValue(monthlyDisp, curr, 0);

      return {
        title: this.settings.customBenefitName || '401(k) / Benefits',
        todayAccumulated: accumulatedFor(totalMonthly),
        monthlyAmount: monthlyDisp,
        formulaText: `${sym}${fmtMonthly}/mo · ${this.settings.customBenefitRate}%${matchText}`,
      };
    }
  }

  workTenure(now: Date = new Date()): { years: number; months: number } {
    // The stored YYYY-MM-DD date is parsed at midnight UTC.
    const start = new Date(this.settings.workStartDate);
    if (!Number.isFinite(start.getTime())) return { years: 0, months: 0 };

    const year = now.getFullYear();
    const month = now.getMonth();
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    // In a shorter month, the anniversary is the last day of the month.
    const anniversaryDay = Math.min(start.getUTCDate(), lastDayOfMonth);
    const monthDifference = (year - start.getUTCFullYear()) * 12 + month - start.getUTCMonth();
    const completedMonths = Math.max(0, monthDifference - (now.getDate() < anniversaryDay ? 1 : 0));
    return { years: Math.floor(completedMonths / 12), months: completedMonths % 12 };
  }

  yearsUntilRetirement(now: Date = new Date()): number {
    const birth = new Date(this.settings.birthday);
    const retireYear = birth.getUTCFullYear() + this.settings.retirementAge;
    // Keep the stored birthday's calendar date in the user's time zone.
    const retireDate = new Date(birth);
    retireDate.setFullYear(retireYear, birth.getUTCMonth(), birth.getUTCDate());
    retireDate.setHours(0, 0, 0, 0);
    const diff = retireDate.getTime() - now.getTime();
    return Math.max(0, Math.round(diff / (365.25 * 24 * 3600 * 1000)));
  }

  nextRestInfo(now: Date = new Date()): NextRestInfo {
    const lang = this.settings.appLanguage;
    const strips: DayStripItem[] = [];

    // 1. Natural week: Monday to Sunday (ISO standard week)
    const currentDay = now.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    const diffToMonday = currentDay === 0 ? -6 : 1 - currentDay;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);

    const WEEKDAY_NAMES: Record<AppLanguage, string[]> = {
      zh: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
      fr: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
      en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      de: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
      ja: ['月', '火', '水', '木', '金', '土', '日'],
    };

    const REST_BADGES: Record<AppLanguage, { rest: string; today: string }> = {
      zh: { rest: '休', today: '今' },
      fr: { rest: 'Repos', today: 'Auj.' },
      en: { rest: 'Off', today: 'Today' },
      de: { rest: 'Frei', today: 'Heute' },
      ja: { rest: '休', today: '今日' },
    };

    const todayDateNumber = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const dMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayOfWeek1To7 = d.getDay() + 1; // 1=Sun, 2=Mon...
      const isWork = this.settings.workDays.includes(dayOfWeek1To7);
      const isToday = dMidnight === todayDateNumber;
      const isPast = dMidnight < todayDateNumber;
      const isFuture = dMidnight > todayDateNumber;

      strips.push({
        id: i,
        weekdayLabel: WEEKDAY_NAMES[lang]?.[i] || WEEKDAY_NAMES.en[i],
        dayNumber: String(d.getDate()),
        isToday,
        isWorkDay: isWork,
        isRestDay: !isWork,
        isPast,
        isFuture,
        isPastOrToday: isPast || isToday,
        restBadgeLabel: REST_BADGES[lang]?.rest || 'Off',
        todayBadgeLabel: REST_BADGES[lang]?.today || 'Today',
      });
    }

    if (this.settings.workDays.length === 0) {
      return { badgeName: '', countdownSeconds: null, startDateFormatted: '', dayStrips: strips };
    }

    let foundOffset = -1;
    let restLength = 1;

    for (let dayOffset = 0; dayOffset <= 14; dayOffset++) {
      const d = new Date(now);
      d.setDate(d.getDate() + dayOffset);
      const dayOfWeek = d.getDay() + 1;

      if (!this.settings.workDays.includes(dayOfWeek)) {
        foundOffset = dayOffset;
        for (let nextOffset = dayOffset + 1; nextOffset <= dayOffset + 14; nextOffset++) {
          const nd = new Date(now);
          nd.setDate(nd.getDate() + nextOffset);
          const nw = nd.getDay() + 1;
          if (!this.settings.workDays.includes(nw)) {
            restLength++;
          } else {
            break;
          }
        }
        break;
      }
    }

    if (foundOffset === -1) {
      return { badgeName: '', countdownSeconds: null, startDateFormatted: '', dayStrips: strips };
    }

    const restStartDate = new Date(now);
    restStartDate.setDate(restStartDate.getDate() + foundOffset);
    if (foundOffset === 0) {
      // Include earlier days in the current break.
      const previousDay = new Date(restStartDate);
      previousDay.setDate(previousDay.getDate() - 1);
      while (!this.settings.workDays.includes(previousDay.getDay() + 1)) {
        restStartDate.setTime(previousDay.getTime());
        restLength++;
        previousDay.setDate(previousDay.getDate() - 1);
      }
    }
    const targetDate = new Date(restStartDate);
    targetDate.setHours(0, 0, 0, 0);
    if (this.workHoursPerDay > 0) {
      targetDate.setDate(targetDate.getDate() - 1);
      targetDate.setHours(this.settings.workEndHour, this.settings.workEndMinute, 0, 0);
    }
    const countdownSeconds = Math.max(0, (targetDate.getTime() - now.getTime()) / 1000);
    const isRestingNow = countdownSeconds === 0;

    const restDayOfWeek = restStartDate.getDay() + 1;
    const isWeekend = restDayOfWeek === 1 || restDayOfWeek === 7;
    const badgeName = isWeekend
      ? (lang === 'zh' ? '周末' : (lang === 'fr' ? 'Week-end' : (lang === 'de' ? 'Wochenende' : (lang === 'ja' ? '週末' : 'Weekend'))))
      : (lang === 'zh' ? '假期' : (lang === 'fr' ? 'Férié' : (lang === 'de' ? 'Feiertag' : (lang === 'ja' ? '祝日' : 'Holiday'))));

    const month = restStartDate.getMonth() + 1;
    const day = restStartDate.getDate();
    let startDateFormatted = '';

    if (isRestingNow) {
      if (lang === 'zh') {
        startDateFormatted = `正在享受中 · 共 ${restLength} 天`;
      } else if (lang === 'fr') {
        startDateFormatted = `En plein repos · ${restLength} jours`;
      } else if (lang === 'de') {
        startDateFormatted = `Aktuell frei · ${restLength} Tage`;
      } else if (lang === 'ja') {
        startDateFormatted = `休暇満喫中 · 計 ${restLength} 日間`;
      } else {
        startDateFormatted = `On break · ${restLength} days`;
      }
    } else {
      if (lang === 'zh') {
        startDateFormatted = `${month}/${day} 起 · 共 ${restLength} 天`;
      } else if (lang === 'fr') {
        startDateFormatted = `Dès le ${day}/${month} · ${restLength} jours`;
      } else if (lang === 'de') {
        startDateFormatted = `Ab ${day}.${month}. · ${restLength} Tage`;
      } else if (lang === 'ja') {
        startDateFormatted = `${month}月${day}日より · ${restLength}日間`;
      } else {
        startDateFormatted = `From ${month}/${day} · ${restLength} days`;
      }
    }

    return {
      badgeName,
      countdownSeconds,
      startDateFormatted,
      dayStrips: strips,
      isRestingNow,
    };
  }

  paydayCountdown(now: Date = new Date()): { days: number; hours: number; isEndOfMonth: boolean; displayLabel: string } {
    const rawDay = this.settings.paydayDay;
    const isEndOfMonth = !Number.isInteger(rawDay) || rawDay < 1 || rawDay > 30;
    const year = now.getFullYear();
    const month = now.getMonth();
    const paydayInMonth = (targetMonth: number) => {
      const lastDay = new Date(year, targetMonth + 1, 0).getDate();
      const day = isEndOfMonth ? lastDay : Math.min(rawDay, lastDay);
      return new Date(year, targetMonth, day);
    };

    let target = paydayInMonth(month);
    if (now.getDate() > target.getDate()) {
      target = paydayInMonth(month + 1);
    }

    const diffSec = Math.max(0, (target.getTime() - now.getTime()) / 1000);
    const days = Math.floor(diffSec / 86400);
    const hours = Math.floor((diffSec % 86400) / 3600);

    return {
      days,
      hours,
      isEndOfMonth,
      displayLabel: isEndOfMonth ? '月底' : `${rawDay}号`,
    };
  }

  // Dedicated Private Custom Wishlist progress
  customWishlistGoal(earnedToday: number): {
    name: string;
    price: number;
    formattedPrice: string;
    saved: number;
    formattedSaved: string;
    remaining: number;
    formattedRemaining: string;
    totalAccumulated: number;
    formattedTotal: string;
    rawPrice: number;
    rawSaved: number;
    rawCurrency: string;
    todayEarned: number;
    progressPercent: number;
    savedPercent: number;
    todayPercent: number;
  } {
    const name = this.settings.customWishlistName || '我的私人心愿';
    const rawPrice = this.settings.customWishlistPrice > 0 ? this.settings.customWishlistPrice : 2000;
    const rawSaved = Math.max(0, this.settings.customWishlistSaved || 0);
    const wishlistCurr = (this.settings.customWishlistCurrency || this.settings.displayCurrency).toUpperCase();
    const displayCurr = this.settings.displayCurrency.toUpperCase();

    // Convert rawPrice and rawSaved to displayCurrency if different
    let convertedPrice = rawPrice;
    let convertedSaved = rawSaved;
    if (wishlistCurr !== displayCurr) {
      const convRate = getExchangeRate(wishlistCurr, displayCurr, this.rates);
      convertedPrice = rawPrice * convRate;
      convertedSaved = rawSaved * convRate;
    }

    const totalAccumulated = convertedSaved + earnedToday;
    const progressPercent = Math.min(100, Math.max(0, (totalAccumulated / convertedPrice) * 100));
    const savedPercent = Math.min(100, Math.max(0, (convertedSaved / convertedPrice) * 100));
    const todayPercent = Math.min(Math.max(0, 100 - savedPercent), Math.max(0, (earnedToday / convertedPrice) * 100));
    const remainingAmount = Math.max(0, convertedPrice - totalAccumulated);

    const formattedPrice = formatCurrencyValue(convertedPrice, this.settings.displayCurrency, 2);
    const formattedSaved = formatCurrencyValue(convertedSaved, this.settings.displayCurrency, 2);
    const formattedRemaining = formatCurrencyValue(remainingAmount, this.settings.displayCurrency, 2);
    const formattedTotal = formatCurrencyValue(totalAccumulated, this.settings.displayCurrency, 2);

    return {
      name,
      price: convertedPrice,
      formattedPrice,
      saved: convertedSaved,
      formattedSaved,
      remaining: remainingAmount,
      formattedRemaining,
      totalAccumulated,
      formattedTotal,
      rawPrice,
      rawSaved,
      rawCurrency: wishlistCurr,
      todayEarned: earnedToday,
      progressPercent,
      savedPercent,
      todayPercent,
    };
  }

  // Month-to-Date Live Earnings
  monthToDateEarnings(now: Date = new Date()): {
    pastDaysEarned: number;
    todayEarned: number;
    totalEarned: number;
    totalExpected: number;
    progressPercent: number;
    pastWorkDays: number;
    totalWorkDaysInMonth: number;
  } {
    const year = now.getFullYear();
    const month = now.getMonth(); // 0-indexed
    const currentDay = now.getDate();

    // Total days in current month
    const totalDaysInMonth = new Date(year, month + 1, 0).getDate();

    let pastWorkDays = 0;
    let totalWorkDaysInMonth = 0;

    for (let d = 1; d <= totalDaysInMonth; d++) {
      const dayDate = new Date(year, month, d);
      const weekday = dayDate.getDay() + 1; // 1=Sun, 2=Mon...
      if (this.settings.workDays.includes(weekday)) {
        totalWorkDaysInMonth++;
        if (d < currentDay) {
          pastWorkDays++;
        }
      }
    }

    const dailyEarnings = this.workHoursPerDay > 0 ? this.dailyEarnings : 0;
    const pastDaysEarned = pastWorkDays * dailyEarnings;
    const todayEarned = this.todayEarnings(now);
    const totalEarned = pastDaysEarned + todayEarned;
    const totalExpected = totalWorkDaysInMonth * dailyEarnings;
    const progressPercent = totalExpected > 0
      ? Math.min(100, Math.max(0, (totalEarned / totalExpected) * 100))
      : 0;

    return {
      pastDaysEarned,
      todayEarned,
      totalEarned,
      totalExpected,
      progressPercent,
      pastWorkDays,
      totalWorkDaysInMonth,
    };
  }

  // Enhanced Reward / Equivalence System
  salaryEquivalence(earnedToday: number): {
    item: typeof EQUIVALENCE_CATALOG[0];
    count: number;
    unitPrice: number;
    isGoal: boolean;
    progressPercent: number;
    formattedPrice: string;
  } {
    const curr = this.settings.displayCurrency.toUpperCase();
    const activeId = this.settings.activeEquivalenceId || 'latte';
    let item = EQUIVALENCE_CATALOG.find((i) => i.id === activeId) || EQUIVALENCE_CATALOG[0];

    let unitPrice = 32;
    if (item.id === 'custom_wishlist') {
      const rawPrice = this.settings.customWishlistPrice || 2000;
      const wishlistCurr = (this.settings.customWishlistCurrency || this.settings.displayCurrency).toUpperCase();
      unitPrice = rawPrice * getExchangeRate(wishlistCurr, curr, this.rates);
      item = {
        ...item,
        name: this.settings.customWishlistName || '我的心愿单',
      };
    } else {
      if (curr === 'EUR') {
        unitPrice = item.prices.EUR;
      } else if (curr === 'USD') {
        unitPrice = item.prices.USD;
      } else if (curr === 'GBP' && item.prices.GBP) {
        unitPrice = item.prices.GBP;
      } else if (curr === 'JPY' && item.prices.JPY) {
        unitPrice = item.prices.JPY;
      } else if (curr === 'CNY') {
        unitPrice = item.prices.CNY;
      } else {
        // Fallback for other currencies: convert from USD or CNY
        const baseUSD = item.prices.USD || (item.prices.CNY / 7.2);
        unitPrice = baseUSD * getExchangeRate('USD', curr, this.rates);
      }
    }

    const count = unitPrice > 0 ? earnedToday / unitPrice : 0;
    const isGoal = Boolean(item.isGoal);
    const progressPercent = Math.min(100, count * 100);
    const formattedPrice = formatCurrencyValue(unitPrice, this.settings.displayCurrency, item.prices.EUR % 1 !== 0 ? 2 : 0);

    return {
      item,
      count,
      unitPrice,
      isGoal,
      progressPercent,
      formattedPrice,
    };
  }
}

export function formatTimeInterval(seconds: number): string {
  const s = Math.floor(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDaysAndTime(seconds: number, lang: AppLanguage): { days: number; time: string; daySuffix: string } {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const remaining = total % 86400;
  const time = formatTimeInterval(remaining);
  let daySuffix = 'd ';
  if (lang === 'zh') daySuffix = '天';
  else if (lang === 'ja') daySuffix = '日';
  else if (lang === 'fr') daySuffix = 'j ';
  else if (lang === 'de') daySuffix = 'T ';
  return { days, time, daySuffix };
}
