// Rules for the contact form: input checks, send limits and the submit flow.
// This file has no imports, so `npm test` can load it without a build step.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const CONTACT_ERRORS = {
  email: "錯誤的寄件者email地址",
  message: "錯誤的留言內容",
  limited: "送出次數已達上限，請稍後再試，或直接寄 Email 聯絡",
  failed: "訊息沒有送出，請稍後再試，或直接寄 Email 聯絡",
};

// One address only: no spaces, line breaks, commas, semicolons, angle brackets
// or quotes. The value is used as the reply address of the mail.
const EMAIL_PATTERN = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]+$/;

export const isValidEmail = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 500 && EMAIL_PATTERN.test(value);

export const isValidMessage = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 5000;

// Reads a limit from an environment variable. Anything that is not a positive
// whole number gives the default.
export const readLimit = (value: string | undefined, fallback: number): number => {
  const limit = Number(value);
  return Number.isInteger(limit) && limit > 0 ? limit : fallback;
};

export type SendLimiter = { tryTake: (ip: string) => boolean };

// Keeps the sends of the last 24 hours in memory, oldest first. The list never
// holds more than `perDay` entries. A restart of the process clears it.
export const createSendLimiter = (
  limits: { perIpPerHour: number; perDay: number },
  now: () => number = Date.now
): SendLimiter => {
  const sends: { ip: string; at: number }[] = [];

  return {
    // Returns true and counts one send when both limits allow it.
    tryTake(ip) {
      const time = now();
      while (sends.length > 0 && sends[0].at <= time - DAY) {
        sends.shift();
      }
      if (sends.length >= limits.perDay) {
        return false;
      }
      const fromThisIp = sends.filter(
        (send) => send.ip === ip && send.at > time - HOUR
      ).length;
      if (fromThisIp >= limits.perIpPerHour) {
        return false;
      }
      sends.push({ ip, at: time });
      return true;
    },
  };
};

// The log gets the error name and status code only. Error messages are left
// out because they can repeat what the visitor typed.
const describeFailure = (error: unknown): string => {
  const details = typeof error === "object" && error !== null ? error : {};
  const name =
    "name" in details && typeof details.name === "string"
      ? details.name
      : "unknown";
  const status =
    "statusCode" in details && typeof details.statusCode === "number"
      ? details.statusCode
      : "none";
  return `name=${name} status=${status}`;
};

export const submitContact = async (
  input: { email: unknown; message: unknown; ip: string },
  deps: {
    limiter: SendLimiter;
    // Sends the mail. Resolves with `error` set when the mail service refuses.
    send: (email: string, message: string) => Promise<{ error?: unknown }>;
    logError?: (text: string) => void;
  }
): Promise<{ error?: string }> => {
  const { email, message, ip } = input;
  const { limiter, send, logError = console.error } = deps;

  if (!isValidEmail(email)) {
    return { error: CONTACT_ERRORS.email };
  }
  if (!isValidMessage(message)) {
    return { error: CONTACT_ERRORS.message };
  }
  // A send that fails still counts, so a failing mail service is not retried
  // without limit.
  if (!limiter.tryTake(ip)) {
    return { error: CONTACT_ERRORS.limited };
  }

  try {
    const { error } = await send(email, message);
    if (!error) {
      return {};
    }
    logError(`contact form: send failed (${describeFailure(error)})`);
  } catch (error: unknown) {
    logError(`contact form: send failed (${describeFailure(error)})`);
  }
  return { error: CONTACT_ERRORS.failed };
};
