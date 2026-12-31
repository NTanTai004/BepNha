import webpush from "web-push";
import { all } from "./db.mjs";
import { isAllowedPushEndpoint, isVapidPublicKey } from "./security.mjs";
export async function generateReminders(db) {
  return db.tx(async (c) => {
    const result =
      await c.query(`INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,lot_id,push_state)
 SELECT m.user_id,l.space_id,CASE WHEN l.actual_expiry_on IS NOT NULL THEN 'expiry' ELSE 'reference_date' END,
 concat('lot:',l.id,':',coalesce(l.actual_expiry_on,l.reference_use_by_on),':',
   CASE WHEN l.actual_expiry_on<local_day(s.id) THEN 'expiry_expired'
     WHEN l.actual_expiry_on IS NOT NULL THEN 'expiry'
     WHEN l.reference_use_by_on<local_day(s.id) THEN 'reference_past' ELSE 'reference' END),
 CASE WHEN l.actual_expiry_on<local_day(s.id) THEN 'Thực phẩm đã hết hạn trên nhãn'
   WHEN l.actual_expiry_on IS NOT NULL THEN 'Thực phẩm gần hết hạn trên nhãn'
   WHEN l.reference_use_by_on<local_day(s.id) THEN 'Đã qua mốc bảo quản tham khảo'
   ELSE 'Mốc bảo quản tham khảo đến gần' END,
 f.name || CASE WHEN l.actual_expiry_on<local_day(s.id) THEN ' — mở kho để kiểm tra và xác nhận loại bỏ; không tự trừ kho.'
   WHEN l.actual_expiry_on IS NULL AND l.reference_use_by_on<local_day(s.id) THEN ' — kiểm tra tình trạng thực tế; mốc tham khảo không phải hạn trên nhãn.'
   ELSE ' — hãy kiểm tra nhãn và tình trạng thực tế.' END,
 l.id,CASE WHEN coalesce(p.push_enabled,false) THEN 'pending' ELSE 'not_requested' END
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
// Atomic claim: simultaneous workers must not both send the same push. An
// interrupted attempt may be retried after the lease expires; delivery is at-least-once.
export async function claimPushDelivery(db, notification, subscription) {
  return db.tx(async c => (await c.query(
    "UPDATE push_deliveries d SET attempt_count=d.attempt_count+1,last_attempt_at=now() FROM push_subscriptions s WHERE s.id=d.subscription_id AND s.enabled AND d.notification_id=$1 AND d.subscription_id=$2 AND d.status IN ('pending','failed') AND d.attempt_count<3 AND (d.last_attempt_at IS NULL OR d.last_attempt_at<now()-interval '5 minutes') AND may_deliver_notification(d.notification_id,d.subscription_id) AND EXISTS (SELECT 1 FROM notifications n LEFT JOIN inventory_lots l ON l.id=n.lot_id AND l.space_id=n.space_id WHERE n.id=d.notification_id AND (n.kind NOT IN ('expiry','reference_date') OR coalesce(l.remaining_qty,0)>0)) RETURNING d.attempt_count,s.endpoint,s.p256dh,s.auth_secret",
    [notification,subscription])).rows[0] ?? null);
}
/** Optional Web Push must not prevent the API or in-app reminder worker starting. */
export function configureVapid(config) {
  if (!config.vapidPublicKey && !config.vapidPrivateKey && !config.vapidSubject) return false;
  try {
    if (!isVapidPublicKey(config.vapidPublicKey)) throw Error("Invalid public key");
    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
    return true;
  } catch {
    console.warn("Web Push configuration invalid; only in-app notifications enabled.");
    return false;
  }
}
export function startWorker(db, config) {
  let running = false, stopped = false;
  const push = config.pushConfigured ?? configureVapid(config);
  async function run() {
    if (stopped || running) return;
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
            `SELECT d.notification_id,d.subscription_id FROM push_deliveries d JOIN push_subscriptions s ON s.id=d.subscription_id WHERE d.status IN ('pending','failed') AND d.attempt_count<3 AND (d.last_attempt_at IS NULL OR d.last_attempt_at<now()-interval '5 minutes') AND may_deliver_notification(d.notification_id,d.subscription_id) AND EXISTS (SELECT 1 FROM notifications n LEFT JOIN inventory_lots l ON l.id=n.lot_id AND l.space_id=n.space_id WHERE n.id=d.notification_id AND (n.kind NOT IN ('expiry','reference_date') OR coalesce(l.remaining_qty,0)>0)) LIMIT 20`,
          );
        });
        for (const j of jobs) {
          if (stopped) break;
          const claimed = await claimPushDelivery(db, j.notification_id, j.subscription_id);
          if (!claimed) continue;
          const attempt = claimed.attempt_count;
          // Recheck destination even if an older client inserted the subscription.
          if (!isAllowedPushEndpoint(claimed.endpoint)) {
            await db.tx(c => c.query("UPDATE push_deliveries SET status='suppressed' WHERE notification_id=$1 AND subscription_id=$2 AND attempt_count=$3", [j.notification_id,j.subscription_id,attempt]));
            continue;
          }
          let sent = false,
            disabled = false;
          try {
            await webpush.sendNotification(
              {
                endpoint: claimed.endpoint,
                keys: { p256dh: claimed.p256dh, auth: claimed.auth_secret },
              },
              JSON.stringify({
                title: "Bếp Nhà có thông báo mới",
                body: "Mở Bếp Nhà để xem thông tin.",
                url: "/",
              }),
              { TTL: 120, timeout: 15000 },
            );
            sent = true;
          } catch (e) {
            disabled = [404, 410].includes(e.statusCode);
          }
          await db.tx(async (c) => {
            await c.query(
              "UPDATE push_deliveries SET status=$3,sent_at=CASE WHEN $3='sent' THEN now() ELSE NULL END WHERE notification_id=$1 AND subscription_id=$2 AND attempt_count=$4",
              [
                j.notification_id,
                j.subscription_id,
                sent ? "sent" : disabled ? "suppressed" : "failed",
                attempt,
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
  const startup = setTimeout(run, 3000); startup.unref();
  return () => { stopped = true; clearInterval(timer); clearTimeout(startup); };
}
