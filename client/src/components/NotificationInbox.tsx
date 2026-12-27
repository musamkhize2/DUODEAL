import { useEffect, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { formatDateLabel } from "@/lib/formatting";

type Props = {
  authenticated: boolean;
  onOpenGroup: () => void;
  onSignIn: () => void;
};

export function NotificationInbox({ authenticated, onOpenGroup, onSignIn }: Props) {
  const [open, setOpen] = useState(false);
  const utils = trpc.useUtils();
  const notifications = trpc.deal.notifications.mine.useQuery(undefined, { enabled: authenticated });
  const markRead = trpc.deal.notifications.markRead.useMutation({
    onSuccess: () => { void utils.deal.notifications.mine.invalidate(); },
    onError: error => toast.error(error.message),
  });

  useEffect(() => {
    if (!authenticated) {
      setOpen(false);
      utils.deal.notifications.mine.setData(undefined, undefined);
    }
  }, [authenticated, utils]);

  const unreadCount = notifications.data?.reduce((count, item) => count + (item.readAt ? 0 : 1), 0) ?? 0;
  const activate = (item: NonNullable<typeof notifications.data>[number]) => {
    if (!item.readAt) {
      markRead.mutate({ notificationId: item.id, idempotencyKey: `notification-read-${item.id}` });
    }
    setOpen(false);
    onOpenGroup();
  };

  return <div className="notification-wrap">
    <button
      className="icon-button notification-button"
      type="button"
      aria-label={authenticated ? `Notifications${unreadCount ? `, ${unreadCount} unread` : ""}` : "Sign in to view notifications"}
      aria-expanded={authenticated && open}
      aria-controls="notification-inbox"
      onClick={() => authenticated ? setOpen(value => !value) : onSignIn()}
    >
      <Bell size={18} />
      {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button>
    {authenticated && open && <section className="notification-panel" id="notification-inbox" aria-label="Notifications">
      <div className="notification-panel-head">
        <div><strong>Notifications</strong><small>In-app updates for your account</small></div>
        <button className="icon-button" type="button" aria-label="Close notifications" onClick={() => setOpen(false)}><X size={16} /></button>
      </div>
      {notifications.isLoading ? <p className="notification-empty">Loading notifications…</p>
        : notifications.isError ? <p className="notification-empty">Notifications are temporarily unavailable.</p>
        : notifications.data?.length ? <div className="notification-list">
          {notifications.data.map(item => <button
            className={`notification-item${item.readAt ? " is-read" : ""}`}
            type="button"
            key={item.id}
            onClick={() => activate(item)}
          >
            <span className="notification-status" aria-hidden="true">{item.readAt ? <Check size={13} /> : <i />}</span>
            <span className="notification-copy"><strong>{item.title}</strong><small>{item.body}</small><time>{formatDateLabel(item.createdAt)}</time></span>
          </button>)}
        </div> : <p className="notification-empty">No notifications yet. Updates about your qualifying GroupBuys will appear here.</p>}
      <p className="notification-disclosure">In-app delivery only. No payment or fulfilment is implied.</p>
    </section>}
  </div>;
}
