/**
 * Shared mapping from Firebase popup sign-in failures to the message
 * shown on the login page, so every popup failure gets one clear,
 * actionable message instead of a raw Firebase error string.
 */

export const POPUP_BLOCKED_MESSAGE =
  "Pop-ups are blocked for this site. Allow pop-ups for this site and try again.";
export const POPUP_CLOSED_MESSAGE = "Sign-in was closed, try again.";
export const POPUP_CANCELLED_MESSAGE =
  "Another sign-in was already in progress. Please try again.";
export const ACCOUNT_EXISTS_MESSAGE =
  "An account already exists with a different sign-in method. Sign in with the provider you first used.";
export const SIGN_IN_FAILED_MESSAGE = "Sign in failed. Please try again.";

type FirebaseErrorLike = { code?: unknown; message?: unknown };

function errorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as FirebaseErrorLike).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

/** Returns the message to show for a signInWithPopup failure. */
export function getPopupSignInErrorMessage(error: unknown): string {
  switch (errorCode(error)) {
    case "auth/popup-blocked":
      return POPUP_BLOCKED_MESSAGE;
    case "auth/popup-closed-by-user":
      return POPUP_CLOSED_MESSAGE;
    case "auth/cancelled-popup-request":
      return POPUP_CANCELLED_MESSAGE;
    case "auth/account-exists-with-different-credential":
      return ACCOUNT_EXISTS_MESSAGE;
    default: {
      if (typeof error === "object" && error !== null && "message" in error) {
        const message = (error as FirebaseErrorLike).message;
        if (typeof message === "string" && message.trim().length > 0) {
          return message;
        }
      }
      return SIGN_IN_FAILED_MESSAGE;
    }
  }
}
