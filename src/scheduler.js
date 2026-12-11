/**
 * 每日定時排程器
 * 依據 DAILY_REPORT_TIME（預設 17:00）自動觸發當日群組訊息彙整與 Excel 匯出
 */
export function startDailyScheduler(targetTime = '17:00', onTrigger) {
  let lastTriggeredDate = '';

  const timer = setInterval(async () => {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    if (hhmm === targetTime && lastTriggeredDate !== today) {
      lastTriggeredDate = today;
      console.log(`[Scheduler] 到達每日排程時間 ${targetTime}，開始自動彙整 ${today} 照顧紀錄與交班報表...`);
      try {
        await onTrigger(today);
      } catch (err) {
        console.error('[Scheduler] 自動彙整失敗：', err);
      }
    }
  }, 20000);

  return () => clearInterval(timer);
}
