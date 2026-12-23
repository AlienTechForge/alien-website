// Tests for the contact form rules. The mail sender is always a stand-in:
// nothing here sends mail, reads a key or uses the network.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTACT_ERRORS,
  createSendLimiter,
  readLimit,
  submitContact,
} from "../lib/contact.ts";

const HOUR = 60 * 60 * 1000;
const VISITOR = { email: "visitor@example.com", message: "synthetic test message" };

// A form with a fake clock, a fake sender and a captured error log.
const setup = ({ perIpPerHour = 5, perDay = 50, sendResult = {} } = {}) => {
  const state = { time: 0, sent: [], logged: [], sendResult };
  const limiter = createSendLimiter({ perIpPerHour, perDay }, () => state.time);
  const submit = (fields = {}, ip = "198.51.100.1") =>
    submitContact(
      { ...VISITOR, ip, ...fields },
      {
        limiter,
        send: async (email, message) => {
          state.sent.push({ email, message });
          if (state.sendResult instanceof Error) throw state.sendResult;
          return state.sendResult;
        },
        logError: (text) => state.logged.push(text),
      }
    );
  return { state, submit };
};

test("a valid form is sent once with the visitor's address and message", async () => {
  const { state, submit } = setup();
  assert.deepEqual(await submit(), {});
  assert.deepEqual(state.sent, [VISITOR]);
  assert.deepEqual(state.logged, []);
});

test("ordinary addresses are accepted", async () => {
  const { state, submit } = setup({ perIpPerHour: 100 });
  for (const email of ["a@b.co", "first.last+tag@mail.example.com", "王小明@例子.tw"]) {
    assert.deepEqual(await submit({ email }), {}, email);
  }
  assert.equal(state.sent.length, 3);
});

test("a value that is not one email address is refused and nothing is sent", async () => {
  const { state, submit } = setup();
  const refused = [
    "",
    null,
    42,
    "no-at-sign",
    "a@b",
    "a@@b.com",
    "a b@c.com",
    "a@b.com\nx@y.com",
    "a@b.com\r\nBcc: x@y.com",
    "a@b.com, x@y.com",
    "a@b.com;x@y.com",
    "Name <a@b.com>",
    '"a"@b.com',
    `${"a".repeat(500)}@b.com`,
  ];
  for (const email of refused) {
    assert.deepEqual(await submit({ email }), { error: CONTACT_ERRORS.email }, String(email));
  }
  assert.equal(state.sent.length, 0);
});

test("an empty, too long or non-text message is refused and nothing is sent", async () => {
  const { state, submit } = setup();
  for (const message of ["", null, {}, "x".repeat(5001)]) {
    assert.deepEqual(await submit({ message }), { error: CONTACT_ERRORS.message });
  }
  assert.deepEqual(await submit({ message: "x".repeat(5000) }), {});
  assert.equal(state.sent.length, 1);
});

test("one address can send a limited number of times per hour", async () => {
  const { state, submit } = setup({ perIpPerHour: 3 });
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await submit(), {});
  }
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.limited });
  assert.equal(state.sent.length, 3);

  // Another visitor is not affected.
  assert.deepEqual(await submit({}, "198.51.100.2"), {});

  // Just before the hour is over the limit still holds; after it, it does not.
  state.time = HOUR - 1;
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.limited });
  state.time = HOUR;
  assert.deepEqual(await submit(), {});
  assert.equal(state.sent.length, 5);
});

test("the whole site can send a limited number of times per day", async () => {
  const { state, submit } = setup({ perIpPerHour: 1, perDay: 3 });
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await submit({}, `203.0.113.${i}`), {});
  }
  assert.deepEqual(await submit({}, "203.0.113.200"), { error: CONTACT_ERRORS.limited });
  assert.equal(state.sent.length, 3);

  state.time = 24 * HOUR - 1;
  assert.deepEqual(await submit({}, "203.0.113.201"), { error: CONTACT_ERRORS.limited });
  state.time = 24 * HOUR;
  assert.deepEqual(await submit({}, "203.0.113.202"), {});
  assert.equal(state.sent.length, 4);
});

test("refused input does not use up the limit", async () => {
  const { state, submit } = setup({ perIpPerHour: 1 });
  assert.deepEqual(await submit({ email: "not an email" }), { error: CONTACT_ERRORS.email });
  assert.deepEqual(await submit({ message: "" }), { error: CONTACT_ERRORS.message });
  assert.deepEqual(await submit(), {});
  assert.equal(state.sent.length, 1);
});

test("when the mail service refuses, the visitor gets the fixed message", async () => {
  const { state, submit } = setup({
    sendResult: {
      error: {
        name: "validation_error",
        statusCode: 422,
        message: `internal detail about ${VISITOR.email}: ${VISITOR.message}`,
      },
    },
  });
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.failed });
  assert.deepEqual(state.logged, [
    "contact form: send failed (name=validation_error status=422)",
  ]);
});

test("when sending throws, the visitor gets the fixed message", async () => {
  const { state, submit } = setup({
    sendResult: new TypeError(`fetch failed for ${VISITOR.email}: ${VISITOR.message}`),
  });
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.failed });
  assert.deepEqual(state.logged, ["contact form: send failed (name=TypeError status=none)"]);
});

test("a failed send still counts toward the limit", async () => {
  const { state, submit } = setup({ perIpPerHour: 2, sendResult: { error: { name: "x" } } });
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.failed });
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.failed });
  assert.deepEqual(await submit(), { error: CONTACT_ERRORS.limited });
  assert.equal(state.sent.length, 2);
});

test("a limit setting that is not a positive whole number gives the default", () => {
  assert.equal(readLimit("10", 5), 10);
  for (const value of [undefined, "", "0", "-1", "1.5", "abc"]) {
    assert.equal(readLimit(value, 5), 5, String(value));
  }
});
