/**
 * P3(d): the notification created for the other swap participant when a
 * chat message is posted. Chat is REST polling, so without this the
 * recipient had no flag that a message arrived.
 *
 * The notification type is a plain string in the Prisma schema
 * (Notification.type is String, not an enum), so "CHAT_MESSAGE" needs no
 * migration. The notifications page routes it to the swap and shows a
 * "💬" icon; the unread dot and the header badge already light up for
 * any unread notification.
 */

export const CHAT_MESSAGE_PREVIEW_LENGTH = 100;

export interface ChatNotificationSwap {
  id: string;
  buyerId: string;
  cookId: string;
  dishId: string;
}

export interface ChatNotificationSender {
  id: string;
  name: string;
}

/**
 * Build the `prisma.notification.create` payload for a chat message.
 * The recipient is always the other participant — never the sender.
 * The message is previewed (first 100 characters, with an ellipsis when
 * truncated) so the notification body never carries the full text.
 */
export function buildChatMessageNotification(args: {
  swap: ChatNotificationSwap;
  sender: ChatNotificationSender;
  text: string;
}) {
  const { swap, sender, text } = args;
  const otherUserId = swap.buyerId === sender.id ? swap.cookId : swap.buyerId;
  const trimmed = text.trim();
  const preview =
    trimmed.length > CHAT_MESSAGE_PREVIEW_LENGTH
      ? trimmed.slice(0, CHAT_MESSAGE_PREVIEW_LENGTH) + "…"
      : trimmed;
  return {
    userId: otherUserId,
    type: "CHAT_MESSAGE",
    title: `New message from ${sender.name}`,
    body: `${sender.name}: ${preview}`,
    swapId: swap.id,
    data: { swapId: swap.id, dishId: swap.dishId },
  };
}
