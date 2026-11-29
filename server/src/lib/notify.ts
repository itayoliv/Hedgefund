import { telegramCredentials } from "../env.js";

/**
 * Sends the one-time confirmation code to you, out of band.
 *
 * The code must never be returned to the model: that is the whole point of the
 * gate. Only the person reading Telegram can approve an order.
 */
export async function sendToOwner(text: string): Promise<void> {
  const { botToken, chatId } = telegramCredentials();
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_notification: false }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Telegram delivery failed (${response.status}): ${body.slice(0, 300)}`);
  }
}
