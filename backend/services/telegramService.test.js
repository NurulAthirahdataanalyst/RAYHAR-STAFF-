const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");

process.env.TELEGRAM_BOT_TOKEN = "test-token";
process.env.TELEGRAM_CHAT_ID = "-1001234567890";

const {
  sendLeaveStatusUpdateTelegramNotification,
  sendTelegramMessage,
  editTelegramMessage,
} = require("./telegramService");

const sampleLeave = {
  leave_id: 75,
  user_id: "E049",
  employee_id: "E049",
  full_name: "NUR AINA BINTI MOHD RAZALI",
  company_name: "Ray Rent Travels",
  branch: "RAYRENT",
  department: "Rental Coordinator",
  leave_type: "Annual/Emergency Leave",
  balance_days: 6,
  start_date: "2026-12-12",
  end_date: "2026-12-13",
  days: 2,
  waris_phone: "0168479541",
  status: "Pending Fleet Supervisor",
  telegram_message_id: 38,
};

test("final Approved updates original message in place AND sends reply alert", async () => {
  const calls = [];
  const origPost = axios.post;
  axios.post = async (url, payload) => {
    calls.push({ url, payload });
    return { data: { ok: true, result: { message_id: 99 } } };
  };

  try {
    const res = await sendLeaveStatusUpdateTelegramNotification(sampleLeave, {
      nextStatus: "Approved",
      approverName: "MUHAMMAD AIMAN BIN ZULKIFLI",
      approverRole: "Fleet Supervisor",
      telegramMessageId: 38,
    });

    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/editMessageText$/);
    assert.equal(calls[0].payload.message_id, 38);
    assert.match(calls[0].payload.text, /Leave Request Approved/);
    assert.match(calls[0].payload.text, /<b>Approval Status:<\/b>\nApproved/);
    assert.match(calls[0].payload.text, /MUHAMMAD AIMAN BIN ZULKIFLI \(Fleet Supervisor\)/);

    assert.match(calls[1].url, /\/sendMessage$/);
    assert.equal(calls[1].payload.reply_parameters.message_id, 38);
    assert.match(calls[1].payload.text, /Leave Request Approved/);
    assert.equal(res.originalUpdated, true);
    assert.equal(res.messageId, 99);
  } finally {
    axios.post = origPost;
  }
});

test("final Approved still sends reply alert if original message cannot be edited", async () => {
  const calls = [];
  const origPost = axios.post;
  axios.post = async (url, payload) => {
    calls.push({ url, payload });
    if (url.endsWith("/editMessageText")) {
      const err = new Error("Bad Request");
      err.response = { status: 400, data: { description: "Bad Request: message to edit not found" } };
      throw err;
    }
    return { data: { ok: true, result: { message_id: 100 } } };
  };

  try {
    const res = await sendLeaveStatusUpdateTelegramNotification(sampleLeave, {
      nextStatus: "Approved",
      approverName: "MUHAMMAD AIMAN BIN ZULKIFLI",
      approverRole: "Fleet Supervisor",
      telegramMessageId: 38,
    });

    assert.equal(calls.length, 2);
    assert.equal(res.originalUpdated, false);
    assert.equal(res.messageId, 100);
  } finally {
    axios.post = origPost;
  }
});

test("intermediate Pending endorsement falls back to sendMessage when original message is missing", async () => {
  const calls = [];
  const origPost = axios.post;
  axios.post = async (url, payload) => {
    calls.push({ url, payload });
    if (url.endsWith("/editMessageText")) {
      const err = new Error("Bad Request");
      err.response = { status: 400, data: { description: "Bad Request: message to edit not found" } };
      throw err;
    }
    return { data: { ok: true, result: { message_id: 101 } } };
  };

  try {
    const res = await sendLeaveStatusUpdateTelegramNotification(sampleLeave, {
      nextStatus: "Pending Fleet Supervisor",
      approverName: "AMIR HAKIM BIN ROSLI",
      approverRole: "Rental Coordinator",
      telegramMessageId: 38,
    });

    assert.equal(calls.length, 2);
    assert.match(calls[1].url, /\/sendMessage$/);
    assert.equal(res.fallbackSent, true);
    assert.equal(res.messageId, 101);
  } finally {
    axios.post = origPost;
  }
});

test("intermediate Pending endorsement rethrows transient errors so reconciliation can retry", async () => {
  const origPost = axios.post;
  let attempts = 0;
  axios.post = async () => {
    attempts++;
    const err = new Error("Service Unavailable");
    err.response = { status: 503, data: { description: "Service Unavailable" } };
    throw err;
  };

  try {
    await assert.rejects(
      () =>
        sendLeaveStatusUpdateTelegramNotification(sampleLeave, {
          nextStatus: "Pending Fleet Supervisor",
          approverName: "AMIR HAKIM BIN ROSLI",
          approverRole: "Rental Coordinator",
          telegramMessageId: 38,
        }),
      /Service Unavailable/
    );
    assert.equal(attempts, 3);
  } finally {
    axios.post = origPost;
  }
});

test("sendTelegramMessage retries without reply_parameters if reply target is rejected", async () => {
  const calls = [];
  const origPost = axios.post;
  axios.post = async (url, payload) => {
    calls.push(payload);
    if (payload.reply_parameters) {
      const err = new Error("Bad Request");
      err.response = { status: 400, data: { description: "Bad Request: message to be replied not found" } };
      throw err;
    }
    return { data: { ok: true, result: { message_id: 102 } } };
  };

  try {
    const res = await sendTelegramMessage("Hello", { replyToMessageId: 38 });
    assert.equal(calls.length, 2);
    assert.ok(calls[0].reply_parameters);
    assert.equal(calls[1].reply_parameters, undefined);
    assert.equal(res.messageId, 102);
  } finally {
    axios.post = origPost;
  }
});

test("editTelegramMessage truncates caption when falling back to editMessageCaption", async () => {
  const calls = [];
  const origPost = axios.post;
  axios.post = async (url, payload) => {
    calls.push({ url, payload });
    if (url.endsWith("/editMessageText")) {
      const err = new Error("Bad Request");
      err.response = { status: 400, data: { description: "Bad Request: there is no text in the message to edit" } };
      throw err;
    }
    return { data: { ok: true, result: { message_id: 38 } } };
  };

  try {
    const longText = Array.from({ length: 60 }, (_, i) => `<b>Line ${i}:</b> Value_${i}_1234567890`).join("\n");
    await editTelegramMessage(38, longText);
    assert.equal(calls.length, 2);
    assert.match(calls[1].url, /\/editMessageCaption$/);
    assert.ok(calls[1].payload.caption.length <= 1024);
  } finally {
    axios.post = origPost;
  }
});
