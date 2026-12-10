import "server-only";

import nodemailer from "nodemailer";

// Locally SMTP_URL points at Mailpit (docker compose), which shows every email at http://localhost:8025.
// In production, point SMTP_URL at a real provider. Links are built from APP_URL, never from request headers,
// so a forged Host header can't redirect reset links to someone else's site.
const transport = nodemailer.createTransport(process.env.SMTP_URL ?? "smtp://localhost:1025");
const from = process.env.MAIL_FROM ?? "Cinema Booking <no-reply@cinema-booking.test>";
export const appUrl = (path: string) => new URL(path, process.env.APP_URL ?? "http://localhost:3000").toString();

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function layout(name: string, intro: string, action: string, url: string, outro: string) {
  const text = `Hi ${name},\n\n${intro}\n\n${action}: ${url}\n\n${outro}\n\nCinema Booking, The Regent`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;color:#1c2a31;line-height:1.5">
<p>Hi ${escapeHtml(name)},</p>
<p>${intro}</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 18px;border-radius:6px;background:#f3c76c;color:#1c2a31;font-weight:600;text-decoration:none">${action}</a></p>
<p style="color:#52646c;font-size:14px">Or paste this link into your browser:<br>${escapeHtml(url)}</p>
<p style="color:#52646c;font-size:14px">${outro}</p>
<p style="color:#52646c;font-size:14px">Cinema Booking, The Regent</p>
</div>`;
  return { text, html };
}

export function sendVerificationEmail(to: string, name: string, url: string) {
  return transport.sendMail({
    from,
    to,
    subject: "Confirm your email address",
    ...layout(name, "Please confirm this is your email address so you can book seats.", "Confirm email address", url, "This link expires in 24 hours. If you didn't create an account, you can ignore this email."),
  });
}

export function sendPasswordResetEmail(to: string, name: string, url: string) {
  return transport.sendMail({
    from,
    to,
    subject: "Reset your password",
    ...layout(name, "We received a request to reset your password.", "Choose a new password", url, "This link expires in 1 hour and can be used once. If you didn't ask for this, ignore this email: your password won't change."),
  });
}
