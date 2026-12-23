import {
  buildChatMessageNotification,
  CHAT_MESSAGE_PREVIEW_LENGTH,
} from "@/lib/chat-notifications";

const swap = {
  id: "swap-1",
  buyerId: "buyer-1",
  cookId: "cook-1",
  dishId: "dish-1",
};

describe("buildChatMessageNotification", () => {
  it("notifies the cook when the buyer writes", () => {
    const notification = buildChatMessageNotification({
      swap,
      sender: { id: "buyer-1", name: "Waqas Ali Khan" },
      text: "Hi",
    });
    expect(notification.userId).toBe("cook-1");
    expect(notification.type).toBe("CHAT_MESSAGE");
    expect(notification.title).toBe("New message from Waqas Ali Khan");
    expect(notification.body).toBe("Waqas Ali Khan: Hi");
    expect(notification.swapId).toBe("swap-1");
    expect(notification.data).toEqual({ swapId: "swap-1", dishId: "dish-1" });
  });

  it("notifies the buyer when the cook writes", () => {
    const notification = buildChatMessageNotification({
      swap,
      sender: { id: "cook-1", name: "Wiki Bro" },
      text: "On my way",
    });
    expect(notification.userId).toBe("buyer-1");
    expect(notification.title).toBe("New message from Wiki Bro");
    expect(notification.body).toBe("Wiki Bro: On my way");
  });

  it("never notifies the sender", () => {
    const fromBuyer = buildChatMessageNotification({
      swap,
      sender: { id: "buyer-1", name: "Waqas Ali Khan" },
      text: "Hi",
    });
    expect(fromBuyer.userId).not.toBe("buyer-1");
    const fromCook = buildChatMessageNotification({
      swap,
      sender: { id: "cook-1", name: "Wiki Bro" },
      text: "Hi",
    });
    expect(fromCook.userId).not.toBe("cook-1");
  });

  it("truncates long messages to a 100-character preview", () => {
    const notification = buildChatMessageNotification({
      swap,
      sender: { id: "buyer-1", name: "Waqas Ali Khan" },
      text: "a".repeat(150),
    });
    expect(notification.body).toBe(`Waqas Ali Khan: ${"a".repeat(100)}…`);
    expect(notification.body.endsWith("…")).toBe(true);
  });

  it("keeps short messages whole and trims surrounding whitespace", () => {
    const notification = buildChatMessageNotification({
      swap,
      sender: { id: "buyer-1", name: "Waqas Ali Khan" },
      text: "  See you at 2  ",
    });
    expect(notification.body).toBe("Waqas Ali Khan: See you at 2");
  });

  it("does not add an ellipsis at exactly 100 characters", () => {
    const notification = buildChatMessageNotification({
      swap,
      sender: { id: "buyer-1", name: "Waqas Ali Khan" },
      text: "b".repeat(CHAT_MESSAGE_PREVIEW_LENGTH),
    });
    expect(notification.body).toBe(`Waqas Ali Khan: ${"b".repeat(100)}`);
  });
});
