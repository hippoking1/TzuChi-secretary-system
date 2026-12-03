import { defineStore } from 'pinia';
import { ref } from 'vue';
import { where } from 'firebase/firestore';
import { getDocById, setDocById, deleteDocById, getCollectionDocs, batchWriteItems } from '@/firebase/db';
import { getStandardShiftConfig, getStandardShiftQuota } from '@/stores/duties';
import {
  formatDaysShortText,
  normalizeMemberConstraint,
  formatMemberConstraintBadge,
  getMemberConstraint,
  evaluateMemberAvailability,
  canMemberWorkTrack,
  getWeekDiff as calcWeekDiff,
  getHeqiForDate as calcHeqiForDate,
  getHeqiRoundIndex as calcHeqiRoundIndex,
  runAutoScheduleEngine
} from '@/utils/dutySchedulerEngine';

export {
  formatDaysShortText,
  normalizeMemberConstraint,
  formatMemberConstraintBadge,
  getMemberConstraint,
  evaluateMemberAvailability,
  canMemberWorkTrack
};

/**
 * 取得排班規則之基本需求人數 (自適應當前道場與班次)
 */
export function getRuleQuota(rule) {
  if (!rule) return 4;
  if (typeof rule.quota === 'number' && rule.quota > 0) {
    return rule.quota;
  }
  return getStandardShiftQuota(rule.location, rule.shiftId, rule.genderType);
}

// 和氣二園區女眾班標準組別名單（依指示預載）
export const DEFAULT_HEQI2_FEMALE_TEAMS = {
  // 1: 週一
  '1': [
    { teamName: '第一組', members: ['吳金甘', '王金碧', '劉淑美', '林麗雪', '李娟如'] },
    { teamName: '第二組', members: ['陳美柑', '呂秀美', '趙品玲', '周素琴'] },
    { teamName: '第三組', members: ['李麗華', '吳燕琴', '張瑛真', '林秀蘭'] },
    { teamName: '第四組', members: ['夏麗香', '鄧莉莉', '李妨鎂', '鍾桂英', '李麗珠'] },
    { teamName: '第五組', members: ['陳麗琴', '曾琬紜', '簡美花', '李麗鴻'] }
  ],
  // 2: 週二
  '2': [
    { teamName: '第一組', members: ['黃美玉', '林寶玉', '楊阿款', '李阿鳳'] },
    { teamName: '第二組', members: ['何素珍', '王麗花', '林明秋', '莊素貞'] },
    { teamName: '第三組', members: ['陳金玉', '馬麗香', '蔡素卿', '陳晚'] },
    { teamName: '第四組', members: ['沈秀娟', '刁玉菁', '劉美華', '楊素卿'] }
  ],
  // 3: 週三
  '3': [
    { teamName: '第一組', members: ['林麗嬌', '林雪珠', '邱貴珠', '唐美蘭'] },
    { teamName: '第二組', members: ['陳惠華', '李月雲', '劉林沛錚', '張玉葉'] },
    { teamName: '第三組', members: ['陳金治', '盧美惠', '洪黃碧娥', '林碧玉'] },
    { teamName: '第四組', members: ['林默嫻', '何玲珠', '游素鎜', '邱美惠', '劉美惠'] },
    { teamName: '第五組', members: ['高麗娜', '許麗琴', '陳慧卿', '朱素英'] }
  ],
  // 4: 週四
  '4': [
    { teamName: '第一組', members: ['胡慧美', '簡保時', '李莊囍', '陳慈慧'] },
    { teamName: '第二組', members: ['唐琇珍', '王美玉', '許惠珠', '藍秀鑾'] },
    { teamName: '第三組', members: ['吳雲嬌', '林麗華', '蕳思伃', '林英美'] },
    { teamName: '第四組', members: ['陳美惠', '郭馨心', '陳淑芬', '李惠玲'] },
    { teamName: '第五組', members: ['江美玉', '簡驪餘', '張素華', '李桂美'] }
  ],
  // 5: 週五
  '5': [
    { teamName: '第一組', members: ['陳美月', '林碧霞', '林淑芬', '何彩屏'] },
    { teamName: '第二組', members: ['陳汶玉', '石余秀英', '楊寓麟'] },
    { teamName: '第三組', members: ['林乳如', '賴素錦', '李美惠', '吳蕎妤'] },
    { teamName: '第四組', members: ['郭芮安', '簡明珠', '林祉如', '莊秀如'] }
  ],
  // 6: 週六
  '6': [
    { teamName: '第一組', members: ['賴美央', '曾麗鳳', '朱美娥', '邱美珍'] },
    { teamName: '第二組', members: ['余欣芸', '梁芮珊', '蔡金珀', '黃傢蘭'] },
    { teamName: '第三組', members: ['唐淑鳳', '林淑妙', '林恉顓', '何佩珊'] },
    { teamName: '第四組', members: ['林惠萍', '邱秀蘭', '李偲瑋', '林雅葳'] },
    { teamName: '第五組', members: ['林彣玲', '鍾沛湄', '林倩如', '吳淑莉'] }
  ],
  // 0: 週日
  '0': [
    { teamName: '第一組', members: ['廖月雲', '廖月鳯', '廖苡均', '許淑芳'] },
    { teamName: '第二組', members: ['吳育華', '周嘉華', '楊默君', '吳秀薇', '吳素惠'] },
    { teamName: '第三組', members: ['陳柔秀', '許嘉如', '江吳桂美', '陳美璊'] },
    { teamName: '第四組', members: ['黃林金惠', '林素卿', '林秀李', '黃靜鳳'] },
    { teamName: '第五組', members: ['簡辰玲', '潘美諭', '沈碧霞', '吳美珍', '黃麗菊'] }
  ]
};

// 宜蘭園區和氣二女眾標準規則物件
export const DEFAULT_HEQI2_CAMPUS_FEMALE_RULE = {
  id: 'rule_heqi2_campus_female',
  ruleName: '宜蘭園區女眾值班規則',
  heqiGroup: '和氣二',
  location: '宜蘭園區',
  shiftId: 'YL_F',
  shiftLabel: '女眾班',
  genderType: '女',
  quota: 4,
  ruleType: 'weekday_group_rotation', // 星期 × 整組輪替
  weekdayTeams: JSON.parse(JSON.stringify(DEFAULT_HEQI2_FEMALE_TEAMS)),
  rotationPointers: {},
  enabled: true
};

// 宜蘭園區和氣二男眾標準組別名單（同一組內分為獨立兩小組：男眾班一與男眾班二，防止一人缺員時第二班往前誤補）
export const DEFAULT_HEQI2_CAMPUS_MALE_TEAMS = {
  '1': [
    {
      teamName: '第一組',
      shift1Members: ['林東建', '李世清'],
      shift2Members: ['徐進財', '葉文熙'],
      members: ['林東建', '李世清', '徐進財', '葉文熙']
    },
    {
      teamName: '第二組',
      shift1Members: ['陳敬福', '李建福'],
      shift2Members: ['楊洦育', '林富興'],
      members: ['陳敬福', '李建福', '楊洦育', '林富興']
    }
  ],
  '2': [
    {
      teamName: '第一組',
      shift1Members: ['黃木村', '吳順王'],
      shift2Members: ['薛登霖', '黃冠諺'],
      members: ['黃木村', '吳順王', '薛登霖', '黃冠諺']
    },
    {
      teamName: '第二組',
      shift1Members: ['張錫俊', '許烜彰'],
      shift2Members: ['葉文熙', '黃志煌'],
      members: ['張錫俊', '許烜彰', '葉文熙', '黃志煌']
    }
  ],
  '3': [
    {
      teamName: '第一組',
      shift1Members: ['楊振風', '吳世明'],
      shift2Members: ['吳福源', '吳春榮'],
      members: ['楊振風', '吳世明', '吳福源', '吳春榮']
    },
    {
      teamName: '第二組',
      shift1Members: ['黃國材', '鄭文松'],
      shift2Members: ['林茂祥', '黃文彥'],
      members: ['黃國材', '鄭文松', '林茂祥', '黃文彥']
    }
  ],
  '4': [
    {
      teamName: '第一組',
      shift1Members: ['陳茂春', '呂連通'],
      shift2Members: ['許國基', '李自強'],
      members: ['陳茂春', '呂連通', '許國基', '李自強']
    },
    {
      teamName: '第二組',
      shift1Members: ['游潤儔', '陳榮忠'],
      shift2Members: ['賴建宏', '徐家福'],
      members: ['游潤儔', '陳榮忠', '賴建宏', '徐家福']
    }
  ],
  '5': [
    {
      teamName: '第一組',
      shift1Members: ['楊志忠', '李長和'],
      shift2Members: ['陳振川', '林明村'],
      members: ['楊志忠', '李長和', '陳振川', '林明村']
    },
    {
      teamName: '第二組',
      shift1Members: ['石有杉', '莊盧達'],
      shift2Members: ['林子民', '黃文彬'],
      members: ['石有杉', '莊盧達', '林子民', '黃文彬']
    }
  ],
  '6': [
    {
      teamName: '第一組',
      shift1Members: ['游天祥', '吳金福'],
      shift2Members: ['莊漢僑', '莊志忠'],
      members: ['游天祥', '吳金福', '莊漢僑', '莊志忠']
    },
    {
      teamName: '第二組',
      shift1Members: ['龔福鳴', '鄒肇財'],
      shift2Members: ['游明哲', '洪光賢'],
      members: ['龔福鳴', '鄒肇財', '游明哲', '洪光賢']
    }
  ],
  '0': [
    {
      teamName: '第一組',
      shift1Members: ['張振益', '林俊宏'],
      shift2Members: ['何忠憲', '趙正文'],
      members: ['張振益', '林俊宏', '何忠憲', '趙正文']
    },
    {
      teamName: '第二組',
      shift1Members: ['李應全', '徐棟樑'],
      shift2Members: ['羅文熙', '董國斌'],
      members: ['李應全', '徐棟樑', '羅文熙', '董國斌']
    }
  ]
};

// 宜蘭園區和氣二男眾標準規則物件
export const DEFAULT_HEQI2_CAMPUS_MALE_RULE = {
  id: 'rule_heqi2_campus_male',
  ruleName: '宜蘭園區男眾值班規則',
  heqiGroup: '和氣二',
  location: '宜蘭園區',
  shiftId: 'YL_M',
  shiftLabel: '男眾班(早晚班)',
  genderType: '男',
  quota: 4,
  ruleType: 'weekday_group_rotation', // 星期 × 整組輪替
  weekdayTeams: JSON.parse(JSON.stringify(DEFAULT_HEQI2_CAMPUS_MALE_TEAMS)),
  rotationPointers: {},
  enabled: true
};

// 東港聯絡處男眾班平日/假日輪值標準名單
export const DEFAULT_DONGGANG_MALE_WEEKDAY_MEMBERS = [
  '游天祥', '林茂祥', '林明村', '鄭文松', '石有杉', '陳振川', '林東建', '李長和',
  '吳福源', '陳榮忠', '吳順王', '陳茂春', '李世清', '吳金福', '楊志忠', '呂連通',
  '黃國材', '吳世明', '許國基', '林俊宏', '趙正文', '黃木村'
];

export const DEFAULT_DONGGANG_MALE_WEEKEND_MEMBERS = [
  '何忠憲', '黃文彬', '徐棟樑', '洪光賢', '林子民', '羅文熙', '龔福鳴', '張振益',
  '莊盧達', '黃志煌', '葉文熙', '薛登霖', '李自強', '莊漢僑'
];

// 東港聯絡處男眾班預設個人排班彈性限制（可於規則管理介面自由增刪修改）
export const DEFAULT_DONGGANG_MALE_MEMBER_CONSTRAINTS = {
  '莊漢僑': { mode: 'preferred', days: [0], skipBehavior: 'defer_payback', note: '排日為主', dateRanges: [] },
  '李自強': { mode: 'allowed', days: [6, 0], skipBehavior: 'defer_payback', note: '排六日', dateRanges: [] },
  '李長和': { mode: 'excluded', days: [2, 4, 6], skipBehavior: 'defer_payback', note: '勿排二四六', dateRanges: [] },
  '吳世明': { mode: 'excluded', days: [1, 2, 4, 6], skipBehavior: 'defer_payback', note: '勿排一二四六', dateRanges: [] },
  '薛登霖': { mode: 'allowed', days: [6, 0], skipBehavior: 'defer_payback', note: '排六日', dateRanges: [] },
  '李世清': { mode: 'allowed', days: [1], skipBehavior: 'defer_payback', note: '排週一', dateRanges: [] },
  '林子民': { mode: 'allowed', days: [1], skipBehavior: 'defer_payback', note: '排週一', dateRanges: [] }
};

export const DEFAULT_DONGGANG_MALE_RULE = {
  id: 'rule_donggang_male',
  ruleName: '東港聯絡處男眾值班規則',
  heqiGroup: '全區通用',
  location: '東港聯絡處',
  shiftId: 'DG_M',
  shiftLabel: '男眾班',
  genderType: '男',
  quota: 1,
  ruleType: 'weekday_weekend_sequential', // 平日/假日雙軌循序循環輪替
  weekdayMembers: [...DEFAULT_DONGGANG_MALE_WEEKDAY_MEMBERS],
  weekendMembers: [...DEFAULT_DONGGANG_MALE_WEEKEND_MEMBERS],
  memberConstraints: JSON.parse(JSON.stringify(DEFAULT_DONGGANG_MALE_MEMBER_CONSTRAINTS)),
  rotationPointers: {
    weekday: 0,
    weekend: 0
  },
  enabled: true
};

export const DEFAULT_DONGGANG_FEMALE_RULE = {
  id: 'rule_donggang_female',
  ruleName: '東港聯絡處女眾值班規則',
  heqiGroup: '全區通用',
  location: '東港聯絡處',
  shiftId: 'DG_F',
  shiftLabel: '女眾班',
  genderType: '女',
  quota: 2,
  ruleType: 'weekday_group_rotation', // 星期 × 整組循環輪替 (依組別人員數全員排班，不限人數上限)
  weekdayTeams: {
    '1': [{ teamName: '第一組', members: [] }],
    '2': [{ teamName: '第一組', members: [] }],
    '3': [{ teamName: '第一組', members: [] }],
    '4': [{ teamName: '第一組', members: [] }],
    '5': [{ teamName: '第一組', members: [] }],
    '6': [{ teamName: '第一組', members: [] }],
    '0': [{ teamName: '第一組', members: [] }]
  },
  rotationPointers: {},
  enabled: true
};

// 預設和氣週輪值設定（宜蘭園區）
export const DEFAULT_WEEK_ROTATION = {
  id: 'campus_week_rotation',
  location: '宜蘭園區',
  rotationOrder: ['和氣一', '和氣二', '和氣三', '和氣四'],
  // 基準週起始日（以 2027-01-04 週一為基準，當週為和氣一）
  baseStartDate: '2027-01-04',
  baseStartHeqi: '和氣一',
  weekStartDay: 1, // 1 = 週一開始, 0 = 週日開始
  enabled: true
};

export const useDutyRulesStore = defineStore('dutyRules', () => {
  const rules = ref([]);
  const weekRotation = ref({ ...DEFAULT_WEEK_ROTATION });
  const loading = ref(false);

  /**
   * 計算特定日期所在週與基準週相距的週數
   * @param {string} dateStr 'YYYY-MM-DD'
   * @param {object} rotationConfig
   * @returns {number}
   */
  function getWeekDiff(dateStr, rotationConfig = weekRotation.value) {
    return calcWeekDiff(dateStr, rotationConfig);
  }

  /**
   * 計算特定日期在週輪值下歸屬的和氣
   * @param {string} dateStr 'YYYY-MM-DD'
   * @param {object} rotationConfig
   * @returns {string} 和氣名稱，例如 '和氣二'
   */
  function getHeqiForDate(dateStr, rotationConfig = weekRotation.value) {
    return calcHeqiForDate(dateStr, rotationConfig);
  }

  /**
   * 計算特定和氣在該日期是第幾次輪值週 (0-indexed：0=第1組, 1=第2組...)
   * @param {string} dateStr 'YYYY-MM-DD'
   * @param {string} heqiName '和氣二'
   * @param {object} rotationConfig
   * @returns {number}
   */
  function getHeqiRoundIndex(dateStr, heqiName = '和氣二', rotationConfig = weekRotation.value) {
    return calcHeqiRoundIndex(dateStr, heqiName, rotationConfig);
  }

  /**
   * 載入排班規則清單（若未指定 location 則載入所有道場與和氣之規則）
   */
  async function fetchRules(location = null) {
    loading.value = true;
    try {
      const docs = await getCollectionDocs('dutySchedulingRules');
      let all = [...docs];

      // 若和氣二宜蘭女眾規則尚未存在，以預設規則呈現
      const hasCampusFemale = all.some(r => r.id === 'rule_heqi2_campus_female' || (r.location === '宜蘭園區' && r.genderType === '女'));
      if (!hasCampusFemale) {
        all.push({ ...DEFAULT_HEQI2_CAMPUS_FEMALE_RULE });
      }

      // 若和氣二宜蘭男眾規則尚未存在，以預設規則呈現 (全新新增 ✨)
      const hasCampusMale = all.some(r => r.id === 'rule_heqi2_campus_male' || (r.location === '宜蘭園區' && r.genderType === '男'));
      if (!hasCampusMale) {
        all.push({ ...DEFAULT_HEQI2_CAMPUS_MALE_RULE });
      }

      // 若東港聯絡處男眾規則尚未存在，以預設規則呈現 (防重複：只要已存在 DG_M 或 rule_donggang_male 即不重複加入)
      const hasDonggangMale = all.some(r => r.id === 'rule_donggang_male' || r.shiftId === 'DG_M');
      if (!hasDonggangMale) {
        all.push({ ...DEFAULT_DONGGANG_MALE_RULE });
      }

      // 若東港聯絡處女眾規則尚未存在，以預設規則呈現
      const hasDonggangFemale = all.some(r => r.id === 'rule_donggang_female' || r.shiftId === 'DG_F');
      if (!hasDonggangFemale) {
        all.push({ ...DEFAULT_DONGGANG_FEMALE_RULE });
      }

      // 嚴格依 id / 業務鍵唯一性去重（防止任何歷史同 ID 殘留重複）
      const seenKeys = new Set();
      const deduplicated = [];
      for (const r of all) {
        const key = r.id || `${r.location}_${r.shiftId}_${r.heqiGroup}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          deduplicated.push(r);
        }
      }
      all = deduplicated;

      // 確保所有規則皆具備 memberConstraints 屬性；若東港男眾舊規則尚未初始化 memberConstraints，自動帶入預設範例設定
      // 確保宜蘭園區男眾規則之各組別正規化具備獨立兩小組 (shift1Members, shift2Members)
      all = all.map(r => {
        let ruleObj = { ...r };
        if (ruleObj.id === 'rule_donggang_male' && ruleObj.memberConstraints === undefined) {
          ruleObj.memberConstraints = JSON.parse(JSON.stringify(DEFAULT_DONGGANG_MALE_MEMBER_CONSTRAINTS));
        } else {
          ruleObj.memberConstraints = ruleObj.memberConstraints || {};
        }

        if ((ruleObj.id === 'rule_heqi2_campus_male' || (ruleObj.location === '宜蘭園區' && ruleObj.genderType === '男')) && ruleObj.weekdayTeams) {
          Object.values(ruleObj.weekdayTeams).forEach(teams => {
            if (Array.isArray(teams)) {
              teams.forEach(t => {
                if (!Array.isArray(t.shift1Members) || !Array.isArray(t.shift2Members)) {
                  const raw = Array.isArray(t.members) ? [...t.members] : [];
                  t.shift1Members = Array.isArray(t.shift1Members) ? t.shift1Members : raw.slice(0, 2);
                  t.shift2Members = Array.isArray(t.shift2Members) ? t.shift2Members : raw.slice(2);
                }
                t.members = [...(t.shift1Members || []), ...(t.shift2Members || [])];
              });
            }
          });
        }

        return ruleObj;
      });

      const filtered = location ? all.filter(r => r.location === location) : all;
      rules.value = filtered;
      return filtered;
    } finally {
      loading.value = false;
    }
  }

  /**
   * 載入和氣週輪值設定
   */
  async function fetchWeekRotation(location = '宜蘭園區') {
    try {
      const doc = await getDocById('dutyWeekRotation', 'campus_week_rotation');
      if (doc) {
        weekRotation.value = { ...DEFAULT_WEEK_ROTATION, ...doc };
      } else {
        weekRotation.value = { ...DEFAULT_WEEK_ROTATION };
      }
      return weekRotation.value;
    } catch (err) {
      console.warn('載入和氣週輪值設定警告:', err);
      weekRotation.value = { ...DEFAULT_WEEK_ROTATION };
      return weekRotation.value;
    }
  }

  /**
   * 儲存特定規則
   */
  async function saveRule(ruleData) {
    loading.value = true;
    try {
      const ruleId = ruleData.id || `rule_${Date.now()}`;
      const payload = {
        ...ruleData,
        id: ruleId,
        updatedAt: new Date().toISOString()
      };
      await setDocById('dutySchedulingRules', ruleId, payload);
      await fetchRules();
      return ruleId;
    } finally {
      loading.value = false;
    }
  }

  /**
   * 刪除特定規則
   */
  async function deleteRule(ruleId) {
    loading.value = true;
    try {
      await deleteDocById('dutySchedulingRules', ruleId);
      rules.value = rules.value.filter(r => r.id !== ruleId);
      return true;
    } finally {
      loading.value = false;
    }
  }

  /**
   * 儲存和氣週輪值設定
   */
  async function saveWeekRotation(rotationData) {
    loading.value = true;
    try {
      const payload = {
        ...weekRotation.value,
        ...rotationData,
        id: 'campus_week_rotation',
        updatedAt: new Date().toISOString()
      };
      await setDocById('dutyWeekRotation', 'campus_week_rotation', payload);
      weekRotation.value = payload;
      return payload;
    } finally {
      loading.value = false;
    }
  }

  /**
   * 核心自動排班產生演算法（支援宜蘭園區與東港聯絡處、支援跨月自訂區間）
   * @param {Object} options
   */
  function generateAutoSchedule(options = {}) {
    const {
      location = '宜蘭園區',
      ruleId = null,
      targetRule = null
    } = options;

    // 尋找目標規則：依據傳入 targetRule、ruleId、場地自選或自動配對
    let rule = targetRule;
    if (!rule && ruleId) {
      rule = rules.value.find(r => r.id === ruleId);
    }
    if (!rule) {
      if (location === '東港聯絡處') {
        rule = rules.value.find(r => r.location === '東港聯絡處' && r.enabled !== false) || DEFAULT_DONGGANG_MALE_RULE;
      } else {
        rule = rules.value.find(r => r.location === '宜蘭園區' && r.heqiGroup === '和氣二' && r.shiftId === 'YL_F' && r.enabled !== false) || DEFAULT_HEQI2_CAMPUS_FEMALE_RULE;
      }
    }
    if (!rule) {
      rule = DEFAULT_HEQI2_CAMPUS_FEMALE_RULE;
    }

    return runAutoScheduleEngine({
      ...options,
      location,
      rule,
      weekRotation: weekRotation.value,
      getShiftConfig: getStandardShiftConfig,
      getRuleQuotaFn: getRuleQuota
    });
  }

  /**
   * 將自動排班產生的席位清單批次儲存至 Firestore
   * @param {Array} slots
   * @param {Object} updatedPointers
   * @param {string} ruleId
   * @param {Array} deletedSlots
   */
  async function saveAutoScheduleToDb(slots = [], updatedPointers = null, ruleId = null, deletedSlots = []) {
    loading.value = true;
    try {
      const toDeleteMap = new Map();
      if (Array.isArray(deletedSlots)) {
        deletedSlots.forEach(d => {
          if (d && d.id) toDeleteMap.set(d.id, { id: d.id });
        });
      }

      // 針對本次排班涵蓋的所有 (location, dutyDate, shiftId)，自動掃描資料庫中大於本次 quota 的舊殘留席位並一併清除
      if (Array.isArray(slots) && slots.length > 0) {
        const shiftQuotaMap = new Map();
        const generatedIdSet = new Set();
        const touchedLocations = new Set();

        slots.forEach(s => {
          if (!s || !s.location || !s.dutyDate || !s.shiftId) return;
          if (s.id) generatedIdSet.add(s.id);
          touchedLocations.add(s.location);
          const key = `${s.location}__${s.dutyDate}__${s.shiftId}`;
          const q = typeof s.quota === 'number' ? s.quota : (s.slotIndex || 1);
          const prevMax = shiftQuotaMap.get(key) || 0;
          if (q > prevMax) shiftQuotaMap.set(key, q);
        });

        for (const loc of touchedLocations) {
          const existingDocs = await getCollectionDocs('dutyShifts', [
            where('location', '==', loc)
          ]);
          existingDocs.forEach(doc => {
            if (!doc || !doc.id || !doc.dutyDate || !doc.shiftId) return;
            const key = `${loc}__${doc.dutyDate}__${doc.shiftId}`;
            if (!shiftQuotaMap.has(key)) return;
            const maxQuota = shiftQuotaMap.get(key);
            if ((doc.slotIndex || 1) > maxQuota && !generatedIdSet.has(doc.id)) {
              toDeleteMap.set(doc.id, { id: doc.id });
            }
          });
        }

        await batchWriteItems('dutyShifts', slots, 'set');
      }

      const finalDeletedSlots = Array.from(toDeleteMap.values());
      if (finalDeletedSlots.length > 0) {
        await batchWriteItems('dutyShifts', finalDeletedSlots, 'delete');
      }

      if (updatedPointers && Object.keys(updatedPointers).length > 0 && ruleId) {
        const found = rules.value.find(r => r.id === ruleId);
        if (found) {
          found.rotationPointers = { ...(found.rotationPointers || {}), ...updatedPointers };
          await setDocById('dutySchedulingRules', ruleId, found);
        }
      }
      return true;
    } finally {
      loading.value = false;
    }
  }

  return {
    rules,
    weekRotation,
    loading,
    getWeekDiff,
    getHeqiForDate,
    getHeqiRoundIndex,
    fetchRules,
    fetchWeekRotation,
    saveRule,
    deleteRule,
    saveWeekRotation,
    generateAutoSchedule,
    saveAutoScheduleToDb
  };
});
