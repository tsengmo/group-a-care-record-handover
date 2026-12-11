/**
 * T1 + T5 AI 草擬引擎
 * - 支援 Gemini API（設定 GEMINI_API_KEY 時啟用）與離線規則模板雙模式
 * - 遵循規範書：非診斷原則、AI 草擬/人工確認、去識別化輸入
 */

export const AI_DRAFT_DISCLAIMER =
  '本內容為 AI 草擬稿，須由專業照服員/護理師/社工審閱確認後方可入檔。';

/**
 * 將單則去識別化訊息分類並產出 T1 三方草稿
 * @param {object} msg 已去識別化的訊息物件
 */
export function classifyAndDraftT1Local(msg) {
  const text = msg.anonymizedText || '';
  const caseLabel =
    msg.detectedCases && msg.detectedCases.length > 0
      ? msg.detectedCases.join('、')
      : msg.needsCaseClarification
        ? '[待確認個案代號]'
        : '全體／行政';

  // 1. 判斷訊息類別
  const isAttendance = /(睡過頭|遲到|請假|代班|調班|休假)/.test(text);
  const isUrgent = /(吐了|嘔吐|跌倒|低血糖|發燒|受傷|血壓高|送醫|意識)/.test(text);
  const isFamilyNote = /(家屬|女兒|兒子|太太|先生|交代|來電|詢問|清淡)/.test(text);
  const isRoutineCare = /(喝水|飲水|cc|ml|如廁|上廁所|用餐|午睡|復能|穩定)/.test(text);

  if (isAttendance) {
    return {
      category: '人員出勤與行政提醒',
      severity: '行政異動',
      caseId: 'N/A（人員行政）',
      careLogDraft: '（行政出勤異動，不寫入長輩照顧日誌）',
      nursingNoteDraft: '（無須寫入護理紀錄，請確認當班照護人力調度）',
      shiftHandoverDraft: `[人員異動] ${text}；請主管與接班人員確認當班人力支援狀況。`,
      familyMessageDraft: '',
      needsFollowUp: true,
      followUpAction: '確認代班人力與補簽到流程'
    };
  }

  if (isUrgent) {
    const symptomHint = /吐/.test(text)
      ? '出現嘔吐情形'
      : /跌倒/.test(text)
        ? '發生跌倒風險事件'
        : '出現突發身體不適';

    return {
      category: '突發照顧事件',
      severity: '高（須優先追蹤）',
      caseId: caseLabel,
      careLogDraft: `${msg.timeStr} ${caseLabel} ${symptomHint}（原始回報：${text}），已立即協助清潔與安撫，持續觀察精神與進食情形。`,
      nursingNoteDraft: `${msg.timeStr} ${caseLabel} ${symptomHint}。建議量測並複檢生命徵象（體溫、血壓、脈搏），觀察後續飲水與進食耐受度；若持續異常應依機構緊急流程通報護理師與家屬。`,
      shiftHandoverDraft: `[高優先追蹤] ${caseLabel} 於 ${msg.timeStr} ${symptomHint}，請下一班/護理師密切追蹤生命徵象與後續狀況（請核對實際個案代號）。`,
      familyMessageDraft: `您好，今日 ${msg.timeStr} 機構同仁觀察到 ${caseLabel} 有${symptomHint}，現場已第一時間協助清潔安撫並持續觀察生命徵象。目前狀況由照護團隊密切留意中，後續若有進一步情形將隨時向您聯繫說明。`,
      needsFollowUp: true,
      followUpAction: '核對個案代號、複測生命徵象、由護理師/社工確認後決定是否通知家屬'
    };
  }

  if (isFamilyNote) {
    return {
      category: '家屬交代與聯繫',
      severity: '一般追蹤',
      caseId: caseLabel,
      careLogDraft: `${msg.timeStr} 記錄家屬交代事項（${caseLabel}）：${text}。`,
      nursingNoteDraft: `${caseLabel} 家屬聯繫備註：${text}，已轉知供餐與照護團隊配合。`,
      shiftHandoverDraft: `[家屬交代] ${caseLabel}：${text}，請各時段照服員與備餐人員配合留意。`,
      familyMessageDraft: `您好，機構已收到您針對 ${caseLabel} 的交代事項（${text}），已轉知照護團隊於今日服務中配合留意，請您放心。`,
      needsFollowUp: true,
      followUpAction: '確認跨班人員皆已知悉家屬交代事項'
    };
  }

  if (isRoutineCare) {
    return {
      category: '日常照顧紀錄（T1）',
      severity: '正常',
      caseId: caseLabel,
      careLogDraft: `${msg.timeStr} ${caseLabel} 日常照顧紀錄：${text}。`,
      nursingNoteDraft: `${caseLabel} 日間精神與基本生理功能穩定（${text}），維持常規照護。`,
      shiftHandoverDraft: `${caseLabel}：日間狀況穩定（${text}），無特殊異常。`,
      familyMessageDraft: `您好，今日 ${caseLabel} 在機構參與活動與日常作息穩定（${text}），特此向您報平安。`,
      needsFollowUp: false,
      followUpAction: ''
    };
  }

  return {
    category: '一般群組訊息',
    severity: '低',
    caseId: caseLabel,
    careLogDraft: `${msg.timeStr} 群組備註：${text}`,
    nursingNoteDraft: '（一般溝通訊息，無須入護理紀錄）',
    shiftHandoverDraft: `[備註] ${text}`,
    familyMessageDraft: '',
    needsFollowUp: false,
    followUpAction: ''
  };
}

/**
 * 彙整當日所有紀錄，產出 T5 SBAR 結構化交班摘要
 */
export function buildSbarSummaryLocal(dateStr, draftedItems) {
  const urgentItems = draftedItems.filter((d) => d.category === '突發照顧事件');
  const attendanceItems = draftedItems.filter((d) => d.category === '人員出勤與行政提醒');
  const familyItems = draftedItems.filter((d) => d.category === '家屬交代與聯繫');
  const routineItems = draftedItems.filter((d) => d.category === '日常照顧紀錄（T1）');

  const situationParts = [];
  if (urgentItems.length > 0) {
    situationParts.push(
      `今日（${dateStr}）共發生 ${urgentItems.length} 件突發照顧事件：${urgentItems
        .map((i) => `${i.caseId}（${i.anonymizedText}）`)
        .join('；')}。`
    );
  } else {
    situationParts.push(`今日（${dateStr}）機構長輩整體狀況穩定，無突發照顧事件。`);
  }
  if (attendanceItems.length > 0) {
    situationParts.push(
      `另有人員出勤異動 ${attendanceItems.length} 筆：${attendanceItems
        .map((i) => i.anonymizedText)
        .join('；')}。`
    );
  }

  const backgroundParts = [
    `當日群組共收斂 ${draftedItems.length} 則有效工作訊息（日常照顧 ${routineItems.length} 筆、家屬交代 ${familyItems.length} 筆、突發事件 ${urgentItems.length} 筆、出勤異動 ${attendanceItems.length} 筆）。`
  ];
  if (familyItems.length > 0) {
    backgroundParts.push(
      `家屬特別交代：${familyItems.map((i) => `${i.caseId} - ${i.anonymizedText}`).join('；')}。`
    );
  }

  const assessmentParts = [];
  if (urgentItems.length > 0) {
    assessmentParts.push(
      `突發事件個案（${urgentItems.map((i) => i.caseId).join('、')}）須列為交班最高優先觀察對象，並確認是否有未標記個案代號之情形（註：系統僅提供趨勢與觀察提醒，不作醫療診斷）。`
    );
  } else {
    assessmentParts.push('多數個案飲食、如廁與精神狀況維持平日基準，僅須依差異式紀錄補充個別變動。');
  }

  const recommendations = [];
  urgentItems.forEach((i) => {
    recommendations.push(`[追蹤] ${i.caseId}：${i.followUpAction}。`);
  });
  attendanceItems.forEach((i) => {
    recommendations.push(`[行政] ${i.anonymizedText}：${i.followUpAction}。`);
  });
  familyItems.forEach((i) => {
    recommendations.push(`[家屬] ${i.caseId}：${i.followUpAction}。`);
  });
  if (recommendations.length === 0) {
    recommendations.push('維持常規照護與交班核對流程。');
  }

  return {
    date: dateStr,
    situation: situationParts.join(' '),
    background: backgroundParts.join(' '),
    assessment: assessmentParts.join(' '),
    recommendation: recommendations.join('\n'),
    disclaimer: AI_DRAFT_DISCLAIMER
  };
}

/**
 * 若有設定 GEMINI_API_KEY，呼叫 Gemini API 增強 SBAR 摘要潤飾（僅傳送去識別化資料）
 */
async function enhanceSbarWithGemini(dateStr, draftedItems, localSbar) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { sbar: localSbar, mode: 'local-rule-engine' };

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const anonymizedDigest = draftedItems.map((d) => ({
    time: d.timeStr,
    category: d.category,
    caseId: d.caseId,
    text: d.anonymizedText
  }));

  const prompt = [
    '你是一位台灣長照機構的專業照顧紀錄與交班助理。',
    '請根據以下「已去識別化」的當日群組紀錄，產出標準 SBAR 交班摘要 JSON。',
    '嚴格規則：',
    '1. 不可編造未出現的照顧行為或數據。',
    '2. 嚴禁產出醫療診斷或用藥建議，僅可提出生命徵象複測與觀察建議。',
    '3. 保留個案代號（如 Case_A01 或 [待確認個案代號]）。',
    '4. 輸出純 JSON，欄位為：situation, background, assessment, recommendation（皆為繁體中文字串）。',
    `日期：${dateStr}`,
    `紀錄清單：${JSON.stringify(anonymizedDigest)}`
  ].join('\n');

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) throw new Error('Empty Gemini response');
    const parsed = JSON.parse(rawJson);
    return {
      sbar: {
        date: dateStr,
        situation: parsed.situation || localSbar.situation,
        background: parsed.background || localSbar.background,
        assessment: parsed.assessment || localSbar.assessment,
        recommendation: Array.isArray(parsed.recommendation)
          ? parsed.recommendation.join('\n')
          : parsed.recommendation || localSbar.recommendation,
        disclaimer: AI_DRAFT_DISCLAIMER
      },
      mode: `gemini:${model}`
    };
  } catch (err) {
    console.warn('[AI] Gemini 呼叫失敗，自動降級為離線模板引擎：', err.message);
    return { sbar: localSbar, mode: 'local-fallback' };
  }
}

/**
 * 執行 T1+T5 完整草擬流程
 */
export async function generateT1T5Report(dateStr, rawMessages) {
  const draftedItems = rawMessages.map((msg) => {
    const t1 = classifyAndDraftT1Local(msg);
    return {
      id: msg.id,
      source: msg.source,
      timeStr: msg.timeStr,
      anonymizedSender: msg.anonymizedSender,
      anonymizedText: msg.anonymizedText,
      needsCaseClarification: msg.needsCaseClarification,
      reviewStatus: 'DRAFT（待人工審閱）',
      reviewer: '',
      ...t1
    };
  });

  const localSbar = buildSbarSummaryLocal(dateStr, draftedItems);
  const { sbar, mode } = await enhanceSbarWithGemini(dateStr, draftedItems, localSbar);

  return {
    date: dateStr,
    generatedAt: new Date().toISOString(),
    aiMode: mode,
    disclaimer: AI_DRAFT_DISCLAIMER,
    items: draftedItems,
    sbar
  };
}
