/**
 * T1+T5 照顧紀錄與交班助理 — 一鍵模擬測試腳本
 * 模擬 Discord / LINE 群組當日對話（含「a今天睡過頭遲到兩小時」、「b照顧的哪位老人吐了」等情境），
 * 產出 T1 三方草稿、T5 SBAR 交班摘要與多工作表 Excel (.xlsx) 報表。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  appendGroupMessage,
  getMessagesByDate,
  getTodayDateStr,
  saveDraftReport,
  exportReportToExcel
} from '../src/store.js';
import { generateT1T5Report } from '../src/aiProcessor.js';

async function main() {
  const today = getTodayDateStr();

  // 若當日已有舊測試資料先清除，確保每次 demo 結果乾淨一致
  const msgFile = path.resolve(
    path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')),
    `../data/messages/${today}.json`
  );
  if (fs.existsSync(msgFile)) fs.unlinkSync(msgFile);

  const sampleMessages = [
    {
      source: 'LINE',
      sender: 'Staff_A',
      timeStr: '08:15',
      text: 'a今天睡過頭遲到兩小時，預計 10:00 到站支援'
    },
    {
      source: 'Discord',
      sender: 'Staff_B',
      timeStr: '10:30',
      text: 'Case_A01 上午喝水 250cc，有去上廁所一次，情緒穩定'
    },
    {
      source: 'LINE',
      sender: 'Staff_C',
      timeStr: '11:20',
      text: 'Case_B03 家屬來電交代今天午餐要吃清淡一點'
    },
    {
      source: 'Discord',
      sender: 'Staff_B',
      timeStr: '14:40',
      text: 'b照顧的哪位老人吐了，目前已先協助清潔休息'
    }
  ];

  console.log('1. 寫入並去識別化群組模擬訊息...');
  for (const m of sampleMessages) {
    const rec = appendGroupMessage({ ...m, dateStr: today });
    console.log(`   [${rec.source} ${rec.timeStr}] ${rec.anonymizedText}`);
  }

  console.log('\n2. 執行 T1+T5 AI 草擬與 SBAR 交班彙整...');
  const messages = getMessagesByDate(today);
  const report = await generateT1T5Report(today, messages);
  const reportPath = saveDraftReport(report);

  console.log('\n3. 匯出多工作表 Excel (.xlsx) 報表...');
  const { filename, exportPath } = exportReportToExcel(report);

  console.log('\n=== T5 SBAR 交班摘要預覽 ===');
  console.log(`S: ${report.sbar.situation}`);
  console.log(`B: ${report.sbar.background}`);
  console.log(`A: ${report.sbar.assessment}`);
  console.log(`R:\n${report.sbar.recommendation}`);
  console.log(`\n※ ${report.disclaimer}`);
  console.log(`\n✅ JSON 草稿已儲存：${reportPath}`);
  console.log(`✅ Excel 報表已匯出：${exportPath} (${filename})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
