import webpush from "web-push";
import { all } from "./db.mjs";
export async function generateReminders(db) {
  return db.tx(async (c) => {
    const result =
      await c.query(`INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,lot_id,push_state)
 SELECT m.user_id,l.space_id,CASE WHEN l.actual_expiry_on IS NOT NULL THEN 'expiry' ELSE 'reference_date' END,
 concat('lot:',l.id,':',coalesce(l.actual_expiry_on,l.reference_use_by_on),':',CASE WHEN l.actual_expiry_on IS NOT NULL THEN 'expiry' ELSE 'reference' END),
 CASE WHEN l.actual_expiry_on IS NOT NULL THEN 'Thực phẩm gần/đã hết hạn trên nhãn' ELSE 'Mốc bảo quản tham khảo đến gần' END,
 f.name || ' — hãy kiểm tra nhãn và tình trạng thực tế.',l.id,CASE WHEN coalesce(p.push_enabled,false) THEN 'pending' ELSE 'not_requested' END
 FROM inventory_lots l JOIN foods f ON f.id=l.food_id JOIN spaces s ON s.id=l.space_id JOIN space_members m ON m.space_id=l.space_id AND m.status='active'
 LEFT JOIN notification_preferences p ON p.user_id=m.user_id AND p.kind=CASE WHEN l.actual_expiry_on IS NOT NULL THEN 'expiry' ELSE 'reference_date' END
 WHERE l.remaining_qty>0 AND s.archived_at IS NULL AND coalesce(l.actual_expiry_on,l.reference_use_by_on) IS NOT NULL
 AND coalesce(l.actual_expiry_on,l.reference_use_by_on)<=local_day(s.id)+greatest(1,ceil(coalesce(p.lead_hours,72)/24.0)::int) AND (coalesce(p.in_app_enabled,true) OR coalesce(p.push_enabled,false)) ON CONFLICT(user_id,dedupe_key) DO NOTHING`);
    await c.query(`INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,push_state)
 SELECT m.user_id,ls.space_id,'low_stock',concat('low:',ls.space_id,':',ls.food_id,':',local_day(s.id)),'Lượng thực phẩm dưới ngưỡng',ls.food_name,CASE WHEN coalesce(p.push_enabled,false) THEN 'pending' ELSE 'not_requested' END
 FROM low_stock ls JOIN spaces s ON s.id=ls.space_id JOIN space_members m ON m.space_id=ls.space_id AND m.status='active' LEFT JOIN notification_preferences p ON p.user_id=m.user_id AND p.kind='low_stock'
 WHERE s.archived_at IS NULL AND (coalesce(p.in_app_enabled,true) OR coalesce(p.push_enabled,false)) ON CONFLICT(user_id,dedupe_key) DO NOTHING`);
    await c.query(`INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,meal_entry_id,push_state)
 SELECT m.user_id,e.space_id,'meal_reminder',concat('meal:',e.id,':',e.revision),'Món ăn theo thực đơn hôm nay',e.title_snapshot,e.id,CASE WHEN coalesce(p.push_enabled,false) THEN 'pending' ELSE 'not_requested' END
 FROM meal_entries e JOIN meal_plans pl ON pl.id=e.plan_id JOIN spaces s ON s.id=e.space_id JOIN space_members m ON m.space_id=e.space_id AND m.status='active' LEFT JOIN notification_preferences p ON p.user_id=m.user_id AND p.kind='meal_reminder'
 WHERE e.status='planned' AND pl.status='active' AND e.meal_on=local_day(s.id) AND s.archived_at IS NULL AND (coalesce(p.in_app_enabled,true) OR coalesce(p.push_enabled,false)) ON CONFLICT(user_id,dedupe_key) DO NOTHING`);
    return result.rowCount ?? 0;
  });
}
export async function enqueueChatNotification(db, space, room, message) {
  return db.tx((c) =>
    c.query(
      `INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,chat_room_id,chat_message_id,push_state)
 SELECT e.user_id,$1,'chat',concat('chat:',$3::text),'Tin nhắn gia đình mới','Mở nhóm gia đình để xem.',$2,$3,CASE WHEN e.push_allowed THEN 'pending' ELSE 'not_requested' END FROM eligible_chat_recipients($2,$3) e WHERE e.in_app_enabled OR e.push_allowed ON CONFLICT(user_id,dedupe_key) DO NOTHING`,
      [space, room, message],
    ),
  );
}
export function startWorker(db, config) {
  let running = false;
  const push = Boolean(
    config.vapidPublicKey && config.vapidPrivateKey && config.vapidSubject,
  );
  if (push)
    webpush.setVapidDetails(
      config.vapidSubject,
      config.vapidPublicKey,
      config.vapidPrivateKey,
    );
  async function run() {
    if (running) return;
    running = true;
    try {
      await generateReminders(db);
      if (push) {
        const jobs = await db.tx(async (c) => {
          await c.query(
            `INSERT INTO push_deliveries(notification_id,subscription_id,user_id) SELECT n.id,s.id,n.user_id FROM notifications n JOIN push_subscriptions s ON s.user_id=n.user_id AND s.enabled WHERE n.push_state='pending' ON CONFLICT(notification_id,subscription_id) DO NOTHING`,
          );
          return all(
            c,
            `SELECT d.notification_id,d.subscription_id,s.endpoint,s.p256dh,s.auth_secret FROM push_deliveries d JOIN push_subscriptions s ON s.id=d.subscription_id WHERE d.status IN ('pending','failed') AND d.attempt_count<3 AND (d.last_attempt_at IS NULL OR d.last_attempt_at<now()-interval '5 minutes') AND may_deliver_notification(d.notification_id,d.subscription_id) LIMIT 20`,
          );
        });
        for (const j of jobs) {
          const allowed = await db.tx(
            async (c) =>
              (
                await c.query(
                  "SELECT may_deliver_notification($1,$2) AS allowed",
                  [j.notification_id, j.subscription_id],
                )
              ).rows[0]?.allowed,
          );
          if (!allowed) continue;
          let sent = false,
            disabled = false;
          try {
            await webpush.sendNotification(
              {
                endpoint: j.endpoint,
                keys: { p256dh: j.p256dh, auth: j.auth_secret },
              },
              JSON.stringify({
                title: "Bếp Nhà có thông báo mới",
                body: "Mở Bếp Nhà để xem thông tin.",
                url: "/",
              }),
              { TTL: 120 },
            );
            sent = true;
          } catch (e) {
            disabled = [404, 410].includes(e.statusCode);
          }
          await db.tx(async (c) => {
            await c.query(
              "UPDATE push_deliveries SET status=$3,attempt_count=attempt_count+1,last_attempt_at=now(),sent_at=CASE WHEN $3='sent' THEN now() ELSE NULL END WHERE notification_id=$1 AND subscription_id=$2",
              [
                j.notification_id,
                j.subscription_id,
                sent ? "sent" : disabled ? "suppressed" : "failed",
              ],
            );
            if (disabled)
              await c.query(
                "UPDATE push_subscriptions SET enabled=false WHERE id=$1",
                [j.subscription_id],
              );
          });
        }
      }
    } catch (e) {
      console.warn("Notification worker unavailable:", e.code ?? e.name);
    } finally {
      running = false;
    }
  }
  const timer = setInterval(run, 60000);
  timer.unref();
  setTimeout(run, 3000).unref();
  return () => clearInterval(timer);
}
