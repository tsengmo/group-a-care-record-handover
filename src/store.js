/**
 * 本機資料儲存與 Excel 報表匯出管理
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anonymizeMessage } from './anonymizer.js';
import { buildXlsxBuffer } from './xlsxWriter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const MSG_DIR = path.join(DATA_DIR, 'messages');
const REPORT_DIR = path.join(DATA_DIR, 'reports');
export const EXPORT_DIR = process.env.EXPORT_DIR
  ? path.resolve(ROOT_DIR, process.env.EXPORT_DIR)
  : path.join(DATA_DIR, 'exports');

for (const dir of [MSG_DIR, REPORT_DIR, EXPORT_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export function getTodayDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTimeStr(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * 寫入一則群組訊息（自動去識別化）
 */
export function appendGroupMessage({ source = 'manual', sender = 'Staff', text, dateStr, timeStr }) {
  const targetDate = dateStr || getTodayDateStr();
  const targetTime = timeStr || getTimeStr();
  const filePath = path.join(MSG_DIR, `${targetDate}.json`);

  const existing = fs.existsSync(filePath)
    ? JSON.parse(fs.readFileSync(filePath, 'utf8'))
    : [];

  const anon = anonymizeMessage(text, sender);
  const record = {
    id: `msg_${Date.now()}_${existing.length + 1}`,
    dateStr: targetDate,
    timeStr: targetTime,
    source,
    anonymizedSender: anon.anonymizedSender,
    anonymizedText: anon.anonymizedText,
    detectedCases: anon.detectedCases,
    needsCaseClarification: anon.needsCaseClarification,
    anonymizeFlags: anon.flags
  };

  existing.push(record);
  fs.writeFileSync(filePath, JSON.stringify(existing, null, 2), 'utf8');
  return record;
}

export function getMessagesByDate(dateStr = getTodayDateStr()) {
  const filePath = path.join(MSG_DIR, `${dateStr}.json`);
  if (!fs.existsSync(filePath)) return [];
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function saveDraftReport(report) {
  const filePath = path.join(REPORT_DIR, `${report.date}_report.json`);
  fs.writeFileSync(filePath, JSON.stringify(report, null, 2), 'utf8');
  return filePath;
}

export function loadDraftReport(dateStr = getTodayDateStr()) {
  const filePath = path.join(REPORT_DIR, `${dateStr}_report.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/**
 * 將 T1+T5 報表匯出為多工作表 Excel (.xlsx)
 */
export function exportReportToExcel(report) {
  const rawRows = [
    ['訊息編號', '時間', '來源平台', '發送者代號', '去識別化內容', '分類', '待核對代號'],
    ...report.items.map((i) => [
      i.id,
      i.timeStr,
      i.source,
      i.anonymizedSender,
      i.anonymizedText,
      i.category,
      i.needsCaseClarification ? '是（請人工補填代號）' : '否'
    ])
  ];

  const t1Rows = [
    ['時間', '個案代號', '事件分類', 'T1_照顧日誌草稿', 'T1_護理紀錄草稿', 'T1_交班事項草稿', '審閱狀態', '審閱人'],
    ...report.items
      .filter((i) => i.category !== '人員出勤與行政提醒')
      .map((i) => [
        i.timeStr,
        i.caseId,
        i.category,
        i.careLogDraft,
        i.nursingNoteDraft,
        i.shiftHandoverDraft,
        i.reviewStatus,
        i.reviewer || ''
      ]),
    ['', '', '聲明', report.disclaimer, '', '', '', '']
  ];

  const sbarRows = [
    ['SBAR 區塊', 'AI 交班摘要草稿', '聲明'],
    ['S - Situation（情境）', report.sbar.situation, report.disclaimer],
    ['B - Background（背景）', report.sbar.background, ''],
    ['A - Assessment（評估）', report.sbar.assessment, ''],
    ['R - Recommendation（建議與追蹤）', report.sbar.recommendation, '']
  ];

  const familyRows = [
    ['時間', '個案代號', '事件分類', 'T5_家屬訊息草稿（須審閱後方可發送）', '審閱狀態', '審閱人'],
    ...report.items
      .filter((i) => i.familyMessageDraft)
      .map((i) => [
        i.timeStr,
        i.caseId,
        i.category,
        i.familyMessageDraft,
        i.reviewStatus,
        i.reviewer || ''
      ])
  ];

  const attendanceRows = [
    ['時間', '發送者代號', '人員出勤與行政異動內容', '建議處置', '審閱狀態'],
    ...report.items
      .filter((i) => i.category === '人員出勤與行政提醒')
      .map((i) => [
        i.timeStr,
        i.anonymizedSender,
        i.anonymizedText,
        i.followUpAction,
        i.reviewStatus
      ])
  ];

  const buffer = buildXlsxBuffer([
    { name: '群組原始訊息(去識別化)', rows: rawRows },
    { name: 'T1_照顧日誌與護理草稿', rows: t1Rows },
    { name: 'T5_SBAR交班摘要', rows: sbarRows },
    { name: 'T5_家屬訊息草稿', rows: familyRows },
    { name: '人員出勤與行政提醒', rows: attendanceRows }
  ]);

  const filename = `${report.date}_照顧紀錄與SBAR交班報表.xlsx`;
  const exportPath = path.join(EXPORT_DIR, filename);
  fs.writeFileSync(exportPath, buffer);
  return { filename, exportPath };
}
