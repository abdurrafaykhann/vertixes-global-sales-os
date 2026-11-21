/**
 * Realistic raw RFC 822 messages for tests: what mail servers and clients actually produce, including the
 * awkward cases (alias senders, quoted-printable, DSNs, out-of-office, bounces with no machine-readable
 * part). Lines are CRLF-joined as on the wire.
 */
const crlf = (lines: string[]) => lines.join("\r\n");

/** The email WE sent, as the receiving side would quote it. */
export const OUR_MESSAGE_ID = "<20261121.abc123@vertixes.example>";

export const humanReply = crlf([
  "Received: from mail-wr1-f41.google.com (mail-wr1-f41.google.com [209.85.221.41])",
  "Message-ID: <CAF3x9reply001@mail.gmail.com>",
  "In-Reply-To: " + OUR_MESSAGE_ID,
  "References: " + OUR_MESSAGE_ID,
  "From: Jo Bloggs <jo@ely-dental.example>",
  "To: Vertixes Sales <sales@vertixes.example>",
  "Subject: Re: Appointment reminders for Ely Dental",
  "Date: Sat, 21 Nov 2026 09:14:00 +0000",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=UTF-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Thanks for getting in touch =E2=80=94 we're interested. Could you send more details?",
  "",
  "On Fri, 20 Nov 2026, Vertixes Sales wrote:",
  "> Hello Dr Bloggs, I noticed Ely Dental offers online booking",
  "",
]);

/** A colleague replying from a different address, still threaded by header. */
export const aliasReply = crlf([
  "Message-ID: <alias-reply-777@outlook.example>",
  "In-Reply-To: <CAF3x9reply001@mail.gmail.com>",
  "References: " + OUR_MESSAGE_ID + " <CAF3x9reply001@mail.gmail.com>",
  "From: \"Practice Manager\" <manager@ely-dental-group.example>",
  "To: sales@vertixes.example",
  "Subject: Re: Appointment reminders for Ely Dental",
  "Date: Sat, 21 Nov 2026 10:02:00 +0000",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "Jo forwarded this to me. Please call the practice on Monday.",
  "",
]);

/** A person who writes in with no connection to anything we sent. */
export const strangerMail = crlf([
  "Message-ID: <stranger-1@somewhere.example>",
  "From: Pat Someone <pat@unrelated.example>",
  "To: sales@vertixes.example",
  "Subject: Partnership enquiry",
  "Date: Sat, 21 Nov 2026 11:00:00 +0000",
  "MIME-Version: 1.0",
  "Content-Type: text/html; charset=UTF-8",
  "",
  "<html><body><p>Hello,</p><p>We'd like to talk about a <b>partnership</b>.</p></body></html>",
  "",
]);

/** A mail with no Message-ID at all (it happens). */
export const noMessageId = crlf([
  "From: Old System <legacy@old.example>",
  "To: sales@vertixes.example",
  "Subject: Hello",
  "Date: Sat, 21 Nov 2026 11:30:00 +0000",
  "",
  "Plain note.",
  "",
]);

/** A Gmail-style permanent bounce: multipart/report with a delivery-status part and the returned original. */
export const hardBounceDsn = crlf([
  "Message-ID: <dsn-hard-1@googlemail.example>",
  "From: Mail Delivery Subsystem <mailer-daemon@googlemail.example>",
  "To: sales@vertixes.example",
  "Subject: Delivery Status Notification (Failure)",
  "Date: Sat, 21 Nov 2026 09:00:05 +0000",
  "Auto-Submitted: auto-replied",
  "MIME-Version: 1.0",
  'Content-Type: multipart/report; report-type=delivery-status; boundary="BOUND-1"',
  "",
  "--BOUND-1",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "** Address not found **",
  "",
  "Your message wasn't delivered to ghost@ely-dental.example because the address couldn't be found.",
  "",
  "--BOUND-1",
  "Content-Type: message/delivery-status",
  "",
  "Reporting-MTA: dns; googlemail.example",
  "",
  "Final-Recipient: rfc822; ghost@ely-dental.example",
  "Action: failed",
  "Status: 5.1.1",
  "Diagnostic-Code: smtp; 550-5.1.1 The email account that you tried to reach does not exist.",
  "",
  "--BOUND-1",
  "Content-Type: message/rfc822",
  "",
  "Message-ID: " + OUR_MESSAGE_ID,
  "From: sales@vertixes.example",
  "To: ghost@ely-dental.example",
  "Subject: Appointment reminders for Ely Dental",
  "",
  "Hello Dr Bloggs...",
  "",
  "--BOUND-1--",
  "",
]);

/** A temporary failure (mailbox full): Action failed but a 4.x.x status, or "delayed". */
export const softBounceDsn = crlf([
  "Message-ID: <dsn-soft-1@googlemail.example>",
  "From: Mail Delivery Subsystem <mailer-daemon@googlemail.example>",
  "To: sales@vertixes.example",
  "Subject: Delivery Status Notification (Delay)",
  "Date: Sat, 21 Nov 2026 09:30:00 +0000",
  "MIME-Version: 1.0",
  'Content-Type: multipart/report; report-type=delivery-status; boundary="BOUND-2"',
  "",
  "--BOUND-2",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "Delivery to full@ely-dental.example has been delayed.",
  "",
  "--BOUND-2",
  "Content-Type: message/delivery-status",
  "",
  "Reporting-MTA: dns; googlemail.example",
  "",
  "Final-Recipient: rfc822; full@ely-dental.example",
  "Action: delayed",
  "Status: 4.2.2",
  "Diagnostic-Code: smtp; 452 4.2.2 The email account is over quota",
  "",
  "--BOUND-2",
  "Content-Type: text/rfc822-headers",
  "",
  "Message-ID: " + OUR_MESSAGE_ID,
  "To: full@ely-dental.example",
  "",
  "--BOUND-2--",
  "",
]);

/** A Postfix-style bounce as plain text, with no delivery-status part. */
export const plainTextBounce = crlf([
  "Message-ID: <plain-bounce-1@mx.old-host.example>",
  "From: MAILER-DAEMON@mx.old-host.example (Mail Delivery System)",
  "To: sales@vertixes.example",
  "Subject: Undelivered Mail Returned to Sender",
  "Date: Sat, 21 Nov 2026 09:45:00 +0000",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "This is the mail system at host mx.old-host.example.",
  "",
  "I'm sorry to have to inform you that your message could not be delivered to one or more recipients.",
  "",
  "<nobody@old-practice.example>: host mx.old-practice.example said: 550 5.1.1 <nobody@old-practice.example>: Recipient address rejected: User unknown in virtual mailbox table",
  "",
]);

/** A bounce we can't judge: it fails to say whether the problem is permanent. */
export const ambiguousBounce = crlf([
  "Message-ID: <ambiguous-1@mx.example>",
  "From: postmaster@mx.example",
  "To: sales@vertixes.example",
  "Subject: Mail delivery failed",
  "Date: Sat, 21 Nov 2026 09:50:00 +0000",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "Your message to <someone@vague.example> could not be delivered. Please contact your administrator.",
  "",
]);

/** An Exchange out-of-office reply. */
export const outOfOffice = crlf([
  "Message-ID: <ooo-1@exchange.example>",
  "In-Reply-To: " + OUR_MESSAGE_ID,
  "References: " + OUR_MESSAGE_ID,
  "From: Jo Bloggs <jo@ely-dental.example>",
  "To: sales@vertixes.example",
  "Subject: Automatic reply: Appointment reminders for Ely Dental",
  "Date: Sat, 21 Nov 2026 09:15:00 +0000",
  "Auto-Submitted: auto-replied",
  "X-Auto-Response-Suppress: All",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "I am out of the office until 30 November with limited access to email.",
  "",
]);

/** An auto-reply that only gives itself away by its subject. */
export const subjectOnlyAutoReply = crlf([
  "Message-ID: <ooo-2@legacy.example>",
  "From: Reception <reception@ely-dental.example>",
  "To: sales@vertixes.example",
  "Subject: Out of Office: Appointment reminders",
  "Date: Sat, 21 Nov 2026 09:16:00 +0000",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "The office is closed for the holidays.",
  "",
]);
