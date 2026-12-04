"use server";

import React from "react";
import { Resend } from "resend";
import { validateString, getErrorMessage } from "@/lib/utils";
import ContactFormEmail from "@/email/contact-form-email";

export const sendEmail = async (formData: FormData) => {
  const senderEmail = formData.get('傳送Email');
  const message = formData.get('訊息');

  console.log('Received formData:', formData);
  console.log('senderEmail:', senderEmail);
  console.log('message:', message);



  if (!validateString(senderEmail, 500)) {
    return {
      error: "錯誤的寄件者email地址",
    };
  }
  if (!validateString(message, 5000)) {
    return {
      error: "錯誤的留言內容",
    };
  }

  // Create the client per request: the Resend constructor throws when the key
  // is missing, so a module-level client breaks the whole action module.
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      error: "郵件服務尚未設定，請改用 Email 聯絡",
    };
  }

  let data;
  try {
    const resend = new Resend(apiKey);
    // resend v6 resolves with { data, error } instead of throwing API errors.
    const result = await resend.emails.send({
      from: "Contact Form <onboarding@resend.dev>",
      to: "jason6080717@gmail.com",
      subject: "來自個人網站聯絡表單的訊息",
      replyTo: senderEmail,
      react: React.createElement(ContactFormEmail, {
        message: message,
        senderEmail: senderEmail,
      }),
    });
    if (result.error) {
      return {
        error: getErrorMessage(result.error),
      };
    }
    data = result.data;
  } catch (error: unknown) {
    return {
      error: getErrorMessage(error),
    };
  }

  return {
    data,
  };
};
