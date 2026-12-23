import {
  ACCOUNT_EXISTS_MESSAGE,
  POPUP_BLOCKED_MESSAGE,
  POPUP_CANCELLED_MESSAGE,
  POPUP_CLOSED_MESSAGE,
  SIGN_IN_FAILED_MESSAGE,
  getPopupSignInErrorMessage,
} from "@/lib/auth-errors";

describe("getPopupSignInErrorMessage", () => {
  it("tells the user to allow pop-ups when the popup is blocked", () => {
    expect(
      getPopupSignInErrorMessage({
        code: "auth/popup-blocked",
        message: "Firebase: Error (auth/popup-blocked).",
      }),
    ).toBe(POPUP_BLOCKED_MESSAGE);
    expect(POPUP_BLOCKED_MESSAGE).toMatch(/allow pop-ups/i);
  });

  it("says the sign-in was closed when the user closes the popup", () => {
    expect(
      getPopupSignInErrorMessage({
        code: "auth/popup-closed-by-user",
        message: "Firebase: Error (auth/popup-closed-by-user).",
      }),
    ).toBe(POPUP_CLOSED_MESSAGE);
    expect(POPUP_CLOSED_MESSAGE).toBe("Sign-in was closed, try again.");
  });

  it("explains a cancelled popup request", () => {
    expect(
      getPopupSignInErrorMessage({
        code: "auth/cancelled-popup-request",
        message: "Firebase: Error (auth/cancelled-popup-request).",
      }),
    ).toBe(POPUP_CANCELLED_MESSAGE);
  });

  it("tells the user to sign in with the provider they first used", () => {
    expect(
      getPopupSignInErrorMessage({
        code: "auth/account-exists-with-different-credential",
        message:
          "Firebase: Error (auth/account-exists-with-different-credential).",
      }),
    ).toBe(ACCOUNT_EXISTS_MESSAGE);
    expect(ACCOUNT_EXISTS_MESSAGE).toMatch(/provider you first used/i);
  });

  it("falls back to the error message for unknown codes", () => {
    expect(
      getPopupSignInErrorMessage({
        code: "auth/network-request-failed",
        message: "A network error has occurred.",
      }),
    ).toBe("A network error has occurred.");
  });

  it("falls back to a generic message when there is nothing useful", () => {
    expect(getPopupSignInErrorMessage(undefined)).toBe(SIGN_IN_FAILED_MESSAGE);
    expect(getPopupSignInErrorMessage({})).toBe(SIGN_IN_FAILED_MESSAGE);
    expect(getPopupSignInErrorMessage(new Error(""))).toBe(
      SIGN_IN_FAILED_MESSAGE,
    );
  });
});
