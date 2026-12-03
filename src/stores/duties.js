import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getCollectionDocs, batchWriteItems } from '@/firebase/db';
import { where } from 'firebase/firestore';
import { useLocationsStore } from './locations';

// 道場班次時段常數定義 (含標準時段字串與席次需求 quota)
export const DUTY_SHIFTS_CONFIG = {
  '東港聯絡處': [
    { shiftId: 'DG_F', label: '女眾班', startTime: '08:00', endTime: '13:00', timeRange: '08:00~13:00', gender: '女', quota: 2 },
    { shiftId: 'DG_M', label: '男眾班', startTime: '13:00', endTime: '17:00', timeRange: '13:00~17:00', gender: '男', quota: 1 }
  ],
  '宜蘭園區': [
    { shiftId: 'YL_F', label: '女眾班', startTime: '08:00', endTime: '16:00', timeRange: '08:00~16:00', gender: '女', quota: 4 },
    { shiftId: 'YL_M1', label: '男眾班(一)', startTime: '16:00', endTime: '18:30', timeRange: '16:00~18:30', gender: '男', quota: 2 },
    { shiftId: 'YL_M2', label: '男眾班(二)', startTime: '18:30', endTime: '20:30', timeRange: '18:30~20:30', gender: '男', quota: 2 }
  ]
};

export function getStandardShiftConfig(location, shiftId, label) {
  let list = DUTY_SHIFTS_CONFIG[location];
  if (!list || list.length === 0) {
    try {
      const locationsStore = useLocationsStore();
      list = locationsStore.getShiftsForLocation(location);
    } catch {
      list = [];
    }
  }
  return list ? (list.find(s => s.shiftId === shiftId || s.label === label) || null) : null;
}

export function getStandardShiftQuota(location, shiftId, genderType = '女') {
  const found = getStandardShiftConfig(location, shiftId);
  if (found && typeof found.quota === 'number') return found.quota;
  // 若為未預設之道場或班次，根據已知代碼或眾別推導
  if (shiftId === 'DG_F') return 2;
  if (shiftId === 'DG_M') return 1;
  if (shiftId === 'YL_F') return 4;
  return genderType === '男' ? 2 : 4;
}

export const useDutiesStore = defineStore('duties', () => {
  const duties = ref([]);
  const hospitalDuties = ref([]);
  const loading = ref(false);

  function getShiftTimeRange(location, shiftId, label) {
    const found = getStandardShiftConfig(location, shiftId, label);
    return found ? found.timeRange : '';
  }

  /**
   * 過濾並自動清理資料庫中因跨月重排（大組換小組）而殘留的過期高序號席位
   * 例如：原排 3 人組 (slot 1~3)，後重排覆蓋為 2 人組 (slot 1~2, quota=2)，舊的 slot 3 即為過期殘留席位
   */
  function sanitizeAndCleanStaleDutySlots(rawList = []) {
    if (!Array.isArray(rawList) || rawList.length === 0) return [];

    // 1. 先依業務唯一鍵 (location + dutyDate + shiftId + slotIndex) 去重
    const uniqueMap = new Map();
    const staleToDelete = [];

    rawList.forEach(item => {
      if (!item || !item.location || !item.dutyDate || !item.shiftId) return;
      if (item.location === '醫院志工' || item.location === '醫院志工模板') {
        uniqueMap.set(item.id || `${item.location}_${item.dutyDate}_${Math.random()}`, item);
        return;
      }
      const bizKey = `${item.location}__${item.dutyDate}__${item.shiftId}__${item.slotIndex || 1}`;
      if (!uniqueMap.has(bizKey)) {
        uniqueMap.set(bizKey, item);
      } else {
        const current = uniqueMap.get(bizKey);
        const expectedPrefix = `${item.location}_`;
        const itemMatches = item.id && item.id.startsWith(expectedPrefix);
        const currentMatches = current.id && current.id.startsWith(expectedPrefix);
        const itemTime = item.updatedAt?.toMillis?.() || 0;
        const currTime = current.updatedAt?.toMillis?.() || 0;

        if ((!currentMatches && itemMatches) || (itemMatches === currentMatches && itemTime > currTime)) {
          if (current.id) staleToDelete.push({ id: current.id });
          uniqueMap.set(bizKey, item);
        } else {
          if (item.id) staleToDelete.push({ id: item.id });
        }
      }
    });

    const deduped = Array.from(uniqueMap.values());

    // 2. 依 (location + dutyDate + shiftId) 分組檢查是否有超過當期 quota 之舊殘留席位
    const shiftGroups = new Map();
    const validList = [];

    deduped.forEach(item => {
      if (item.location === '醫院志工' || item.location === '醫院志工模板') {
        validList.push(item);
        return;
      }
      const groupKey = `${item.location}__${item.dutyDate}__${item.shiftId}`;
      if (!shiftGroups.has(groupKey)) shiftGroups.set(groupKey, []);
      shiftGroups.get(groupKey).push(item);
    });

    for (const slots of shiftGroups.values()) {
      slots.sort((a, b) => (a.slotIndex || 0) - (b.slotIndex || 0));
      const slot1 = slots.find(s => s.slotIndex === 1) || slots[0];
      if (!slot1) continue;

      const activeQuota = typeof slot1.quota === 'number' ? slot1.quota : null;
      const slot1Time = slot1.updatedAt?.toMillis?.() || 0;

      slots.forEach(s => {
        const sTime = s.updatedAt?.toMillis?.() || 0;
        const isOlderRun = slot1Time > 0 && sTime > 0 && (slot1Time - sTime > 5000);
        const exceedsQuota = activeQuota !== null && (s.slotIndex || 1) > activeQuota;

        // 若席位序號超過第一席所記錄的當期組別人數上限 (quota)，且更新時間明顯早於第一席（或 quota 與第一席不一致），判定為跨組殘留席位
        if (exceedsQuota && (isOlderRun || (typeof s.quota === 'number' && s.quota !== activeQuota))) {
          if (s.id) staleToDelete.push({ id: s.id });
        } else {
          validList.push(s);
        }
      });
    }

    if (staleToDelete.length > 0) {
      batchWriteItems('dutyShifts', staleToDelete, 'delete').catch(() => {});
    }

    return validList;
  }

  async function fetchDutySchedule(location, year, month) {
    loading.value = true;
    try {
      const prefix = `${year}-${String(month).padStart(2, '0')}`;
      const rawList = await getCollectionDocs('dutyShifts', [
        where('location', '==', location)
      ]);
      const list = sanitizeAndCleanStaleDutySlots(rawList);
      const mapped = list
        .filter(d => (d.dutyDate || '').startsWith(prefix))
        .map(d => ({
          ...d,
          timeRange: d.timeRange || getShiftTimeRange(location, d.shiftId, d.shiftLabel)
        }))
        .sort((a, b) => (a.dutyDate + a.id).localeCompare(b.dutyDate + b.id));
      if (location === '醫院志工') {
        hospitalDuties.value = mapped;
      } else {
        duties.value = mapped;
      }
      return mapped;
    } finally {
      loading.value = false;
    }
  }

  /**
   * 取得指定道場在指定日期區間之排班清單 (純讀取，不覆蓋 duties 狀態，避免並行衝突)
   */
  async function getDutyScheduleByRange(location, startDate, endDate) {
    try {
      const rawList = await getCollectionDocs('dutyShifts', [
        where('location', '==', location)
      ]);
      const list = sanitizeAndCleanStaleDutySlots(rawList);
      return list
        .filter(d => {
          if (!d.dutyDate) return false;
          if (startDate && d.dutyDate < startDate) return false;
          if (endDate && d.dutyDate > endDate) return false;
          return true;
        })
        .map(d => ({
          ...d,
          timeRange: d.timeRange || getShiftTimeRange(location, d.shiftId, d.shiftLabel)
        }))
        .sort((a, b) => {
          const cmp = (a.dutyDate || '').localeCompare(b.dutyDate || '');
          if (cmp !== 0) return cmp;
          return (a.id || '').localeCompare(b.id || '');
        });
    } catch (err) {
      console.error('getDutyScheduleByRange error:', err);
      return [];
    }
  }

  /**
   * 依自訂日期區間 (startDate ~ endDate) 載入指定道場排班清單
   */
  async function fetchDutyScheduleByRange(location, startDate, endDate) {
    loading.value = true;
    try {
      const mapped = await getDutyScheduleByRange(location, startDate, endDate);
      if (location === '醫院志工') {
        hospitalDuties.value = mapped;
      } else {
        duties.value = mapped;
      }
      return mapped;
    } finally {
      loading.value = false;
    }
  }

  /**
   * 讀取指定年月之預排醫院志工清單
   */
  async function fetchHospitalVolunteerSchedule(year, month) {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    const list = await getCollectionDocs('dutyShifts', [
      where('location', '==', '醫院志工')
    ]);
    const mapped = list
      .filter(d => (d.dutyDate || '').startsWith(prefix) && !!d.memberName)
      .sort((a, b) => (a.dutyDate + (a.memberName || '')).localeCompare(b.dutyDate + (b.memberName || '')));
    hospitalDuties.value = mapped;
    return mapped;
  }

  /**
   * 讀取指定日期區間之預排醫院志工清單
   */
  async function getHospitalVolunteerScheduleByRange(startDate, endDate) {
    const list = await getDutyScheduleByRange('醫院志工', startDate, endDate);
    return list.filter(d => !!d.memberName);
  }

  /**
   * 取得指定日期之前（前 N 個月）的志工實際出勤次數累計與近期出勤日期明細（跨月滾動平衡 + 防連週冷卻帳本）
   * @param {string} beforeDateStr 基準開始日 'YYYY-MM-DD'
   * @param {number} monthsBack 往前滾動幾個月計算總班數 (預設 3；即使為 0 仍會讀取前 21 天出勤日期供跨月防連週護欄使用)
   * @param {boolean} includeHospital 是否納入醫院志工出勤
   * @returns {Promise<{ counts: Map<string, number>, dutyDatesMap: Map<string, Array<{ dutyDate: string, location: string, shiftLabel: string }>> }>}
   */
  async function getHistoricalDutyData(beforeDateStr, monthsBack = 3, includeHospital = false) {
    const emptyRes = { counts: new Map(), dutyDatesMap: new Map() };
    if (!beforeDateStr) return emptyRes;
    try {
      const [y, m, d] = beforeDateStr.split('-').map(Number);
      const beforeObj = new Date(y, m - 1, d);
      // 至少往前 21 天以精準偵測跨月連續兩週／最小間隔保護
      const cooldownStartObj = new Date(beforeObj.getTime() - 21 * 86400000);
      const cooldownStartStr = `${cooldownStartObj.getFullYear()}-${String(cooldownStartObj.getMonth() + 1).padStart(2, '0')}-${String(cooldownStartObj.getDate()).padStart(2, '0')}`;

      let countStartStr = beforeDateStr;
      if (monthsBack > 0) {
        const startObj = new Date(y, m - 1 - monthsBack, 1);
        countStartStr = `${startObj.getFullYear()}-${String(startObj.getMonth() + 1).padStart(2, '0')}-01`;
      }

      const fetchStartStr = countStartStr < cooldownStartStr ? countStartStr : cooldownStartStr;

      const rawDocs = await getCollectionDocs('dutyShifts');
      const allDocs = sanitizeAndCleanStaleDutySlots(rawDocs);
      const counts = new Map();
      const dutyDatesMap = new Map();

      allDocs.forEach(doc => {
        if (!doc.dutyDate || !doc.memberName) return;
        if (doc.dutyDate < fetchStartStr || doc.dutyDate >= beforeDateStr) return;
        if (doc.status === '未指派' || doc.memberName.includes('未指派')) return;
        if (doc.location === '醫院志工模板') return;
        if (!includeHospital && doc.location === '醫院志工') return;

        const cleanName = doc.memberName.replace(/[★*☆\s]/g, '').trim();
        if (!cleanName) return;

        if (monthsBack > 0 && doc.dutyDate >= countStartStr) {
          counts.set(cleanName, (counts.get(cleanName) || 0) + 1);
        }

        if (!dutyDatesMap.has(cleanName)) {
          dutyDatesMap.set(cleanName, []);
        }
        dutyDatesMap.get(cleanName).push({
          dutyDate: doc.dutyDate,
          location: doc.location || '',
          shiftLabel: doc.shiftLabel || ''
        });
      });

      return { counts, dutyDatesMap };
    } catch (err) {
      console.error('getHistoricalDutyData error:', err);
      return emptyRes;
    }
  }

  /**
   * 取得指定日期之前（前 N 個月）的志工實際出勤次數累計（跨月滾動平衡帳本）
   * @param {string} beforeDateStr 基準開始日 'YYYY-MM-DD'
   * @param {number} monthsBack 往前滾動幾個月 (預設 3)
   * @param {boolean} includeHospital 是否納入醫院志工出勤
   * @returns {Promise<Map<string, number>>} 乾淨姓名 -> 歷史總出勤班數
   */
  async function getHistoricalDutyCounts(beforeDateStr, monthsBack = 3, includeHospital = false) {
    if (!beforeDateStr || monthsBack <= 0) return new Map();
    const { counts } = await getHistoricalDutyData(beforeDateStr, monthsBack, includeHospital);
    return counts;
  }

  /**
   * 批次新增預排醫院志工及日期
   * @param {Object} payload { dates: string[], members: Array<{id, name, gender}>, hospitalName: string, note: string }
   */
  async function addHospitalVolunteerSchedules({ dates = [], members = [], hospitalName = '醫院志工', note = '' }) {
    if (!dates.length || !members.length) return [];
    const items = [];
    const cleanLabel = (hospitalName || '醫院志工').trim() || '醫院志工';

    dates.forEach(dateStr => {
      if (!dateStr) return;
      const [y, m, d] = dateStr.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      const isWeekend = dateObj.getDay() === 0 || dateObj.getDay() === 6;

      members.forEach(mem => {
        const memberName = (mem.name || '').trim();
        if (!memberName) return;
        const memberId = mem.id || memberName;
        const safeKey = String(memberId).replace(/[\/\s.#$[\]]/g, '_');
        items.push({
          id: `醫院志工_${dateStr}_HOSP_${safeKey}`,
          location: '醫院志工',
          dutyDate: dateStr,
          shiftId: 'HOSP_VOL',
          shiftLabel: cleanLabel,
          hospitalName: cleanLabel,
          shiftStart: '08:00',
          shiftEnd: '17:00',
          timeRange: '全天',
          slotIndex: 1,
          genderType: mem.gender || '女',
          isWeekend,
          memberId: mem.id || '',
          memberName,
          note: (note || '').trim(),
          status: '已排班'
        });
      });
    });

    if (items.length > 0) {
      await batchWriteItems('dutyShifts', items, 'set');
    }
    return items;
  }

  const hospitalBatchTemplates = ref([]);

  /**
   * 讀取所有歷史預排醫院志工紀錄（供跨月份複製歷史批次名單使用）
   */
  async function fetchAllHospitalVolunteerSchedules() {
    const list = await getCollectionDocs('dutyShifts', [
      where('location', '==', '醫院志工')
    ]);
    return list
      .filter(d => !!d.dutyDate && !!d.memberName)
      .sort((a, b) => (b.dutyDate + (a.memberName || '')).localeCompare(a.dutyDate + (b.memberName || '')));
  }

  /**
   * 讀取常用醫院志工批次名單模板
   */
  async function fetchHospitalBatchTemplates() {
    const list = await getCollectionDocs('dutyShifts', [
      where('location', '==', '醫院志工模板')
    ]);
    const sorted = list
      .filter(t => Array.isArray(t.members) && t.members.length > 0)
      .sort((a, b) => (a.templateName || '').localeCompare(b.templateName || ''));
    hospitalBatchTemplates.value = sorted;
    return sorted;
  }

  /**
   * 儲存常用醫院志工批次名單模板
   */
  async function saveHospitalBatchTemplate({ id = '', templateName = '', hospitalName = '醫院志工', members = [] }) {
    const cleanName = (templateName || '').trim() || '常用醫院志工批次名單';
    const docId = id || `醫院志工模板_${Date.now()}`;
    const item = {
      id: docId,
      location: '醫院志工模板',
      templateName: cleanName,
      hospitalName: (hospitalName || '醫院志工').trim() || '醫院志工',
      members: members.map(m => ({
        id: m.id || '',
        name: (m.name || '').trim(),
        gender: m.gender || '女',
        orgText: m.orgText || ''
      })).filter(m => !!m.name)
    };
    await batchWriteItems('dutyShifts', [item], 'set');
    await fetchHospitalBatchTemplates();
    return item;
  }

  /**
   * 刪除常用醫院志工批次名單模板
   */
  async function deleteHospitalBatchTemplate(templateId) {
    if (!templateId) return;
    await batchWriteItems('dutyShifts', [{ id: templateId }], 'delete');
    await fetchHospitalBatchTemplates();
  }

  /**
   * 批次刪除預排醫院志工紀錄
   */
  async function deleteHospitalVolunteerSchedules(itemsOrIds = []) {
    if (!itemsOrIds || itemsOrIds.length === 0) return;
    const toDelete = itemsOrIds
      .map(x => (typeof x === 'string' ? { id: x } : { id: x.id }))
      .filter(x => !!x.id);
    if (toDelete.length > 0) {
      await batchWriteItems('dutyShifts', toDelete, 'delete');
    }
  }

  async function saveMonthlyDuties(location, year, month, dutyList, deletedSlots = []) {
    loading.value = true;
    try {
      if (deletedSlots && deletedSlots.length > 0) {
        await batchWriteItems('dutyShifts', deletedSlots, 'delete');
      }

      // 統計同日同班別的總席位數，確保手動增減席位後儲存時，所有席位的 quota 與 updatedAt 完全一致
      const shiftSlotCounts = new Map();
      dutyList.forEach(item => {
        const key = `${item.dutyDate}__${item.shiftId}`;
        shiftSlotCounts.set(key, (shiftSlotCounts.get(key) || 0) + 1);
      });

      const cleanedItems = dutyList.map(item => {
        const key = `${item.dutyDate}__${item.shiftId}`;
        const dynamicQuota = shiftSlotCounts.get(key) || item.quota || 1;
        return {
          id: item.id || `${location}_${item.dutyDate}_${item.shiftId}_${item.slotIndex}`,
          location: location,
          dutyDate: item.dutyDate,
          shiftId: item.shiftId,
          shiftLabel: item.shiftLabel,
          shiftStart: item.shiftStart || '',
          shiftEnd: item.shiftEnd || '',
          timeRange: item.timeRange || getShiftTimeRange(location, item.shiftId, item.shiftLabel),
          quota: dynamicQuota,
          slotIndex: item.slotIndex,
          genderType: item.genderType,
          isWeekend: item.isWeekend || false,
          memberId: item.memberId || '',
          memberName: item.memberName || '',
          status: item.memberName ? '已排班' : '未指派'
        };
      });

      await batchWriteItems('dutyShifts', cleanedItems, 'set');
      await fetchDutySchedule(location, year, month);
    } finally {
      loading.value = false;
    }
  }

  function generateMonthlyTemplate(location, year, month) {
    let shiftsConfig = DUTY_SHIFTS_CONFIG[location];
    if (!shiftsConfig || shiftsConfig.length === 0) {
      try {
        const locationsStore = useLocationsStore();
        shiftsConfig = locationsStore.getShiftsForLocation(location);
      } catch {
        shiftsConfig = [];
      }
    }
    const daysInMonth = new Date(year, month, 0).getDate();
    const result = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dateObj = new Date(year, month - 1, day);
      const isWeekend = dateObj.getDay() === 0 || dateObj.getDay() === 6;

      shiftsConfig.forEach(conf => {
        for (let slot = 1; slot <= conf.quota; slot++) {
          result.push({
            id: `${location}_${dateStr}_${conf.shiftId}_${slot}`,
            location,
            dutyDate: dateStr,
            shiftId: conf.shiftId,
            shiftLabel: conf.label,
            shiftStart: conf.startTime,
            shiftEnd: conf.endTime,
            timeRange: conf.timeRange,
            quota: conf.quota,
            slotIndex: slot,
            genderType: conf.gender,
            isWeekend,
            memberId: '',
            memberName: ''
          });
        }
      });
    }
    return result;
  }

  return {
    duties,
    hospitalDuties,
    hospitalBatchTemplates,
    loading,
    DUTY_SHIFTS_CONFIG,
    getShiftTimeRange,
    fetchDutySchedule,
    fetchDutyScheduleByRange,
    getDutyScheduleByRange,
    fetchHospitalVolunteerSchedule,
    fetchAllHospitalVolunteerSchedules,
    getHospitalVolunteerScheduleByRange,
    getHistoricalDutyData,
    getHistoricalDutyCounts,
    addHospitalVolunteerSchedules,
    deleteHospitalVolunteerSchedules,
    fetchHospitalBatchTemplates,
    saveHospitalBatchTemplate,
    deleteHospitalBatchTemplate,
    saveMonthlyDuties,
    generateMonthlyTemplate
  };
});
