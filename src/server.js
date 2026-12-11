/**
 * T1+T5 照顧紀錄與交班助理 HTTP 伺服器與排程進入點
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendGroupMessage,
  getMessagesByDate,
  getTodayDateStr,
  saveDraftReport,
  loadDraftReport,
  exportReportToExcel,
  EXPORT_DIR
} from './store.js';
import { generateT1T5Report } from './aiProcessor.js';
import { startDailyScheduler } from './scheduler.js';
import { handleLineWebhook } from './adapters/lineWebhook.js';
import { pollDiscordMessages } from './adapters/discordPoller.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT || 3080);
const DAILY_REPORT_TIME = process.env.DAILY_REPORT_TIME || '17:00';

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export async function runDailyPipeline(dateStr = getTodayDateStr()) {
  if (process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_CHANNEL_ID) {
    try {
      await pollDiscordMessages();
    } catch (err) {
      console.warn('[Discord Sync] 排程前同步失敗，改用已接收訊息：', err.message);
    }
  }
  const messages = getMessagesByDate(dateStr);
  const report = await generateT1T5Report(dateStr, messages);
  const reportPath = saveDraftReport(report);
  const { filename, exportPath } = exportReportToExcel(report);
  return { report, reportPath, filename, exportPath };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    // 1. 首頁：人工審閱核稿面板
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // 2. LINE Messaging API Webhook
    if (req.method === 'POST' && url.pathname === '/webhook/line') {
      const rawBody = await readBody(req);
      const signature = req.headers['x-line-signature'] || '';
      const result = await handleLineWebhook(rawBody, signature);
      return sendJson(res, result.status, result);
    }

    // 3. 接收群組訊息（手動模擬 / Discord Relay）
    if (req.method === 'POST' && url.pathname === '/api/messages') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (!body.text) return sendJson(res, 400, { error: 'text 不可為空' });
      const record = appendGroupMessage({
        source: body.source || 'Discord',
        sender: body.sender || 'Staff_A',
        text: body.text,
        dateStr: body.dateStr,
        timeStr: body.timeStr
      });
      return sendJson(res, 201, { ok: true, record });
    }

    // 4. 取得當日去識別化訊息與最新草稿報表
    if (req.method === 'GET' && url.pathname === '/api/today') {
      const dateStr = url.searchParams.get('date') || getTodayDateStr();
      const messages = getMessagesByDate(dateStr);
      const report = loadDraftReport(dateStr);
      return sendJson(res, 200, { date: dateStr, messages, report });
    }

    // 5. 觸發 T1+T5 彙整並匯出 Excel (.xlsx)
    if (req.method === 'POST' && url.pathname === '/api/generate-report') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const dateStr = body.dateStr || getTodayDateStr();
      const result = await runDailyPipeline(dateStr);
      return sendJson(res, 200, {
        ok: true,
        date: dateStr,
        filename: result.filename,
        exportPath: result.exportPath,
        report: result.report
      });
    }

    // 6. 人工確認核稿（Human-in-the-Loop）
    if (req.method === 'POST' && url.pathname === '/api/review') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const dateStr = body.dateStr || getTodayDateStr();
      const report = loadDraftReport(dateStr);
      if (!report) return sendJson(res, 404, { error: '尚無該日草稿報表' });

      const item = report.items.find((i) => i.id === body.itemId);
      if (!item) return sendJson(res, 404, { error: '找不到指定紀錄項目' });

      if (body.careLogDraft !== undefined) item.careLogDraft = body.careLogDraft;
      if (body.nursingNoteDraft !== undefined) item.nursingNoteDraft = body.nursingNoteDraft;
      if (body.shiftHandoverDraft !== undefined) item.shiftHandoverDraft = body.shiftHandoverDraft;
      if (body.familyMessageDraft !== undefined) item.familyMessageDraft = body.familyMessageDraft;
      item.reviewStatus = body.approved ? 'APPROVED（已人工確認）' : 'DRAFT（待人工審閱）';
      item.reviewer = body.reviewer || '護理師/社工';
      item.reviewedAt = new Date().toISOString();

      saveDraftReport(report);
      const { filename, exportPath } = exportReportToExcel(report);
      return sendJson(res, 200, { ok: true, item, filename, exportPath });
    }

    // 7. 下載匯出的 Excel (.xlsx) 報表
    if (req.method === 'GET' && url.pathname.startsWith('/api/exports/')) {
      const filename = decodeURIComponent(url.pathname.replace('/api/exports/', ''));
      const safeName = path.basename(filename);
      const filePath = path.join(EXPORT_DIR, safeName);
      if (!fs.existsSync(filePath)) return sendJson(res, 404, { error: '檔案不存在' });
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // 8. 手動同步 Discord 頻道
    if (req.method === 'POST' && url.pathname === '/api/discord/sync') {
      const result = await pollDiscordMessages();
      return sendJson(res, 200, result);
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    console.error('[Server Error]', err);
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`T1+T5 照顧紀錄與交班助理系統已啟動`);
  console.log(`人工審閱面板：http://localhost:${PORT}`);
  console.log(`每日定時彙整：${DAILY_REPORT_TIME}`);
  console.log(`Excel 匯出目錄：${EXPORT_DIR}`);
  console.log(`==================================================`);
});

startDailyScheduler(DAILY_REPORT_TIME, async (today) => {
  const res = await runDailyPipeline(today);
  console.log(`[Scheduler] 已產出 ${res.exportPath}`);
});
