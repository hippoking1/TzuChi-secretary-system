/**
 * 道場值班自動排班核心引擎 (零外部依賴純計算模組)
 *
 * 排班優先順序：醫院志工 ＞ 宜蘭園區值班 ＞ 東港聯絡處（及其他道場）值班
 *
 * 核心演算法特性：
 * 1. 星期 × 整組循環輪替（方案 1 滑動佇列順延 + 方案 2 跨道場防連週冷卻護欄合併）：
 *    - 聯絡處遇園區／高優先級衝突時，原定組別依「跨道場總頻率一致」原則直接折抵免補，
 *      廢除單點對換與還班債務（避免換班連兩週 + 還班又連兩週之雙重連週與 4 週共振）。
 *    - 透過全域跨道場出勤日期帳本（含前序歷史 + 當期已排 + 前後延伸 14 天其他道場排班），
 *      嚴格禁止「同週重複值班」及「園區＋聯絡處跨道場連續兩週值班」。
 *    - 維持滑動指標平滑推進與智慧零漏組機制，確保各組跨道場值班頻率一致、隊形可預期。
 * 2. 平日／假日雙軌循序輪替（如東港男眾班）：
 *    - 同步加入跨道場「最小間隔保護 (預設 7 天) + 同週／相鄰週防連週護欄」，
 *      涵蓋待補班、前瞻預拉、常規主順位與代班人選挑選全流程。
 */

const DAY_SHORT_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
const DAY_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const DEFAULT_WEEK_ROTATION_CONFIG = {
  id: 'campus_week_rotation',
  location: '宜蘭園區',
  rotationOrder: ['和氣一', '和氣二', '和氣三', '和氣四'],
  baseStartDate: '2027-01-04',
  baseStartHeqi: '和氣一',
  weekStartDay: 1,
  enabled: true
};

export function cleanMemberName(name) {
  if (!name) return '';
  return String(name).replace(/[★*☆\s]/g, '').trim();
}

export function parseDateToMidnight(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function formatDateYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateStr(dateStr, deltaDays) {
  if (!dateStr) return '';
  const dt = parseDateToMidnight(dateStr);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateYmd(dt);
}

export function diffDaysBetween(dateStrA, dateStrB) {
  const a = parseDateToMidnight(dateStrA);
  const b = parseDateToMidnight(dateStrB);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function getWeekStartDate(dateObj, weekStartDay = 1) {
  const day = dateObj.getDay();
  const diffToStart = (day - weekStartDay + 7) % 7;
  return new Date(dateObj.getTime() - diffToStart * 86400000);
}

export function getWeekDiff(dateStr, rotationConfig = DEFAULT_WEEK_ROTATION_CONFIG) {
  const target = parseDateToMidnight(dateStr);
  const base = parseDateToMidnight(rotationConfig?.baseStartDate || '2027-01-04');
  const startDay = rotationConfig?.weekStartDay !== undefined ? rotationConfig.weekStartDay : 1;

  const targetWeekStart = getWeekStartDate(target, startDay);
  const baseWeekStart = getWeekStartDate(base, startDay);

  return Math.round((targetWeekStart.getTime() - baseWeekStart.getTime()) / (7 * 86400000));
}

export function getHeqiForDate(dateStr, rotationConfig = DEFAULT_WEEK_ROTATION_CONFIG) {
  const diffWeeks = getWeekDiff(dateStr, rotationConfig);
  const order = rotationConfig?.rotationOrder || ['和氣一', '和氣二', '和氣三', '和氣四'];
  const baseIdx = order.indexOf(rotationConfig?.baseStartHeqi || order[0]);
  const startIndex = baseIdx >= 0 ? baseIdx : 0;

  let index = (startIndex + diffWeeks) % order.length;
  if (index < 0) index = (index + order.length) % order.length;
  return order[index];
}

export function getHeqiRoundIndex(dateStr, heqiName = '和氣二', rotationConfig = DEFAULT_WEEK_ROTATION_CONFIG) {
  const diffWeeks = getWeekDiff(dateStr, rotationConfig);
  const order = rotationConfig?.rotationOrder || ['和氣一', '和氣二', '和氣三', '和氣四'];
  const baseIdx = order.indexOf(rotationConfig?.baseStartHeqi || order[0]);
  const startIndex = baseIdx >= 0 ? baseIdx : 0;

  const targetHeqiIdx = order.indexOf(heqiName);
  const targetIndex = targetHeqiIdx >= 0 ? targetHeqiIdx : 0;

  const offset = ((targetIndex - startIndex) % order.length + order.length) % order.length;
  return Math.floor((diffWeeks - offset) / order.length);
}

export function formatDaysShortText(days = []) {
  if (!Array.isArray(days) || days.length === 0) return '';
  const numSet = new Set(days.map(Number));
  return DAY_DISPLAY_ORDER.filter(d => numSet.has(d)).map(d => DAY_SHORT_NAMES[d]).join('');
}

export function normalizeMemberConstraint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const hasAllowed = Array.isArray(raw.allowedDays) && raw.allowedDays.length > 0;
  const hasExcluded = Array.isArray(raw.excludedDays) && raw.excludedDays.length > 0;
  const hasPreferred = Array.isArray(raw.preferredDays) && raw.preferredDays.length > 0;

  const mode = raw.mode || (hasAllowed ? 'allowed' : (hasExcluded ? 'excluded' : (hasPreferred ? 'preferred' : 'none')));
  const days = Array.isArray(raw.days) ? raw.days.map(Number).filter(n => !isNaN(n)) : [];

  const allowedDays = mode === 'allowed' ? days : (hasAllowed ? raw.allowedDays.map(Number) : []);
  const excludedDays = mode === 'excluded' ? days : (hasExcluded ? raw.excludedDays.map(Number) : []);
  const preferredDays = mode === 'preferred' ? days : (hasPreferred ? raw.preferredDays.map(Number) : []);
  const dateRanges = Array.isArray(raw.dateRanges)
    ? raw.dateRanges.filter(r => r && (r.startDate || r.endDate))
    : [];
  const skipBehavior = raw.skipBehavior === 'exempt' ? 'exempt' : 'defer_payback';
  const note = (raw.note || '').trim();

  if (allowedDays.length === 0 && excludedDays.length === 0 && preferredDays.length === 0 && dateRanges.length === 0 && !note) {
    return null;
  }

  return {
    mode,
    days: mode === 'allowed' ? allowedDays : (mode === 'excluded' ? excludedDays : (mode === 'preferred' ? preferredDays : days)),
    allowedDays,
    excludedDays,
    preferredDays,
    dateRanges,
    skipBehavior,
    note
  };
}

export function formatMemberConstraintBadge(raw) {
  const c = normalizeMemberConstraint(raw);
  if (!c) return '';
  const parts = [];
  if (c.allowedDays.length > 0) {
    if (c.allowedDays.length === 1) {
      parts.push(`排週${DAY_SHORT_NAMES[c.allowedDays[0]]}`);
    } else {
      parts.push(`排${formatDaysShortText(c.allowedDays)}`);
    }
  }
  if (c.excludedDays.length > 0) {
    parts.push(`勿排${formatDaysShortText(c.excludedDays)}`);
  }
  if (c.preferredDays.length > 0) {
    parts.push(`排${formatDaysShortText(c.preferredDays)}為主`);
  }
  if (c.dateRanges.length > 0) {
    parts.push(`請假${c.dateRanges.length}筆`);
  }
  if (parts.length === 0 && c.note) {
    parts.push(c.note);
  }
  return parts.join('・');
}

export function getMemberConstraint(rule, memberName) {
  if (!rule || !rule.memberConstraints || !memberName) return null;
  const clean = cleanMemberName(memberName);
  const raw = rule.memberConstraints[clean] || rule.memberConstraints[memberName];
  return normalizeMemberConstraint(raw);
}

export function evaluateMemberAvailability(memberName, dateStr, rule) {
  const defaultRes = {
    canAssign: true,
    isPreferred: true,
    hasPreference: false,
    conflictType: null,
    reason: '',
    shortReason: '',
    badgeText: '',
    skipBehavior: 'defer_payback',
    allowedWeekdaysCount: 5
  };
  if (!memberName || !dateStr || !rule) return defaultRes;
  const c = getMemberConstraint(rule, memberName);
  if (!c) return defaultRes;

  const badgeText = formatMemberConstraintBadge(c);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayOfWeek = new Date(y, m - 1, d).getDay();

  let allowedWeekdaysCount = 0;
  for (let wd = 1; wd <= 5; wd++) {
    const passAllowed = c.allowedDays.length === 0 || c.allowedDays.includes(wd);
    const passExcluded = c.excludedDays.length === 0 || !c.excludedDays.includes(wd);
    if (passAllowed && passExcluded) allowedWeekdaysCount++;
  }

  if (c.dateRanges.length > 0) {
    const hitRange = c.dateRanges.find(r => {
      const s = r.startDate || '0000-01-01';
      const e = r.endDate || '9999-12-31';
      return dateStr >= s && dateStr <= e;
    });
    if (hitRange) {
      const rText = hitRange.reason ? `${hitRange.reason} (${hitRange.startDate}~${hitRange.endDate})` : `${hitRange.startDate}~${hitRange.endDate} 免排`;
      return {
        canAssign: false,
        isPreferred: false,
        hasPreference: false,
        conflictType: 'constraint_date_range',
        reason: `個人期間免排（${rText}）`,
        shortReason: hitRange.reason || '期間不排班',
        badgeText,
        skipBehavior: hitRange.skipBehavior || c.skipBehavior || 'defer_payback',
        allowedWeekdaysCount
      };
    }
  }

  if (c.excludedDays.length > 0 && c.excludedDays.includes(dayOfWeek)) {
    const shortReason = `勿排${formatDaysShortText(c.excludedDays)}`;
    return {
      canAssign: false,
      isPreferred: false,
      hasPreference: false,
      conflictType: 'constraint_weekday',
      reason: `個人排班規則（${shortReason}）`,
      shortReason,
      badgeText,
      skipBehavior: c.skipBehavior || 'defer_payback',
      allowedWeekdaysCount
    };
  }

  if (c.allowedDays.length > 0 && !c.allowedDays.includes(dayOfWeek)) {
    const shortReason = c.allowedDays.length === 1
      ? `排週${DAY_SHORT_NAMES[c.allowedDays[0]]}`
      : `排${formatDaysShortText(c.allowedDays)}`;
    return {
      canAssign: false,
      isPreferred: false,
      hasPreference: false,
      conflictType: 'constraint_weekday',
      reason: `個人排班規則（${shortReason}）`,
      shortReason,
      badgeText,
      skipBehavior: c.skipBehavior || 'defer_payback',
      allowedWeekdaysCount
    };
  }

  if (c.preferredDays.length > 0) {
    const isPref = c.preferredDays.includes(dayOfWeek);
    const shortReason = `排${formatDaysShortText(c.preferredDays)}為主`;
    return {
      canAssign: true,
      isPreferred: isPref,
      hasPreference: true,
      conflictType: isPref ? null : 'preference_weekday',
      reason: isPref ? '' : `個人排班偏好（${shortReason}）`,
      shortReason,
      badgeText,
      skipBehavior: c.skipBehavior || 'defer_payback',
      allowedWeekdaysCount
    };
  }

  return {
    ...defaultRes,
    badgeText,
    skipBehavior: c.skipBehavior || 'defer_payback',
    allowedWeekdaysCount
  };
}

export function canMemberWorkTrack(memberName, isWeekend, rule) {
  const c = getMemberConstraint(rule, memberName);
  if (!c) return true;
  const targetDays = isWeekend ? [6, 0] : [1, 2, 3, 4, 5];
  return targetDays.some(d => {
    const passAllowed = c.allowedDays.length === 0 || c.allowedDays.includes(d);
    const passExcluded = c.excludedDays.length === 0 || !c.excludedDays.includes(d);
    return passAllowed && passExcluded;
  });
}

function defaultGetRuleQuota(rule) {
  if (!rule) return 4;
  if (typeof rule.quota === 'number' && rule.quota > 0) return rule.quota;
  if (rule.shiftId === 'DG_F') return 2;
  if (rule.shiftId === 'DG_M') return 1;
  if (rule.shiftId === 'YL_F') return 4;
  return rule.genderType === '男' ? 2 : 4;
}

/**
 * 核心自動排班計算引擎
 */
export function runAutoScheduleEngine(options = {}) {
  const {
    location = '宜蘭園區',
    year,
    month,
    startDate = null,
    endDate = null,
    currentMatrix = [],
    otherLocationDuties = [],
    hospitalDuties = [],
    allMembers = [],
    rule,
    weekRotation = DEFAULT_WEEK_ROTATION_CONFIG,
    mode = 'heqi_only',
    overwriteStrategy = 'overwrite',
    customStartTeamIndex = null,
    startWeekdayMember = null,
    startWeekendMember = null,
    balanceScope = 'cross_location',
    limitShiftQuota = false,
    includeHospitalCredit = false,
    historicalDutyCounts = new Map(),
    historicalDutyDates = new Map(), // Map<cleanName, Array<{ dutyDate, location, shiftLabel }>>
    minGapDays = 7,                  // 雙軌輪替最小間隔保護天數 (預設 7 天 + 同週/相鄰週保護)
    preventBackToBackWeeks = true,   // 禁止園區＋聯絡處跨道場連續兩週與同週重複值班
    getShiftConfig = null,
    getRuleQuotaFn = defaultGetRuleQuota
  } = options;

  if (!rule) {
    throw new Error('runAutoScheduleEngine requires a target rule');
  }

  // 建立姓名與志工物件對應字典
  const nameToMembers = new Map();
  allMembers.forEach(m => {
    const name = (m.name || '').trim();
    if (!name) return;
    if (!nameToMembers.has(name)) nameToMembers.set(name, []);
    nameToMembers.get(name).push(m);
  });

  function findMemberObj(name) {
    if (!name) return null;
    const clean = name.replace(/^[★*☆\s]+/, '').trim();
    const list = nameToMembers.get(clean) || nameToMembers.get(name);
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0];

    const targetGender = rule?.genderType;
    const genderMatches = targetGender ? list.filter(m => m.gender === targetGender) : list;
    if (genderMatches.length === 1) return genderMatches[0];

    const ruleHeqi = rule?.heqiGroup;
    if (ruleHeqi && ruleHeqi !== '全區通用') {
      const heqiMatch = (genderMatches.length > 0 ? genderMatches : list).find(m => {
        return (m.orgName && m.orgName.includes(ruleHeqi)) || (m.orgPath && m.orgPath.includes(ruleHeqi));
      });
      if (heqiMatch) return heqiMatch;
    }

    return (genderMatches.length > 0 ? genderMatches[0] : list[0]);
  }

  const rotationPointers = { ...(rule?.rotationPointers || {}) };

  // 平日/假日雙軌跨池路由
  const rawWeekdayList = Array.isArray(rule?.weekdayMembers) ? rule.weekdayMembers.map(n => (n || '').trim()).filter(Boolean) : [];
  const rawWeekendList = Array.isArray(rule?.weekendMembers) ? rule.weekendMembers.map(n => (n || '').trim()).filter(Boolean) : [];

  const effectiveWeekdayPool = [
    ...rawWeekdayList.filter(name => canMemberWorkTrack(name, false, rule)),
    ...rawWeekendList.filter(name => !canMemberWorkTrack(name, true, rule) && canMemberWorkTrack(name, false, rule) && !rawWeekdayList.includes(name))
  ];
  const effectiveWeekendPool = [
    ...rawWeekendList.filter(name => canMemberWorkTrack(name, true, rule)),
    ...rawWeekdayList.filter(name => !canMemberWorkTrack(name, false, rule) && canMemberWorkTrack(name, true, rule) && !rawWeekendList.includes(name))
  ];

  if (startWeekdayMember && effectiveWeekdayPool.length > 0) {
    const idx = effectiveWeekdayPool.findIndex(n => (n || '').trim() === startWeekdayMember.trim());
    if (idx >= 0) rotationPointers.weekday = idx;
  }
  if (startWeekendMember && effectiveWeekendPool.length > 0) {
    const idx = effectiveWeekendPool.findIndex(n => (n || '').trim() === startWeekendMember.trim());
    if (idx >= 0) rotationPointers.weekend = idx;
  }

  // 遍歷起訖範圍
  let startD = startDate ? parseDateToMidnight(startDate) : new Date(year, month - 1, 1);
  let endD = endDate ? parseDateToMidnight(endDate) : new Date(year, month, 0);
  if (startD.getTime() > endD.getTime()) {
    const tmp = startD;
    startD = endD;
    endD = tmp;
  }

  const startDateStr = formatDateYmd(startD);
  const endDateStr = formatDateYmd(endD);

  const hasCustomStartTeam = (customStartTeamIndex !== null && customStartTeamIndex !== undefined && customStartTeamIndex !== '' && !isNaN(Number(customStartTeamIndex)));
  const forcedStartTeamIndex = hasCustomStartTeam ? Number(customStartTeamIndex) : null;

  const firstWeekDiff = getWeekDiff(startDateStr, weekRotation);
  let firstCampusRoundIndex = null;

  const newMatrix = currentMatrix.map(slot => ({ ...slot }));
  const allGeneratedSlots = [];
  const deletedSlots = [];

  const scheduledDetails = [];
  const conflicts = [];
  const standbyList = [];
  const skippedSlots = [];

  const isCampusDuty = (location === '宜蘭園區');
  // 非園區聯絡處（如東港聯絡處）全面採用「方案 1 滑動順延 + 跨道場折抵免補 + 方案 2 防連週冷卻護欄」
  const usePhaseShiftCrossLocationMode = !isCampusDuty;

  // 1. 醫院志工預排對照表 (最高優先權)
  const hospitalMap = new Map();
  hospitalDuties.forEach(d => {
    if (d.dutyDate && d.memberName) {
      if (!hospitalMap.has(d.dutyDate)) hospitalMap.set(d.dutyDate, []);
      hospitalMap.get(d.dutyDate).push(d);
    }
  });

  // 2. 另一場地現有排班對照表（可能包含前後延伸 14 天的跨月前瞻/回溯資料）
  const otherMap = new Map();
  otherLocationDuties.forEach(d => {
    if (d.dutyDate && d.memberName) {
      if (!otherMap.has(d.dutyDate)) otherMap.set(d.dutyDate, []);
      otherMap.get(d.dutyDate).push(d);
    }
  });

  // 3. 全域跨道場出勤日期帳本：cleanName -> Map<dateStr, Array<{ location, shiftLabel, source }>>
  //    用途：精準偵測「同週重複值班」、「上週已值班（含跨月）」、「下週預排園區值班」與「距上次值班天數」
  const memberDutyLedger = new Map();

  function recordLedgerDuty(name, dutyDate, loc, shiftLabel, source = 'local') {
    const clean = cleanMemberName(name);
    if (!clean || !dutyDate) return;
    if (!memberDutyLedger.has(clean)) memberDutyLedger.set(clean, new Map());
    const dateMap = memberDutyLedger.get(clean);
    if (!dateMap.has(dutyDate)) dateMap.set(dutyDate, []);
    const list = dateMap.get(dutyDate);
    if (!list.some(x => x.location === loc && x.shiftLabel === shiftLabel && x.source === source)) {
      list.push({ location: loc || '', shiftLabel: shiftLabel || '', source });
    }
  }

  // 3A. 載入歷史出勤日期明細 (startDate 之前)
  if (historicalDutyDates instanceof Map) {
    historicalDutyDates.forEach((entries, name) => {
      if (!Array.isArray(entries)) return;
      entries.forEach(e => {
        if (e && e.dutyDate && e.dutyDate < startDateStr) {
          recordLedgerDuty(name, e.dutyDate, e.location || '', e.shiftLabel || '', 'history');
        }
      });
    });
  } else if (historicalDutyDates && typeof historicalDutyDates === 'object') {
    Object.entries(historicalDutyDates).forEach(([name, entries]) => {
      if (!Array.isArray(entries)) return;
      entries.forEach(e => {
        if (e && e.dutyDate && e.dutyDate < startDateStr) {
          recordLedgerDuty(name, e.dutyDate, e.location || '', e.shiftLabel || '', 'history');
        }
      });
    });
  }

  // 3B. 載入其他道場排班（含前後延伸視窗，讓月初看得到上月底園區班、月底前瞻看得到下月初園區班）
  otherLocationDuties.forEach(d => {
    if (!d.dutyDate || !d.memberName) return;
    if (d.status === '未指派' || String(d.memberName).includes('未指派')) return;
    recordLedgerDuty(d.memberName, d.dutyDate, d.location || '其他道場', d.shiftLabel || '值班', 'other');
  });

  // 3C. 若勾選方案 C（納入醫院志工折抵），醫院志工亦計入跨道場冷卻帳本
  if (includeHospitalCredit) {
    hospitalDuties.forEach(d => {
      if (!d.dutyDate || !d.memberName) return;
      recordLedgerDuty(d.memberName, d.dutyDate, '醫院志工', d.hospitalName || d.shiftLabel || '醫院志工', 'hospital');
    });
  }

  // 3D. 若保留現有排班 (empty_only)，將保留的本場地排班計入帳本
  if (overwriteStrategy === 'empty_only') {
    currentMatrix.forEach(s => {
      if (!s.dutyDate || !s.memberName) return;
      if (s.status === '未指派' || String(s.memberName).includes('未指派')) return;
      recordLedgerDuty(s.memberName, s.dutyDate, s.location || location, s.shiftLabel || '', 'existing');
    });
  }

  // 4. 滑動輪序指標狀態（星期 × 整組）：dayOfWeek -> { nextIdx, lastDate }
  //    僅接續 lastDate < startDateStr 的上期指標以維持同區間重跑冪等性
  const persistedWeekdayPointers = {};
  if (rotationPointers._weekdayTeamPointers && typeof rotationPointers._weekdayTeamPointers === 'object') {
    for (const [dKey, entry] of Object.entries(rotationPointers._weekdayTeamPointers)) {
      if (entry && typeof entry === 'object' && typeof entry.nextIdx === 'number') {
        const lastDate = entry.lastDate || '';
        if (!lastDate || lastDate < startDateStr) {
          persistedWeekdayPointers[dKey] = { nextIdx: entry.nextIdx, lastDate };
        }
      }
    }
  }
  const weekdayTeamState = {}; // runtime state for each dayOfWeek

  // 5. 舊組別對換還班佇列：僅於宜蘭園區自身排班（未折抵醫院志工時）保留並加上防連週守衛；非園區道場全面改採滑動順延折抵（清空還班債）
  const pendingTeamSwaps = {};
  if (!usePhaseShiftCrossLocationMode && rotationPointers._pendingTeamSwaps && typeof rotationPointers._pendingTeamSwaps === 'object') {
    for (const [dKey, dayObj] of Object.entries(rotationPointers._pendingTeamSwaps)) {
      if (dayObj && typeof dayObj === 'object') {
        pendingTeamSwaps[dKey] = {};
        for (const [tKey, entries] of Object.entries(dayObj)) {
          const rawList = Array.isArray(entries) ? entries : [entries];
          const validList = rawList
            .filter(entry => {
              const since = typeof entry === 'object' ? (entry.sinceDate || '') : '';
              return !since || since < startDateStr;
            })
            .map(entry => typeof entry === 'object' ? { ...entry } : { paybackIdx: Number(entry), sinceDate: '' });
          if (validList.length > 0) {
            pendingTeamSwaps[dKey][tKey] = validList;
          }
        }
      }
    }
  }

  // 6. 個人雙軌輪替之待補班佇列與預支抵扣清單
  const pendingSeqOwed = { weekday: [], weekend: [] };
  if (rotationPointers._pendingSeqOwed && typeof rotationPointers._pendingSeqOwed === 'object') {
    ['weekday', 'weekend'].forEach(k => {
      const list = rotationPointers._pendingSeqOwed[k];
      if (Array.isArray(list)) {
        pendingSeqOwed[k] = list.filter(item => !item.sinceDate || item.sinceDate < startDateStr).map(x => ({ ...x }));
      }
    });
  }

  const preServedSeqCredits = { weekday: [], weekend: [] };
  if (rotationPointers._preServedSeqCredits && typeof rotationPointers._preServedSeqCredits === 'object') {
    ['weekday', 'weekend'].forEach(k => {
      const list = rotationPointers._preServedSeqCredits[k];
      if (Array.isArray(list)) {
        preServedSeqCredits[k] = list.filter(item => !item.sinceDate || item.sinceDate < startDateStr).map(x => ({ ...x }));
      }
    });
  }

  // 7. 累積值班次數動態追蹤（僅統計當期 startDateStr ~ endDateStr，避免前後延伸 14 天重複計數！）
  const memberHistoricalCounts = new Map();
  if (historicalDutyCounts instanceof Map) {
    historicalDutyCounts.forEach((v, k) => memberHistoricalCounts.set(cleanMemberName(k), Number(v) || 0));
  } else if (historicalDutyCounts && typeof historicalDutyCounts === 'object') {
    Object.entries(historicalDutyCounts).forEach(([k, v]) => memberHistoricalCounts.set(cleanMemberName(k), Number(v) || 0));
  }

  const memberLocalCounts = new Map();
  const memberCampusCounts = new Map();
  const memberHospitalCounts = new Map();
  // 按日期排序的當期他場／醫院出勤清單，供「截至當週滾動水位」精準計算（確保一次排多月與逐月分批排完全等價）
  const memberCampusDutyDates = new Map();
  const memberHospitalDutyDates = new Map();

  hospitalDuties.forEach(d => {
    if (!d.dutyDate || d.dutyDate < startDateStr || d.dutyDate > endDateStr) return;
    const c = cleanMemberName(d.memberName);
    if (!c) return;
    memberHospitalCounts.set(c, (memberHospitalCounts.get(c) || 0) + 1);
    if (!memberHospitalDutyDates.has(c)) memberHospitalDutyDates.set(c, []);
    memberHospitalDutyDates.get(c).push(d.dutyDate);
  });
  otherLocationDuties.forEach(d => {
    if (!d.dutyDate || d.dutyDate < startDateStr || d.dutyDate > endDateStr) return;
    if (d.status === '未指派' || String(d.memberName || '').includes('未指派')) return;
    const c = cleanMemberName(d.memberName);
    if (!c) return;
    memberCampusCounts.set(c, (memberCampusCounts.get(c) || 0) + 1);
    if (!memberCampusDutyDates.has(c)) memberCampusDutyDates.set(c, []);
    memberCampusDutyDates.get(c).push(d.dutyDate);
  });

  if (overwriteStrategy === 'empty_only') {
    currentMatrix.forEach(s => {
      if (!s.dutyDate || s.dutyDate < startDateStr || s.dutyDate > endDateStr) return;
      const c = cleanMemberName(s.memberName);
      if (c) memberLocalCounts.set(c, (memberLocalCounts.get(c) || 0) + 1);
    });
  }

  /**
   * 取得志工綜合出勤負載權重
   * 若傳入 upToWeekDiff（滾動排班當日所在週次），僅併計截至當週為止的園區/醫院出勤，避免預支未來數月的班數造成排班前鬆後緊
   */
  function getMemberBalanceWeight(name, upToWeekDiff = null) {
    const clean = cleanMemberName(name);
    if (!clean) return 0;
    const hist = memberHistoricalCounts.get(clean) || 0;
    const local = memberLocalCounts.get(clean) || 0;
    if (balanceScope === 'cross_location') {
      let campus = 0;
      if (upToWeekDiff === null) {
        campus = memberCampusCounts.get(clean) || 0;
      } else {
        const list = memberCampusDutyDates.get(clean);
        if (list) {
          for (let i = 0; i < list.length; i++) {
            if (getWeekDiff(list[i], weekRotation) <= upToWeekDiff) campus++;
          }
        }
      }
      let hosp = 0;
      if (includeHospitalCredit) {
        if (upToWeekDiff === null) {
          hosp = memberHospitalCounts.get(clean) || 0;
        } else {
          const hList = memberHospitalDutyDates.get(clean);
          if (hList) {
            for (let i = 0; i < hList.length; i++) {
              if (getWeekDiff(hList[i], weekRotation) <= upToWeekDiff) hosp++;
            }
          }
        }
      }
      return hist + local + campus + hosp;
    }
    return hist + local;
  }

  function getTeamAverageLoad(team, upToWeekDiff = null) {
    if (!team || !Array.isArray(team.members) || team.members.length === 0) return 0;
    const cleanMembers = team.members.map(cleanMemberName).filter(Boolean);
    if (cleanMembers.length === 0) return 0;
    const total = cleanMembers.reduce((sum, m) => sum + getMemberBalanceWeight(m, upToWeekDiff), 0);
    return total / cleanMembers.length;
  }

  const teamServeCounts = {};
  let cooldownDeferredCount = 0;
  let crossLocationOffsetCount = 0;

  const isSequentialRule = (rule.ruleType === 'weekday_weekend_sequential');

  /**
   * 評估單一志工於指定日期的跨道場防連週／最小間隔冷卻狀態
   * - 整組輪替 (weekday_group_rotation)：嚴格禁止同週 (wDiff=0) 與跨道場連續兩週 (|wDiff|=1)
   * - 雙軌循序 (weekday_weekend_sequential)：硬護欄禁止 < minGapDays (預設 7 天)，梯度保護優先拉開至 >= 14 天不連週
   */
  function evaluateMemberCooldown(memberName, dateStr) {
    const clean = cleanMemberName(memberName);
    const empty = {
      sameWeekHits: [],
      prevWeekHits: [],
      nextWeekHits: [],
      sameWeekCount: 0,
      prevWeekCount: 0,
      nextWeekCount: 0,
      daysSinceLast: 999,
      minAbsGapDays: 999,
      nearestHit: null,
      isSameOrAdjacentWeek: false,
      hasMinGapViolation: false,
      hasViolation: false,
      hasHardViolation: false,
      hasHigherPriorityNeighbor: false,
      penalty: 0,
      summaryText: ''
    };
    if (!clean || !memberDutyLedger.has(clean)) return empty;

    const dateMap = memberDutyLedger.get(clean);
    const curWeek = getWeekDiff(dateStr, weekRotation);

    const sameWeekHits = [];
    const prevWeekHits = [];
    const nextWeekHits = [];
    let daysSinceLast = 999;
    let minAbsGapDays = 999;
    let nearestHit = null;
    let hasHigherPriorityNeighbor = false;

    for (const [d, entries] of dateMap.entries()) {
      if (d === dateStr) continue;
      const dayGap = diffDaysBetween(d, dateStr); // >0 表示 d 在過去, <0 表示 d 在未來
      const absGap = Math.abs(dayGap);
      const locText = [...new Set(entries.map(e => e.location).filter(Boolean))].join('/') || '值班';
      const isHigherPri = entries.some(e => e.location === '宜蘭園區' || e.location === '醫院志工' || e.source === 'other');

      if (dayGap > 0 && dayGap < daysSinceLast) {
        daysSinceLast = dayGap;
      }
      if (absGap < minAbsGapDays) {
        minAbsGapDays = absGap;
        nearestHit = { dutyDate: d, location: locText, dayGap, absGap, isHigherPri };
      }

      const wDiff = getWeekDiff(d, weekRotation) - curWeek;
      if (wDiff === 0) {
        sameWeekHits.push({ dutyDate: d, location: locText, dayGap, absGap, isHigherPri });
        if (isHigherPri) hasHigherPriorityNeighbor = true;
      } else if (wDiff === -1) {
        prevWeekHits.push({ dutyDate: d, location: locText, dayGap, absGap, isHigherPri });
        if (isHigherPri) hasHigherPriorityNeighbor = true;
      } else if (wDiff === 1) {
        nextWeekHits.push({ dutyDate: d, location: locText, dayGap, absGap, isHigherPri });
        if (isHigherPri) hasHigherPriorityNeighbor = true;
      }
    }

    const isSameOrAdjacentWeek = sameWeekHits.length > 0 || prevWeekHits.length > 0 || nextWeekHits.length > 0;
    const hasMinGapViolation = minAbsGapDays < minGapDays;
    const softGapDays = Math.max(14, minGapDays * 2);

    let penalty = 0;
    let hasViolation = false;
    let hasHardViolation = false;

    if (isSequentialRule) {
      // 雙軌循序：以實際跨道場天數間隔為核心梯度保護
      // 1) < minGapDays (預設 7 天)：硬護欄 (penalty >= 200)
      // 2) 7 ~ 13 天：軟防連週梯度保護 (penalty 10 ~ 65，優先挑間隔 >= 14 天者；若全池皆在 14 天內則自然挑間隔最長者，不造成局部人員連扛多週)
      if (hasMinGapViolation) {
        penalty = 200 + (minGapDays - minAbsGapDays) * 20;
        hasViolation = preventBackToBackWeeks;
        hasHardViolation = preventBackToBackWeeks;
      } else if (minAbsGapDays < softGapDays) {
        penalty = 10 + (softGapDays - minAbsGapDays) * 5;
        hasViolation = preventBackToBackWeeks;
      }
    } else {
      // 整組輪替：嚴格禁止同週重複與跨道場相鄰週連續兩週
      hasViolation = preventBackToBackWeeks && (isSameOrAdjacentWeek || hasMinGapViolation);
      hasHardViolation = hasViolation;
      penalty = (sameWeekHits.length * 100) + ((prevWeekHits.length + nextWeekHits.length) * 50) + (hasMinGapViolation ? 30 : 0);
    }

    const reasonParts = [];
    if (isSequentialRule && nearestHit && minAbsGapDays < softGapDays) {
      const dirText = nearestHit.dayGap > 0 ? `${nearestHit.absGap}天前` : `${nearestHit.absGap}天後`;
      reasonParts.push(`${dirText} ${nearestHit.dutyDate}(${nearestHit.location})`);
    } else {
      if (sameWeekHits.length > 0) {
        reasonParts.push(`同週 ${sameWeekHits[0].dutyDate}(${sameWeekHits[0].location})`);
      }
      if (prevWeekHits.length > 0) {
        reasonParts.push(`上週 ${prevWeekHits[0].dutyDate}(${prevWeekHits[0].location})`);
      }
      if (nextWeekHits.length > 0) {
        reasonParts.push(`下週 ${nextWeekHits[0].dutyDate}(${nextWeekHits[0].location})`);
      }
      if (reasonParts.length === 0 && hasMinGapViolation) {
        reasonParts.push(`距近期值班僅 ${minAbsGapDays} 天`);
      }
    }

    return {
      sameWeekHits,
      prevWeekHits,
      nextWeekHits,
      sameWeekCount: sameWeekHits.length,
      prevWeekCount: prevWeekHits.length,
      nextWeekCount: nextWeekHits.length,
      daysSinceLast,
      minAbsGapDays,
      nearestHit,
      isSameOrAdjacentWeek,
      hasMinGapViolation,
      hasViolation,
      hasHardViolation,
      hasHigherPriorityNeighbor,
      penalty,
      summaryText: reasonParts.join('、')
    };
  }

  /**
   * 評估整個組別在指定日期的跨道場防連週冷卻狀態
   */
  function evaluateTeamCooldown(memberList, dateStr) {
    if (!Array.isArray(memberList) || memberList.length === 0) {
      return {
        violationMemberCount: 0,
        sameWeekMemberCount: 0,
        prevWeekMemberCount: 0,
        nextWeekMemberCount: 0,
        totalPenalty: 0,
        minDaysSinceLast: 999,
        avgDaysSinceLast: 999,
        hasHigherPriorityNeighbor: false,
        hits: [],
        summaryText: ''
      };
    }

    let violationMemberCount = 0;
    let sameWeekMemberCount = 0;
    let prevWeekMemberCount = 0;
    let nextWeekMemberCount = 0;
    let totalPenalty = 0;
    let minDaysSinceLast = 999;
    let sumDaysSinceLast = 0;
    let hasHigherPriorityNeighbor = false;
    const hits = [];

    memberList.forEach(name => {
      const cd = evaluateMemberCooldown(name, dateStr);
      if (cd.sameWeekCount > 0) sameWeekMemberCount++;
      if (cd.prevWeekCount > 0) prevWeekMemberCount++;
      if (cd.nextWeekCount > 0) nextWeekMemberCount++;
      if (cd.hasViolation) {
        violationMemberCount++;
        hits.push(`${name}(${cd.summaryText})`);
      }
      if (cd.hasHigherPriorityNeighbor) hasHigherPriorityNeighbor = true;
      totalPenalty += cd.penalty;
      if (cd.daysSinceLast < minDaysSinceLast) minDaysSinceLast = cd.daysSinceLast;
      sumDaysSinceLast += cd.daysSinceLast;
    });

    return {
      violationMemberCount,
      sameWeekMemberCount,
      prevWeekMemberCount,
      nextWeekMemberCount,
      totalPenalty,
      minDaysSinceLast,
      avgDaysSinceLast: sumDaysSinceLast / memberList.length,
      hasHigherPriorityNeighbor,
      hits,
      summaryText: hits.slice(0, 3).join('、') + (hits.length > 3 ? ` 等 ${hits.length} 人` : '')
    };
  }

  function getTeamCandidates(team, q, startIdx = 0, isWholeTeam = false) {
    if (!team || !Array.isArray(team.members)) return { selected: [], standbys: [] };
    const raw = team.members.map(n => (n || '').trim()).filter(Boolean);
    if (raw.length === 0) return { selected: [], standbys: [] };
    if (isWholeTeam) {
      return { selected: [...raw], standbys: [] };
    }
    const selected = [];
    const standbys = [];
    if (raw.length > q) {
      for (let i = 0; i < q; i++) {
        selected.push(raw[(startIdx + i) % raw.length]);
      }
      for (let i = q; i < raw.length; i++) {
        standbys.push(raw[(startIdx + i) % raw.length]);
      }
    } else {
      selected.push(...raw);
    }
    return { selected, standbys };
  }

  function checkSingleMemberHigherPriorityConflict(name, dStr) {
    const clean = cleanMemberName(name);
    if (!clean) return null;

    if (hospitalMap.has(dStr)) {
      const dayHosp = hospitalMap.get(dStr);
      const hospHit = dayHosp.find(h => {
        const hName = cleanMemberName(h.memberName);
        return hName === clean || h.memberName === name;
      });
      if (hospHit) {
        return {
          memberName: name,
          cleanName: clean,
          conflictType: 'hospital',
          conflictLocation: '醫院志工',
          conflictShift: hospHit.hospitalName || hospHit.shiftLabel || '醫院志工'
        };
      }
    }

    if (!isCampusDuty && otherMap.has(dStr)) {
      const dayOther = otherMap.get(dStr);
      const hit = dayOther.find(o => {
        const oName = cleanMemberName(o.memberName);
        return oName === clean || o.memberName === name;
      });
      if (hit) {
        return {
          memberName: name,
          cleanName: clean,
          conflictType: 'campus',
          conflictLocation: hit.location || '宜蘭園區',
          conflictShift: hit.shiftLabel || '值班'
        };
      }
    }

    return null;
  }

  function checkMembersHigherPriorityConflict(memberList, dStr) {
    const res = [];
    memberList.forEach(name => {
      const hit = checkSingleMemberHigherPriorityConflict(name, dStr);
      if (hit) {
        res.push(hit);
        return;
      }
      const avail = evaluateMemberAvailability(name, dStr, rule);
      if (!avail.canAssign) {
        res.push({
          memberName: name,
          cleanName: cleanMemberName(name),
          conflictType: avail.conflictType || 'constraint',
          conflictLocation: '個人排班規則',
          conflictShift: avail.shortReason || avail.reason || '個人排班限制'
        });
      }
    });
    return res;
  }

  const curr = new Date(startD.getTime());
  while (curr <= endD) {
    const dateStr = formatDateYmd(curr);
    const dayOfWeek = String(curr.getDay());
    const curWeekDiff = getWeekDiff(dateStr, weekRotation);

    // ═══════════════════════════════════════════════════════════════════════
    // 模式 A：平日/假日雙軌循序循環輪替（如東港男眾）+ 跨道場最小間隔保護
    // ═══════════════════════════════════════════════════════════════════════
    if (rule.ruleType === 'weekday_weekend_sequential') {
      const isWeekend = (dayOfWeek === '0' || dayOfWeek === '6');
      const pool = isWeekend ? effectiveWeekendPool : effectiveWeekdayPool;

      if (pool.length === 0) {
        curr.setDate(curr.getDate() + 1);
        continue;
      }

      const pointerKey = isWeekend ? 'weekend' : 'weekday';
      let curPointer = rotationPointers[pointerKey] || 0;

      let chosenMember = null;
      let conflictAdjustedInfo = null;
      let isPaybackDuty = false;
      let paybackOriginInfo = null;
      let lookaheadNotice = null;

      // Step 1: 檢查待補班志工（加入跨道場防連週／最小間隔保護，若冷卻未滿暫緩延至下個可排日）
      if (pendingSeqOwed[pointerKey] && pendingSeqOwed[pointerKey].length > 0) {
        const validOwedCandidates = [];
        pendingSeqOwed[pointerKey].forEach((item, idx) => {
          const hit = checkSingleMemberHigherPriorityConflict(item.memberName, dateStr);
          if (hit) return;
          const avail = evaluateMemberAvailability(item.memberName, dateStr, rule);
          if (!avail.canAssign) return;
          if (avail.hasPreference && !avail.isPreferred) return;

          const cd = evaluateMemberCooldown(item.memberName, dateStr);
          // 若仍在跨道場同週/相鄰週/最小間隔保護期內，不急著在此日硬補，留待後續冷卻期滿日補班
          if (preventBackToBackWeeks && cd.hasViolation) return;

          validOwedCandidates.push({
            idx,
            item,
            avail,
            daysSinceLast: cd.daysSinceLast,
            priorityScore: (avail.allowedWeekdaysCount === 1 ? 0 : (avail.hasPreference && avail.isPreferred ? 1 : 2))
          });
        });

        if (validOwedCandidates.length > 0) {
          validOwedCandidates.sort((a, b) => a.priorityScore - b.priorityScore || b.daysSinceLast - a.daysSinceLast || a.idx - b.idx);
          const bestOwed = validOwedCandidates[0];
          const owedItem = pendingSeqOwed[pointerKey].splice(bestOwed.idx, 1)[0];
          chosenMember = owedItem.memberName;
          isPaybackDuty = true;
          paybackOriginInfo = owedItem;
        }
      }

      // Step 2: 常規指標指派（含前瞻預拉 + 高優先級折抵 + 最小間隔冷卻保護）
      if (!chosenMember) {
        let maxCreditsChecks = pool.length;
        while (maxCreditsChecks > 0 && preServedSeqCredits[pointerKey] && preServedSeqCredits[pointerKey].length > 0) {
          const currentCandidateName = cleanMemberName(pool[curPointer % pool.length]);
          const creditIdx = preServedSeqCredits[pointerKey].findIndex(c => cleanMemberName(c.memberName) === currentCandidateName);
          if (creditIdx >= 0) {
            preServedSeqCredits[pointerKey].splice(creditIdx, 1);
            curPointer = (curPointer + 1) % pool.length;
            maxCreditsChecks--;
          } else {
            break;
          }
        }

        const primaryCandidateName = (pool[curPointer % pool.length] || '').trim();
        const primaryConflictHit = checkSingleMemberHigherPriorityConflict(primaryCandidateName, dateStr);
        const primaryAvail = evaluateMemberAvailability(primaryCandidateName, dateStr, rule);
        const primaryCooldown = evaluateMemberCooldown(primaryCandidateName, dateStr);

        // Step 2A: 同週前瞻預拉（僅預拉「無跨道場最小間隔違規」之單一星期受限者）
        const isPrimaryStrictlyToday = !isWeekend && primaryAvail.canAssign && primaryAvail.allowedWeekdaysCount === 1;
        if (!isWeekend && !isPrimaryStrictlyToday) {
          const lookaheadWindow = Math.min(4, pool.length - 1);
          let checkedValidSteps = 0;
          for (let step = 1; step < pool.length && checkedValidSteps < lookaheadWindow; step++) {
            const lookIdx = (curPointer + step) % pool.length;
            const lookName = (pool[lookIdx] || '').trim();
            if (!lookName) continue;
            const cleanLook = cleanMemberName(lookName);
            const hasCredit = (preServedSeqCredits[pointerKey] || []).some(c => cleanMemberName(c.memberName) === cleanLook);
            if (hasCredit) continue;
            checkedValidSteps++;

            const lookConflict = checkSingleMemberHigherPriorityConflict(lookName, dateStr);
            const lookAvail = evaluateMemberAvailability(lookName, dateStr, rule);
            const lookCooldown = evaluateMemberCooldown(lookName, dateStr);
            if (!lookConflict && lookAvail.canAssign && lookAvail.allowedWeekdaysCount === 1 && (!preventBackToBackWeeks || !lookCooldown.hasViolation)) {
              chosenMember = lookName;
              if (!preServedSeqCredits[pointerKey]) preServedSeqCredits[pointerKey] = [];
              preServedSeqCredits[pointerKey].push({
                memberName: lookName,
                sinceDate: dateStr,
                replacedFor: primaryCandidateName,
                isLookahead: true
              });
              lookaheadNotice = `📌 【個人規則優先】依「${lookName}（${lookAvail.badgeText || '僅排當日'}）」規則於本週提前排入（原順位「${primaryCandidateName}」順延至下一工作日）`;
              break;
            }
          }
        }

        // Step 2B: 常規當值志工判定（高優先級衝突 / 個人規則 / 跨道場最小間隔冷卻保護）
        if (!chosenMember) {
          const isCooldownBlocked = !primaryConflictHit && primaryAvail.canAssign && (!primaryAvail.hasPreference || primaryAvail.isPreferred)
            && preventBackToBackWeeks && primaryCooldown.hasViolation;
          const canPrimaryTakeToday = !primaryConflictHit && primaryAvail.canAssign && (!primaryAvail.hasPreference || primaryAvail.isPreferred) && !isCooldownBlocked;

          if (canPrimaryTakeToday) {
            chosenMember = primaryCandidateName;
            curPointer = (curPointer + 1) % pool.length;
          } else {
            const nextPointer = (curPointer + 1) % pool.length;
            const viableSubs = [];
            for (let i = 0; i < pool.length; i++) {
              const subIdx = (nextPointer + i) % pool.length;
              const subName = (pool[subIdx] || '').trim();
              if (!subName || subName === primaryCandidateName) continue;
              const subConflict = checkSingleMemberHigherPriorityConflict(subName, dateStr);
              if (subConflict) continue;
              const subAvail = evaluateMemberAvailability(subName, dateStr, rule);
              if (!subAvail.canAssign) continue;

              const subCooldown = evaluateMemberCooldown(subName, dateStr);
              const weight = getMemberBalanceWeight(subName, curWeekDiff);
              const alreadyCredited = (preServedSeqCredits[pointerKey] || []).filter(c => cleanMemberName(c.memberName) === cleanMemberName(subName)).length;
              const prefPenalty = (subAvail.hasPreference && !subAvail.isPreferred) ? 10 : 0;
              const strictDayPenalty = (!isWeekend && subAvail.allowedWeekdaysCount === 1) ? 5 : 0;
              const isPersonalRuleSwap = !primaryConflictHit && !isCooldownBlocked;

              viableSubs.push({
                subName,
                subIdx,
                alreadyCredited,
                prefPenalty,
                hasHardCooldown: preventBackToBackWeeks && subCooldown.hasHardViolation,
                hasSoftCooldown: preventBackToBackWeeks && subCooldown.hasViolation && !subCooldown.hasHardViolation,
                cooldownPenalty: preventBackToBackWeeks ? subCooldown.penalty : 0,
                hasCooldownViolation: preventBackToBackWeeks && subCooldown.hasViolation,
                daysSinceLast: subCooldown.daysSinceLast,
                minAbsGapDays: subCooldown.minAbsGapDays,
                weight: weight + alreadyCredited * 2 + prefPenalty + strictDayPenalty,
                distance: i,
                isPersonalRuleSwap
              });
            }

            // 挑選最佳代班人選：
            // 1. 嚴格避開 < minGapDays (7天) 硬違規
            // 2. 優先挑選間隔 >= 14 天安全區；同一保護層級內依總負載 (weight) 最低優先、其次間隔天數最長
            if (viableSubs.length > 0) {
              viableSubs.sort((a, b) => {
                if (a.hasHardCooldown !== b.hasHardCooldown) return a.hasHardCooldown ? 1 : -1;
                if (a.hasSoftCooldown !== b.hasSoftCooldown) return a.hasSoftCooldown ? 1 : -1;
                if (a.prefPenalty !== b.prefPenalty) return a.prefPenalty - b.prefPenalty;
                if (a.isPersonalRuleSwap) {
                  return a.alreadyCredited - b.alreadyCredited || a.distance - b.distance || a.weight - b.weight;
                }
                if (Math.abs(a.weight - b.weight) >= 1) return a.weight - b.weight;
                if (b.minAbsGapDays !== a.minAbsGapDays) return b.minAbsGapDays - a.minAbsGapDays;
                if (b.daysSinceLast !== a.daysSinceLast) return b.daysSinceLast - a.daysSinceLast;
                return a.distance - b.distance;
              });
            }

            // 若原定人員僅因冷卻護欄被擋，且沒有比他更優的代班者（全池冷卻違規都更嚴重），則由本人兜底
            const bestSub = viableSubs[0] || null;
            const shouldFallbackToPrimaryOnCooldown = isCooldownBlocked && (
              !bestSub ||
              (bestSub.hasHardCooldown && !primaryCooldown.hasHardViolation) ||
              (bestSub.hasHardCooldown === primaryCooldown.hasHardViolation && bestSub.cooldownPenalty >= primaryCooldown.penalty)
            );

            if (bestSub && !shouldFallbackToPrimaryOnCooldown) {
              chosenMember = bestSub.subName;
              curPointer = nextPointer;

              const reasonLocation = primaryConflictHit
                ? primaryConflictHit.conflictLocation
                : (isCooldownBlocked
                  ? '跨道場最小間隔保護'
                  : (primaryAvail.hasPreference && !primaryAvail.isPreferred ? '個人排班偏好' : '個人排班規則'));
              const reasonShift = primaryConflictHit
                ? primaryConflictHit.conflictShift
                : (isCooldownBlocked
                  ? primaryCooldown.summaryText
                  : (primaryAvail.shortReason || primaryAvail.reason || '個人排班限制'));
              const isExemptLeave = !primaryConflictHit && !isCooldownBlocked && !primaryAvail.canAssign && primaryAvail.skipBehavior === 'exempt';

              // 跨道場高優先級折抵免補：含宜蘭園區當日衝突、勾選醫院折抵，以及因近期（上週/同週/下週）已排園區／本道場觸發最小間隔保護
              const isHigherPriorityOffset = !!primaryConflictHit && (
                primaryConflictHit.conflictLocation === '宜蘭園區' ||
                (primaryConflictHit.conflictLocation === '醫院志工' && includeHospitalCredit)
              );

              if (isHigherPriorityOffset) crossLocationOffsetCount++;
              if (isCooldownBlocked) cooldownDeferredCount++;

              if (!isExemptLeave && !isHigherPriorityOffset && !isCooldownBlocked) {
                if (!pendingSeqOwed[pointerKey]) pendingSeqOwed[pointerKey] = [];
                pendingSeqOwed[pointerKey].push({
                  memberName: primaryCandidateName,
                  sinceDate: dateStr,
                  conflictLocation: reasonLocation,
                  conflictShift: reasonShift
                });

                if (!preServedSeqCredits[pointerKey]) preServedSeqCredits[pointerKey] = [];
                preServedSeqCredits[pointerKey].push({
                  memberName: bestSub.subName,
                  sinceDate: dateStr,
                  replacedFor: primaryCandidateName
                });
              } else if (isCooldownBlocked) {
                // 因最小間隔保護由他人提前接替：幫接替者記錄預支抵扣（下次輪到其順位自動跳過一次），避免代班者反而過勞與水位失衡
                if (!preServedSeqCredits[pointerKey]) preServedSeqCredits[pointerKey] = [];
                preServedSeqCredits[pointerKey].push({
                  memberName: bestSub.subName,
                  sinceDate: dateStr,
                  replacedFor: primaryCandidateName
                });
              }

              conflictAdjustedInfo = {
                dateStr,
                originalMember: primaryCandidateName,
                conflictLocation: reasonLocation,
                conflictShiftLabel: reasonShift,
                isPersonalRule: !primaryConflictHit && !isCooldownBlocked,
                isCooldownDeferred: isCooldownBlocked,
                isExemptLeave,
                isHigherPriorityOffset
              };
            } else {
              chosenMember = primaryCandidateName;
              curPointer = nextPointer;
            }
          }
        }
      }

      rotationPointers[pointerKey] = curPointer;

      if (conflictAdjustedInfo) {
        const isPersonal = conflictAdjustedInfo.isPersonalRule;
        const isOffset = conflictAdjustedInfo.isHigherPriorityOffset;
        const isCooldown = conflictAdjustedInfo.isCooldownDeferred;
        const priorityTarget = isPersonal
          ? `個人規則（${conflictAdjustedInfo.conflictShiftLabel}）`
          : (conflictAdjustedInfo.conflictLocation === '醫院志工' ? '醫院志工' : `${conflictAdjustedInfo.conflictLocation}排班`);
        conflicts.push({
          dateStr,
          memberName: conflictAdjustedInfo.originalMember,
          replaceName: chosenMember,
          currentLocation: location,
          currentShift: rule.shiftLabel || '男眾班',
          otherLocation: conflictAdjustedInfo.conflictLocation,
          otherShift: conflictAdjustedInfo.conflictShiftLabel,
          isPersonalRule: isPersonal,
          isCooldownDeferred: isCooldown,
          isHigherPriorityOffset: isOffset,
          suggestAction: isOffset
            ? `原定志工「${conflictAdjustedInfo.originalMember}」因出勤【${conflictAdjustedInfo.conflictLocation}】優先，依全道場總頻率一致原則直接折抵免補，由冷卻期滿且總值班數最少之「${chosenMember}」接替`
            : (isCooldown
              ? `原定志工「${conflictAdjustedInfo.originalMember}」因【${conflictAdjustedInfo.conflictShiftLabel}】觸發最小間隔／防連週保護，自動順延由「${chosenMember}」接替`
              : (conflictAdjustedInfo.isExemptLeave
                ? `依${priorityTarget}免排並跳過當次輪值，由「${chosenMember}」接替`
                : `已依${priorityTarget}調換，${location}排班由「${chosenMember}」先行代班（原定志工將於冷卻期滿之可排日優先補班）`))
        });
      }

      if (chosenMember) {
        const cName = cleanMemberName(chosenMember);
        memberLocalCounts.set(cName, (memberLocalCounts.get(cName) || 0) + 1);
        recordLedgerDuty(chosenMember, dateStr, location, rule.shiftLabel || '男眾班', 'local');
      }

      const slotNumber = 1;
      const memberObj = chosenMember ? findMemberObj(chosenMember) : null;
      const daySlotsInMatrix = newMatrix.filter(s => s.dutyDate === dateStr && s.shiftId === (rule.shiftId || 'DG_M'));
      const matrixSlot = daySlotsInMatrix.find(s => s.slotIndex === slotNumber);

      if (overwriteStrategy === 'empty_only' && matrixSlot && matrixSlot.memberName) {
        skippedSlots.push({ slotId: matrixSlot.id, reason: '已有排班故保留' });
        curr.setDate(curr.getDate() + 1);
        continue;
      }

      const slotItem = {
        id: `${location}_${dateStr}_${rule.shiftId || 'DG_M'}_${slotNumber}`,
        location,
        dutyDate: dateStr,
        shiftId: rule.shiftId || 'DG_M',
        shiftLabel: rule.shiftLabel || '男眾班',
        shiftStart: '13:00',
        shiftEnd: '17:00',
        timeRange: '13:00~17:00',
        quota: 1,
        slotIndex: slotNumber,
        genderType: '男',
        isWeekend,
        memberId: memberObj ? memberObj.id : (chosenMember || ''),
        memberName: chosenMember || '',
        status: chosenMember ? '已排班' : '未指派'
      };

      if (matrixSlot) {
        matrixSlot.memberName = chosenMember;
        matrixSlot.memberId = memberObj ? memberObj.id : (chosenMember || '');
        matrixSlot.status = chosenMember ? '已排班' : '未指派';
      } else {
        newMatrix.push(slotItem);
      }

      if (overwriteStrategy === 'overwrite') {
        const extraSlots = daySlotsInMatrix.filter(s => s.slotIndex > 1);
        extraSlots.forEach(extra => {
          const rmIdx = newMatrix.findIndex(s => s.id === extra.id);
          if (rmIdx >= 0) newMatrix.splice(rmIdx, 1);
          deletedSlots.push({ id: extra.id });
        });
      }

      allGeneratedSlots.push(slotItem);

      scheduledDetails.push({
        dateStr,
        dayOfWeek,
        teamName: isWeekend ? '假日輪值' : '平日輪值',
        heqi: isWeekend ? '假日組' : '平日組',
        assignedCount: 1,
        assignedMembers: [chosenMember],
        standbys: [],
        isPayback: isPaybackDuty,
        adjustedFrom: conflictAdjustedInfo?.originalMember || null,
        adjustedNotice: isPaybackDuty
          ? `🔄 【優先補班】補回原定 ${paybackOriginInfo?.sinceDate} 因【${paybackOriginInfo?.conflictShift || paybackOriginInfo?.conflictLocation}】順延之班次`
          : (lookaheadNotice || (conflictAdjustedInfo
            ? (conflictAdjustedInfo.isHigherPriorityOffset
              ? `🛡️ 【高優先級折抵免補】「${conflictAdjustedInfo.originalMember}」出勤【${conflictAdjustedInfo.conflictLocation}】折抵免補，由「${chosenMember}」接替`
              : (conflictAdjustedInfo.isCooldownDeferred
                ? `🛡️ 【最小間隔防連週順延】「${conflictAdjustedInfo.originalMember}」因【${conflictAdjustedInfo.conflictShiftLabel}】順延，改由「${chosenMember}」接替`
                : (conflictAdjustedInfo.isPersonalRule
                  ? `📌 原定「${conflictAdjustedInfo.originalMember}」因【${conflictAdjustedInfo.conflictShiftLabel}】，已由「${chosenMember}」調換代班`
                  : `⚠️ 原定「${conflictAdjustedInfo.originalMember}」因參與【${conflictAdjustedInfo.conflictLocation}】優先，已由「${chosenMember}」代班`)))
            : null))
      });

      curr.setDate(curr.getDate() + 1);
      continue;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 模式 B：星期 × 整組循環輪替
    // 方案 1（滑動佇列順延 + 跨道場折抵免補）＋ 方案 2（跨道場防連週冷卻護欄）
    // ═══════════════════════════════════════════════════════════════════════
    const weekdayTeams = rule.weekdayTeams || {};
    const targetHeqi = rule.heqiGroup || '全區通用';
    const assignedHeqi = getHeqiForDate(dateStr, weekRotation);

    let shouldApplyRule = true;
    let isTargetHeqiTurn = false;

    if (isCampusDuty && targetHeqi !== '全區通用') {
      isTargetHeqiTurn = (assignedHeqi === targetHeqi);
      shouldApplyRule = (mode === 'force_heqi2' || mode === 'full_month') || isTargetHeqiTurn;
    }

    if (!shouldApplyRule) {
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    const teams = weekdayTeams[dayOfWeek] || [];
    if (teams.length === 0) {
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    const isWholeTeam = !limitShiftQuota && ((rule.ruleType === 'weekday_group_rotation') || (rule.genderType === '女'));
    const baseQuota = getRuleQuotaFn(rule);

    // 決定本星期今日的預期組別索引 (teamIndex)
    let teamIndex = 0;
    let isTeamPayback = false;
    let paybackOriginInfo = null;

    if (isCampusDuty && targetHeqi !== '全區通用') {
      // 宜蘭園區和氣值週：依該和氣輪值週次推進
      const roundIndex = getHeqiRoundIndex(dateStr, targetHeqi, weekRotation);
      if (forcedStartTeamIndex !== null) {
        if (firstCampusRoundIndex === null) firstCampusRoundIndex = roundIndex;
        const roundOffset = roundIndex - firstCampusRoundIndex;
        teamIndex = ((forcedStartTeamIndex + roundOffset) % teams.length + teams.length) % teams.length;
      } else {
        teamIndex = ((roundIndex % teams.length) + teams.length) % teams.length;
      }
    } else if (usePhaseShiftCrossLocationMode) {
      // 非園區聯絡處（如東港聯絡處女眾）：採用持久化滑動指標（打破 4 週/8 週共振）
      if (!weekdayTeamState[dayOfWeek]) {
        const diffWeeks = getWeekDiff(dateStr, weekRotation);
        let initIdx;
        if (forcedStartTeamIndex !== null) {
          const weekOffset = diffWeeks - firstWeekDiff;
          initIdx = ((forcedStartTeamIndex + weekOffset) % teams.length + teams.length) % teams.length;
        } else if (persistedWeekdayPointers[dayOfWeek]) {
          initIdx = ((persistedWeekdayPointers[dayOfWeek].nextIdx % teams.length) + teams.length) % teams.length;
        } else {
          initIdx = ((diffWeeks % teams.length) + teams.length) % teams.length;
        }
        weekdayTeamState[dayOfWeek] = { nextIdx: initIdx, lastDate: '' };
      }
      teamIndex = ((weekdayTeamState[dayOfWeek].nextIdx % teams.length) + teams.length) % teams.length;
    } else {
      const diffWeeks = getWeekDiff(dateStr, weekRotation);
      if (forcedStartTeamIndex !== null) {
        const weekOffset = diffWeeks - firstWeekDiff;
        teamIndex = ((forcedStartTeamIndex + weekOffset) % teams.length + teams.length) % teams.length;
      } else {
        teamIndex = ((diffWeeks % teams.length) + teams.length) % teams.length;
      }
    }

    // 僅在非滑動折抵模式（即宜蘭園區本身遇未折抵醫院志工）檢查舊還班佇列，且強制通過防連週護欄
    if (!usePhaseShiftCrossLocationMode && pendingTeamSwaps[dayOfWeek] && Array.isArray(pendingTeamSwaps[dayOfWeek][teamIndex]) && pendingTeamSwaps[dayOfWeek][teamIndex].length > 0) {
      const swapQueue = pendingTeamSwaps[dayOfWeek][teamIndex];
      const pOwedIdx = swapQueue.findIndex(entry => {
        const paybackIdx = entry.paybackIdx;
        const sinceDate = entry.sinceDate || '';
        if (sinceDate && dateStr <= sinceDate) return false;
        const paybackTeam = teams[paybackIdx];
        if (!paybackTeam || !Array.isArray(paybackTeam.members) || paybackTeam.members.length === 0) return false;
        const pTest = getTeamCandidates(paybackTeam, paybackTeam.members.length, 0, isWholeTeam);
        const pConflicts = checkMembersHigherPriorityConflict(pTest.selected, dateStr);
        if (pConflicts.length > 0) return false;
        if (preventBackToBackWeeks) {
          const pCd = evaluateTeamCooldown(pTest.selected, dateStr);
          if (pCd.violationMemberCount > 0) return false;
        }
        return true;
      });

      if (pOwedIdx >= 0) {
        const matchedEntry = swapQueue.splice(pOwedIdx, 1)[0];
        teamIndex = matchedEntry.paybackIdx;
        isTeamPayback = true;
        paybackOriginInfo = matchedEntry;
      }
    }

    const expectedTeamIndex = teamIndex;
    let effectiveTeamIndex = teamIndex;
    let assignedTeam = teams[effectiveTeamIndex];
    if (!assignedTeam || !Array.isArray(assignedTeam.members)) {
      if (usePhaseShiftCrossLocationMode && weekdayTeamState[dayOfWeek]) {
        weekdayTeamState[dayOfWeek].nextIdx = (expectedTeamIndex + 1) % teams.length;
        weekdayTeamState[dayOfWeek].lastDate = dateStr;
      }
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    const rawMembers = assignedTeam.members.map(n => (n || '').trim()).filter(Boolean);
    if (rawMembers.length === 0) {
      if (usePhaseShiftCrossLocationMode && weekdayTeamState[dayOfWeek]) {
        weekdayTeamState[dayOfWeek].nextIdx = (expectedTeamIndex + 1) % teams.length;
        weekdayTeamState[dayOfWeek].lastDate = dateStr;
      }
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    let quota = isWholeTeam ? Math.max(1, rawMembers.length) : baseQuota;
    let selectedMembers = [];
    let standbys = [];
    let swapConflictNotice = null;
    let shiftAdjustMode = null; // 'phase_shift_offset' | 'cooldown_defer' | 'campus_swap' | null

    const pointerKey = `${dayOfWeek}_${effectiveTeamIndex}`;
    const startIdx = isWholeTeam ? 0 : (rotationPointers[pointerKey] || 0);
    const initialCandidates = getTeamCandidates(assignedTeam, quota, startIdx, isWholeTeam);
    const initialConflicts = checkMembersHigherPriorityConflict(initialCandidates.selected, dateStr);
    const initialCooldown = evaluateTeamCooldown(initialCandidates.selected, dateStr);
    const initialTeamLoad = getTeamAverageLoad(assignedTeam, curWeekDiff);

    const hasDirectConflict = initialConflicts.length > 0;
    const hasCooldownConflict = !hasDirectConflict && preventBackToBackWeeks && initialCooldown.violationMemberCount > 0;

    // 跨道場總頻率削峰填谷判定：若原組雖無當日衝突與連週，但在跨道場總量平衡下其組平均總出勤已高出同星期無連週組別 >= 1.0 班（例如近期多次或整組於園區出勤），啟動順延平衡
    let hasLoadExcessDefer = false;
    if (!hasDirectConflict && !hasCooldownConflict && usePhaseShiftCrossLocationMode && balanceScope === 'cross_location') {
      for (let step = 1; step < teams.length; step++) {
        const cIdx = (expectedTeamIndex + step) % teams.length;
        const cTeam = teams[cIdx];
        if (!cTeam || !Array.isArray(cTeam.members) || cTeam.members.length === 0) continue;
        const cMembers = cTeam.members.map(n => (n || '').trim()).filter(Boolean);
        if (cMembers.length === 0) continue;
        const cQuota = isWholeTeam ? Math.max(1, cMembers.length) : baseQuota;
        const cStartIdx = isWholeTeam ? 0 : (rotationPointers[`${dayOfWeek}_${cIdx}`] || 0);
        const cCands = getTeamCandidates(cTeam, cQuota, cStartIdx, isWholeTeam);
        if (checkMembersHigherPriorityConflict(cCands.selected, dateStr).length > 0) continue;
        const cCd = evaluateTeamCooldown(cCands.selected, dateStr);
        if (preventBackToBackWeeks && cCd.violationMemberCount > 0) continue;
        const cLoad = getTeamAverageLoad(cTeam, curWeekDiff);
        if (initialTeamLoad - cLoad >= 1.0 - 0.001) {
          hasLoadExcessDefer = true;
          break;
        }
      }
    }

    if (hasDirectConflict || hasCooldownConflict || hasLoadExcessDefer) {
      let swappedSuccess = false;
      const originalTeamName = assignedTeam.teamName || `第${effectiveTeamIndex + 1}組`;

      // 收集同星期所有「當日無高優先級衝突」的候選組別
      const candidatePool = [];
      const skippedByConflictOrCooldown = new Set(); // 記錄哪些步數是因衝突/冷卻不可排，用於智慧推進滑動指標

      for (let step = 1; step < teams.length; step++) {
        const candidateTeamIdx = (expectedTeamIndex + step) % teams.length;
        const candidateTeam = teams[candidateTeamIdx];
        if (!candidateTeam || !Array.isArray(candidateTeam.members) || candidateTeam.members.length === 0) {
          skippedByConflictOrCooldown.add(step);
          continue;
        }

        const candMembers = candidateTeam.members.map(n => (n || '').trim()).filter(Boolean);
        if (candMembers.length === 0) {
          skippedByConflictOrCooldown.add(step);
          continue;
        }

        const candQuota = isWholeTeam ? Math.max(1, candMembers.length) : baseQuota;
        const candPointerKey = `${dayOfWeek}_${candidateTeamIdx}`;
        const candStartIdx = isWholeTeam ? 0 : (rotationPointers[candPointerKey] || 0);
        const candCandidates = getTeamCandidates(candidateTeam, candQuota, candStartIdx, isWholeTeam);
        const candConflicts = checkMembersHigherPriorityConflict(candCandidates.selected, dateStr);

        if (candConflicts.length > 0) {
          skippedByConflictOrCooldown.add(step);
          continue;
        }

        const candCooldown = evaluateTeamCooldown(candCandidates.selected, dateStr);
        if (preventBackToBackWeeks && candCooldown.violationMemberCount > 0) {
          skippedByConflictOrCooldown.add(step);
        }

        const teamAvgLoad = getTeamAverageLoad(candidateTeam, curWeekDiff);
        const servedCount = (teamServeCounts[dayOfWeek] && teamServeCounts[dayOfWeek][candidateTeamIdx]) || 0;

        candidatePool.push({
          candidateTeamIdx,
          candidateTeam,
          candQuota,
          candCandidates,
          candPointerKey,
          candStartIdx,
          servedCount,
          teamAvgLoad,
          cooldown: candCooldown,
          cooldownPenalty: preventBackToBackWeeks ? candCooldown.totalPenalty : 0,
          hasCooldownViolation: preventBackToBackWeeks && candCooldown.violationMemberCount > 0,
          minDaysSinceLast: candCooldown.minDaysSinceLast,
          distance: step
        });
      }

      if (candidatePool.length > 0) {
        const cleanCandidates = candidatePool.filter(c => !c.hasCooldownViolation);
        const minCleanLoad = cleanCandidates.length > 0
          ? Math.min(...cleanCandidates.map(c => c.teamAvgLoad))
          : Math.min(...candidatePool.map(c => c.teamAvgLoad));

        // 方案 1 + 方案 2 合併排序準則：
        // 1. 嚴格禁止同週重複與跨道場連兩週 (cooldownPenalty === 0 絕對最優先)
        // 2. 跨道場總頻率一致：若組平均負載差距 >= 1.0 班，讓低負載組優先平衡水位
        // 3. 在同水位無違規組別中，優先「滑動順延步數最小 (distance)」維持整齊等距隊形，其次最久未值班 (minDaysSinceLast)
        candidatePool.sort((a, b) => {
          if (a.cooldownPenalty !== b.cooldownPenalty) return a.cooldownPenalty - b.cooldownPenalty;

          const aLoadExcess = a.teamAvgLoad - minCleanLoad;
          const bLoadExcess = b.teamAvgLoad - minCleanLoad;
          const aHighLoadTier = aLoadExcess >= 1.0 - 0.001 ? Math.floor(aLoadExcess + 0.001) : 0;
          const bHighLoadTier = bLoadExcess >= 1.0 - 0.001 ? Math.floor(bLoadExcess + 0.001) : 0;
          if (aHighLoadTier !== bHighLoadTier) return aHighLoadTier - bHighLoadTier;

          if (a.distance !== b.distance) return a.distance - b.distance;
          if (b.minDaysSinceLast !== a.minDaysSinceLast) return b.minDaysSinceLast - a.minDaysSinceLast;
          return a.servedCount - b.servedCount;
        });

        const bestCand = candidatePool[0];
        const shouldUseBestCand = hasDirectConflict
          || (hasCooldownConflict && bestCand.cooldownPenalty < initialCooldown.totalPenalty)
          || (hasLoadExcessDefer && !bestCand.hasCooldownViolation && (initialTeamLoad - bestCand.teamAvgLoad >= 1.0 - 0.001));

        if (shouldUseBestCand) {
          swappedSuccess = true;
          effectiveTeamIndex = bestCand.candidateTeamIdx;
          assignedTeam = bestCand.candidateTeam;
          quota = bestCand.candQuota;
          selectedMembers = bestCand.candCandidates.selected;
          standbys = bestCand.candCandidates.standbys;

          if (!isWholeTeam && bestCand.candidateTeam.members.length > quota) {
            rotationPointers[bestCand.candPointerKey] = (bestCand.candStartIdx + quota) % bestCand.candidateTeam.members.length;
          }

          const swappedTeamName = bestCand.candidateTeam.teamName || `第${bestCand.candidateTeamIdx + 1}組`;

          if (usePhaseShiftCrossLocationMode) {
            // 方案 1 + 方案 2：智慧推進滑動指標（不產生 pendingTeamSwaps 還班債！）
            let allIntermediateBlocked = true;
            for (let s = 1; s < bestCand.distance; s++) {
              if (!skippedByConflictOrCooldown.has(s)) {
                allIntermediateBlocked = false;
                break;
              }
            }
            if (allIntermediateBlocked) {
              weekdayTeamState[dayOfWeek].nextIdx = (bestCand.candidateTeamIdx + 1) % teams.length;
            } else {
              weekdayTeamState[dayOfWeek].nextIdx = (expectedTeamIndex + 1) % teams.length;
            }
            weekdayTeamState[dayOfWeek].lastDate = dateStr;

            if (hasDirectConflict) {
              crossLocationOffsetCount++;
              shiftAdjustMode = 'phase_shift_offset';
              const conflictMembersText = initialConflicts.map(c => c.memberName).join('、');
              const conflictLocNames = [...new Set(initialConflicts.map(c => c.conflictLocation))].join('、');
              const conflictBadgeTitle = conflictLocNames.includes('醫院志工') ? '醫院志工折抵順延' : '跨道場折抵順延';
              const alertNotice = `🛡️ 【${conflictBadgeTitle}】原定${originalTeamName}之成員（${conflictMembersText}）出勤${conflictLocNames}優先，依跨道場總頻率一致原則折抵免補，輪序順延由無連週之【${swappedTeamName}】接替`;

              swapConflictNotice = {
                dateStr,
                originalTeamName,
                swappedTeamName,
                conflictMembersText,
                conflictLocation: conflictLocNames,
                adjustMode: shiftAdjustMode,
                reason: alertNotice
              };

              conflicts.push({
                dateStr,
                isSwapped: true,
                isPhaseShiftOffset: true,
                originalTeamName,
                swappedTeamName,
                memberName: conflictMembersText,
                slotId: `${location}_${dateStr}_${rule.shiftId || (location === '東港聯絡處' ? 'DG_F' : 'YL_F')}_1`,
                currentLocation: location,
                currentShift: rule.shiftLabel || '女眾班',
                otherLocation: conflictLocNames,
                otherShift: initialConflicts.map(c => c.conflictShift).filter(Boolean).join(' / ') || '值班',
                notice: alertNotice,
                suggestAction: `原定【${originalTeamName}】出勤${conflictLocNames}視同完成本輪輪值（折抵免補），滑動順延由【${swappedTeamName}】接替，確保各組頻率一致且不連兩週`
              });
            } else if (hasCooldownConflict) {
              cooldownDeferredCount++;
              shiftAdjustMode = 'cooldown_defer';
              const alertNotice = `🛡️ 【防連週冷卻順延】原定${originalTeamName}因成員近期已有跨道場排班（${initialCooldown.summaryText}），為避免連續兩週值班，自動順延由【${swappedTeamName}】接替`;

              swapConflictNotice = {
                dateStr,
                originalTeamName,
                swappedTeamName,
                conflictMembersText: initialCooldown.summaryText,
                conflictLocation: '防連週冷卻保護',
                adjustMode: shiftAdjustMode,
                reason: alertNotice
              };

              conflicts.push({
                dateStr,
                isSwapped: true,
                isCooldownDeferred: true,
                originalTeamName,
                swappedTeamName,
                memberName: initialCooldown.summaryText,
                slotId: `${location}_${dateStr}_${rule.shiftId || (location === '東港聯絡處' ? 'DG_F' : 'YL_F')}_1`,
                currentLocation: location,
                currentShift: rule.shiftLabel || '女眾班',
                otherLocation: '跨道場防連週護欄',
                otherShift: initialCooldown.summaryText,
                notice: alertNotice,
                suggestAction: `原定【${originalTeamName}】觸發跨道場防連週保護，已自動順延由無連週風險之【${swappedTeamName}】接替`
              });
            } else {
              // 跨道場總頻率削峰填谷順延
              crossLocationOffsetCount++;
              shiftAdjustMode = 'phase_shift_offset';
              const alertNotice = `⚖️ 【跨道場總頻率均衡】原定${originalTeamName}跨道場累積出勤已偏高（平均 ${initialTeamLoad.toFixed(1)} 班 vs ${swappedTeamName} ${bestCand.teamAvgLoad.toFixed(1)} 班），自動折抵順延由【${swappedTeamName}】接替以維持各組頻率一致`;

              swapConflictNotice = {
                dateStr,
                originalTeamName,
                swappedTeamName,
                conflictMembersText: originalTeamName,
                conflictLocation: '跨道場總頻率均衡',
                adjustMode: shiftAdjustMode,
                reason: alertNotice
              };
            }
          } else {
            // 宜蘭園區自身排班：維持和氣週次，僅在未勾選醫院折抵時保留具防連週護欄之還班佇列
            shiftAdjustMode = 'campus_swap';
            const conflictMembersText = hasDirectConflict
              ? initialConflicts.map(c => c.memberName).join('、')
              : initialCooldown.summaryText;
            const conflictLocNames = hasDirectConflict
              ? [...new Set(initialConflicts.map(c => c.conflictLocation))].join('、')
              : '防連週冷卻保護';

            if (hasDirectConflict && !includeHospitalCredit) {
              if (!pendingTeamSwaps[dayOfWeek]) pendingTeamSwaps[dayOfWeek] = {};
              if (!Array.isArray(pendingTeamSwaps[dayOfWeek][bestCand.candidateTeamIdx])) {
                pendingTeamSwaps[dayOfWeek][bestCand.candidateTeamIdx] = [];
              }
              pendingTeamSwaps[dayOfWeek][bestCand.candidateTeamIdx].push({
                paybackIdx: expectedTeamIndex,
                sinceDate: dateStr
              });
            }

            const conflictBadgeTitle = conflictLocNames.includes('醫院志工') ? '醫院志工衝突自動調換' : '防連週冷卻順延';
            const alertNotice = `⚠️ 【${conflictBadgeTitle}】原定${originalTeamName}之成員（${conflictMembersText}）與${conflictLocNames}衝突，已自動調換為無連週風險之【${swappedTeamName}】`;
            swapConflictNotice = {
              dateStr,
              originalTeamName,
              swappedTeamName,
              conflictMembersText,
              conflictLocation: conflictLocNames,
              adjustMode: shiftAdjustMode,
              reason: alertNotice
            };

            conflicts.push({
              dateStr,
              isSwapped: true,
              originalTeamName,
              swappedTeamName,
              memberName: conflictMembersText,
              slotId: `${location}_${dateStr}_${rule.shiftId || 'YL_F'}_1`,
              currentLocation: location,
              currentShift: rule.shiftLabel || '女眾班',
              otherLocation: conflictLocNames,
              otherShift: hasDirectConflict ? (initialConflicts.map(c => c.conflictShift).filter(Boolean).join(' / ') || '值班') : initialCooldown.summaryText,
              notice: alertNotice,
              suggestAction: `原定【${originalTeamName}】改由【${swappedTeamName}】接替`
            });
          }
        }
      }

      if (!swappedSuccess) {
        selectedMembers = initialCandidates.selected;
        standbys = initialCandidates.standbys;
        if (!isWholeTeam && assignedTeam.members && assignedTeam.members.length > quota) {
          rotationPointers[pointerKey] = (startIdx + quota) % assignedTeam.members.length;
        }
        if (usePhaseShiftCrossLocationMode && weekdayTeamState[dayOfWeek]) {
          weekdayTeamState[dayOfWeek].nextIdx = (expectedTeamIndex + 1) % teams.length;
          weekdayTeamState[dayOfWeek].lastDate = dateStr;
        }
        if (hasDirectConflict) {
          const conflictMembersText = initialConflicts.map(c => c.memberName).join('、');
          const conflictLocNames = [...new Set(initialConflicts.map(c => c.conflictLocation))].join('、');
          conflicts.push({
            dateStr,
            isSwapped: false,
            originalTeamName,
            memberName: conflictMembersText,
            slotId: `${location}_${dateStr}_${rule.shiftId || (location === '東港聯絡處' ? 'DG_F' : 'YL_F')}_1`,
            currentLocation: location,
            currentShift: rule.shiftLabel || '女眾班',
            otherLocation: conflictLocNames,
            otherShift: initialConflicts[0]?.conflictShift || '值班',
            notice: `⚠️ 【排班衝突未解】原定${originalTeamName}之成員（${conflictMembersText}）與${conflictLocNames}排班衝突，且同星期其他組別均無法接替，請手動調整！`,
            suggestAction: `優先保留${conflictLocNames}排班，請手動調動${location}值班人員`
          });
        }
      }
    } else {
      // 無衝突、無連週違規：直接採用預期組別並順利推進指標
      selectedMembers = initialCandidates.selected;
      standbys = initialCandidates.standbys;
      if (!isWholeTeam && assignedTeam.members && assignedTeam.members.length > quota) {
        rotationPointers[pointerKey] = (startIdx + quota) % assignedTeam.members.length;
      }
      if (usePhaseShiftCrossLocationMode && weekdayTeamState[dayOfWeek]) {
        weekdayTeamState[dayOfWeek].nextIdx = (expectedTeamIndex + 1) % teams.length;
        weekdayTeamState[dayOfWeek].lastDate = dateStr;
      }
    }

    if (standbys.length > 0) {
      standbyList.push({
        dateStr,
        teamName: assignedTeam.teamName,
        standbys
      });
    }

    if (!teamServeCounts[dayOfWeek]) teamServeCounts[dayOfWeek] = {};
    teamServeCounts[dayOfWeek][effectiveTeamIndex] = (teamServeCounts[dayOfWeek][effectiveTeamIndex] || 0) + 1;

    selectedMembers.forEach(memName => {
      const c = cleanMemberName(memName);
      if (c) {
        memberLocalCounts.set(c, (memberLocalCounts.get(c) || 0) + 1);
        recordLedgerDuty(memName, dateStr, location, rule.shiftLabel || '女眾班', 'local');
      }
    });

    const isCampusMaleDuty = isCampusDuty && rule.genderType === '男';

    if (isCampusMaleDuty) {
      const shift1Members = Array.isArray(assignedTeam.shift1Members)
        ? assignedTeam.shift1Members.map(n => (n || '').trim()).filter(Boolean)
        : (assignedTeam.members ? assignedTeam.members.slice(0, 2) : []);
      const shift2Members = Array.isArray(assignedTeam.shift2Members)
        ? assignedTeam.shift2Members.map(n => (n || '').trim()).filter(Boolean)
        : (assignedTeam.members ? assignedTeam.members.slice(2) : []);

      const subShifts = [
        { shiftId: 'YL_M1', label: '男眾班(一)', startTime: '16:00', endTime: '18:30', timeRange: '16:00~18:30', quota: 2, members: shift1Members },
        { shiftId: 'YL_M2', label: '男眾班(二)', startTime: '18:30', endTime: '20:30', timeRange: '18:30~20:30', quota: 2, members: shift2Members }
      ];

      subShifts.forEach(sub => {
        const daySlotsInMatrix = newMatrix.filter(s => s.dutyDate === dateStr && s.shiftId === sub.shiftId);
        for (let slotIdx = 0; slotIdx < sub.quota; slotIdx++) {
          const slotNumber = slotIdx + 1;
          const memberName = sub.members[slotIdx] || '';
          const memberObj = memberName ? findMemberObj(memberName) : null;

          const matrixSlot = daySlotsInMatrix.find(s => s.slotIndex === slotNumber);
          if (overwriteStrategy === 'empty_only' && matrixSlot && matrixSlot.memberName) {
            skippedSlots.push({ slotId: matrixSlot.id, reason: '已有排班故保留' });
            continue;
          }

          const slotItem = {
            id: `${location}_${dateStr}_${sub.shiftId}_${slotNumber}`,
            location,
            dutyDate: dateStr,
            shiftId: sub.shiftId,
            shiftLabel: sub.label,
            shiftStart: sub.startTime,
            shiftEnd: sub.endTime,
            timeRange: sub.timeRange,
            quota: sub.quota,
            slotIndex: slotNumber,
            genderType: '男',
            isWeekend: dayOfWeek === '0' || dayOfWeek === '6',
            memberId: memberObj ? memberObj.id : (memberName || ''),
            memberName: memberName || '',
            status: memberName ? '已排班' : '未指派'
          };

          if (matrixSlot) {
            matrixSlot.memberName = memberName;
            matrixSlot.memberId = slotItem.memberId;
            matrixSlot.quota = sub.quota;
            matrixSlot.status = slotItem.status;
          } else {
            newMatrix.push(slotItem);
          }
          allGeneratedSlots.push(slotItem);

          if (memberName && !swapConflictNotice) {
            const remainConflict = checkSingleMemberHigherPriorityConflict(memberName, dateStr);
            if (remainConflict) {
              conflicts.push({
                dateStr,
                memberName,
                slotId: slotItem.id,
                currentLocation: location,
                currentShift: slotItem.shiftLabel,
                otherLocation: remainConflict.conflictLocation,
                otherShift: remainConflict.conflictShift,
                notice: `⚠️ 【重複排班衝突】志工「${memberName}」與${remainConflict.conflictLocation}同日排班衝突`,
                suggestAction: `優先保留${remainConflict.conflictLocation}排班，建議調動${location}值班人員`
              });
            }
          }
        }

        if (overwriteStrategy === 'overwrite') {
          const extraSlots = daySlotsInMatrix.filter(s => s.slotIndex > sub.quota);
          extraSlots.forEach(extra => {
            const rmIdx = newMatrix.findIndex(s => s.id === extra.id);
            if (rmIdx >= 0) newMatrix.splice(rmIdx, 1);
            deletedSlots.push({ id: extra.id });
          });
        }
      });
    } else {
      const shiftConfig = typeof getShiftConfig === 'function'
        ? getShiftConfig(location, rule.shiftId, rule.shiftLabel)
        : null;
      const shiftStart = shiftConfig?.startTime || '08:00';
      const shiftEnd = shiftConfig?.endTime || (location === '東港聯絡處' ? '13:00' : '16:00');
      const timeRange = shiftConfig?.timeRange || `${shiftStart}~${shiftEnd}`;
      const targetShiftId = rule.shiftId || (location === '東港聯絡處' ? 'DG_F' : 'YL_F');

      const daySlotsInMatrix = newMatrix.filter(s => s.dutyDate === dateStr && s.shiftId === targetShiftId);

      for (let slotIdx = 0; slotIdx < quota; slotIdx++) {
        const slotNumber = slotIdx + 1;
        const memberName = selectedMembers[slotIdx] || '';
        const memberObj = memberName ? findMemberObj(memberName) : null;

        const matrixSlot = daySlotsInMatrix.find(s => s.slotIndex === slotNumber);
        if (overwriteStrategy === 'empty_only' && matrixSlot && matrixSlot.memberName) {
          skippedSlots.push({ slotId: matrixSlot.id, reason: '已有排班故保留' });
          continue;
        }

        const slotItem = {
          id: `${location}_${dateStr}_${targetShiftId}_${slotNumber}`,
          location,
          dutyDate: dateStr,
          shiftId: targetShiftId,
          shiftLabel: rule.shiftLabel || '女眾班',
          shiftStart,
          shiftEnd,
          timeRange,
          quota,
          slotIndex: slotNumber,
          genderType: rule.genderType || '女',
          isWeekend: dayOfWeek === '0' || dayOfWeek === '6',
          memberId: memberObj ? memberObj.id : (memberName || ''),
          memberName: memberName || '',
          status: memberName ? '已排班' : '未指派'
        };

        if (matrixSlot) {
          matrixSlot.memberName = memberName;
          matrixSlot.memberId = slotItem.memberId;
          matrixSlot.quota = quota;
          matrixSlot.status = slotItem.status;
        } else {
          newMatrix.push({ ...slotItem });
        }

        allGeneratedSlots.push(slotItem);

        if (memberName && !swapConflictNotice) {
          const remainConflict = checkSingleMemberHigherPriorityConflict(memberName, dateStr);
          if (remainConflict) {
            conflicts.push({
              dateStr,
              memberName,
              slotId: slotItem.id,
              currentLocation: location,
              currentShift: slotItem.shiftLabel,
              otherLocation: remainConflict.conflictLocation,
              otherShift: remainConflict.conflictShift,
              notice: `⚠️ 【重複排班衝突】志工「${memberName}」與${remainConflict.conflictLocation}同日排班衝突`,
              suggestAction: `優先保留${remainConflict.conflictLocation}排班，建議調動${location}值班人員`
            });
          }
        }
      }

      if (overwriteStrategy === 'overwrite') {
        const extraSlots = daySlotsInMatrix.filter(s => s.slotIndex > quota);
        extraSlots.forEach(extra => {
          const rmIdx = newMatrix.findIndex(s => s.id === extra.id);
          if (rmIdx >= 0) newMatrix.splice(rmIdx, 1);
          deletedSlots.push({ id: extra.id });
        });
      }
    }

    const displayTeamName = isTeamPayback
      ? `${assignedTeam.teamName} (優先還班)`
      : (swapConflictNotice
        ? (swapConflictNotice.adjustMode === 'phase_shift_offset'
          ? `${assignedTeam.teamName} (順延接替${swapConflictNotice.originalTeamName})`
          : (swapConflictNotice.adjustMode === 'cooldown_defer'
            ? `${assignedTeam.teamName} (防連週順延${swapConflictNotice.originalTeamName})`
            : `${assignedTeam.teamName} (與${swapConflictNotice.originalTeamName}對換)`))
        : assignedTeam.teamName);

    scheduledDetails.push({
      dateStr,
      dayOfWeek,
      teamIndex: effectiveTeamIndex,
      heqi: isCampusDuty ? assignedHeqi : (rule.heqiGroup || '常態輪值'),
      teamName: displayTeamName,
      originalTeamName: swapConflictNotice ? swapConflictNotice.originalTeamName : null,
      swappedTeamName: swapConflictNotice ? swapConflictNotice.swappedTeamName : null,
      conflictLocation: swapConflictNotice ? swapConflictNotice.conflictLocation : null,
      adjustMode: swapConflictNotice ? swapConflictNotice.adjustMode : null,
      assignedCount: selectedMembers.length,
      assignedMembers: selectedMembers,
      standbys,
      isPayback: isTeamPayback,
      adjustedNotice: isTeamPayback
        ? `🔄 【優先還班】歸還原定 ${paybackOriginInfo?.sinceDate} 代班之班次`
        : (swapConflictNotice ? swapConflictNotice.reason : null),
      swapNotice: swapConflictNotice ? swapConflictNotice.reason : null
    });

    curr.setDate(curr.getDate() + 1);
  }

  // 同步保存持久化指標（滑動組別指標 + 雙軌待補班/預支抵扣；非園區清空舊還班債）
  const nextPersistedWeekdayPointers = { ...persistedWeekdayPointers };
  Object.entries(weekdayTeamState).forEach(([dKey, st]) => {
    if (st && st.lastDate) {
      nextPersistedWeekdayPointers[dKey] = { nextIdx: st.nextIdx, lastDate: st.lastDate };
    }
  });
  rotationPointers._weekdayTeamPointers = nextPersistedWeekdayPointers;
  rotationPointers._pendingTeamSwaps = usePhaseShiftCrossLocationMode ? {} : pendingTeamSwaps;
  rotationPointers._pendingSeqOwed = pendingSeqOwed;
  rotationPointers._preServedSeqCredits = preServedSeqCredits;

  // 驗證本區間產出是否有任何跨道場連兩週 / 同週重複違規
  const backToBackViolations = [];
  let minCrossLocationGapDays = 999;

  scheduledDetails.forEach(item => {
    const members = item.assignedMembers || [];
    members.forEach(memName => {
      const cd = evaluateMemberCooldown(memName, item.dateStr);
      if (cd.minAbsGapDays < minCrossLocationGapDays) {
        minCrossLocationGapDays = cd.minAbsGapDays;
      }
      const isViolationRecord = isSequentialRule ? cd.hasMinGapViolation : cd.isSameOrAdjacentWeek;
      if (isViolationRecord) {
        backToBackViolations.push({
          dateStr: item.dateStr,
          memberName: memName,
          teamName: item.teamName,
          reason: cd.summaryText
        });
      }
    });
  });

  // 計算公平性摘要統計
  const allTrackedNames = new Set([
    ...memberLocalCounts.keys(),
    ...memberHistoricalCounts.keys(),
    ...memberCampusCounts.keys(),
    ...(includeHospitalCredit ? memberHospitalCounts.keys() : [])
  ]);

  const memberStats = [];
  allTrackedNames.forEach(name => {
    const local = memberLocalCounts.get(name) || 0;
    const hist = memberHistoricalCounts.get(name) || 0;
    const campus = memberCampusCounts.get(name) || 0;
    const hosp = memberHospitalCounts.get(name) || 0;
    const totalLoad = getMemberBalanceWeight(name);

    if (local > 0 || hist > 0 || campus > 0 || hosp > 0) {
      memberStats.push({
        name,
        localCount: local,
        histCount: hist,
        campusCount: campus,
        hospitalCount: hosp,
        totalLoad,
        totalCount: local + campus + (includeHospitalCredit ? hosp : 0)
      });
    }
  });

  memberStats.sort((a, b) => b.totalLoad - a.totalLoad || b.localCount - a.localCount);

  const activeLocalStats = memberStats.filter(s => s.localCount > 0);
  const minLocal = activeLocalStats.length ? Math.min(...activeLocalStats.map(s => s.localCount)) : 0;
  const maxLocal = activeLocalStats.length ? Math.max(...activeLocalStats.map(s => s.localCount)) : 0;
  const avgLocal = activeLocalStats.length ? (activeLocalStats.reduce((acc, s) => acc + s.localCount, 0) / activeLocalStats.length).toFixed(1) : 0;

  const minTotal = memberStats.length ? Math.min(...memberStats.map(s => s.totalLoad)) : 0;
  const maxTotal = memberStats.length ? Math.max(...memberStats.map(s => s.totalLoad)) : 0;
  const avgTotal = memberStats.length ? (memberStats.reduce((acc, s) => acc + s.totalLoad, 0) / memberStats.length).toFixed(1) : 0;

  const fairnessSummary = {
    balanceScope,
    includeHospitalCredit,
    historicalCountTotal: Array.from(memberHistoricalCounts.values()).reduce((a, b) => a + b, 0),
    minLocal,
    maxLocal,
    avgLocal,
    minTotal,
    maxTotal,
    avgTotal,
    spread: maxLocal - minLocal,
    totalSpread: maxTotal - minTotal,
    memberStats,
    pendingOwedList: [
      ...(pendingSeqOwed.weekday || []).map(x => ({ ...x, track: '平日' })),
      ...(pendingSeqOwed.weekend || []).map(x => ({ ...x, track: '假日' }))
    ],
    preServedCreditsCount: (preServedSeqCredits.weekday?.length || 0) + (preServedSeqCredits.weekend?.length || 0),
    teamSwapDebtsCount: Object.values(rotationPointers._pendingTeamSwaps || {}).reduce((sum, dayMap) => {
      return sum + Object.values(dayMap).reduce((s2, list) => s2 + (Array.isArray(list) ? list.length : 0), 0);
    }, 0),
    backToBackViolations,
    backToBackCount: backToBackViolations.length,
    minCrossLocationGapDays: minCrossLocationGapDays === 999 ? null : minCrossLocationGapDays,
    cooldownDeferredCount,
    crossLocationOffsetCount
  };

  return {
    matrixList: newMatrix,
    allGeneratedSlots,
    deletedSlots,
    scheduledDetails,
    conflicts,
    standbyList,
    skippedSlots,
    fairnessSummary,
    updatedRotationPointers: rotationPointers,
    ruleId: rule?.id
  };
}
