"use server";

import React from "react";
import { headers } from "next/headers";
import { Resend } from "resend";
import ContactFormEmail from "@/email/contact-form-email";
import { createSendLimiter, readLimit, submitContact } from "@/lib/contact";

// The counts live in this process. They start again when the server restarts.
const limiter = createSendLimiter({
  perIpPerHour: readLimit(process.env.CONTACT_LIMIT_PER_IP_PER_HOUR, 5),
  perDay: readLimit(process.env.CONTACT_LIMIT_PER_DAY, 50),
});

export const sendEmail = async (formData: FormData) => {
  // Create the client per request: the Resend constructor throws when the key
  // is missing, so a module-level client breaks the whole action module.
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      error: "郵件服務尚未設定，請改用 Email 聯絡",
    };
  }

  // The reverse proxy in front of the site sets X-Real-IP.
  const ip = (await headers()).get("x-real-ip")?.trim() || "unknown";

  return submitContact(
    { email: formData.get("傳送Email"), message: formData.get("訊息"), ip },
    {
      limiter,
      // resend v6 resolves with { data, error } instead of throwing API errors.
      send: (senderEmail, message) =>
        new Resend(apiKey).emails.send({
          from: "Contact Form <onboarding@resend.dev>",
          to: "jason6080717@gmail.com",
          subject: "來自個人網站聯絡表單的訊息",
          replyTo: senderEmail,
          react: React.createElement(ContactFormEmail, {
            message: message,
            senderEmail: senderEmail,
          }),
        }),
    }
  );
};
