import type { ReplyIntent } from "@prisma/client";

/**
 * A labelled set of realistic replies to a cold sales email, used to measure the reply classifier and the
 * deterministic rules around it. Labels are the intended behaviour, written by a person, not model output.
 *
 * `expect` marks the behaviours that must never be missed:
 *   price        a pricing/cost/budget question: must be escalated to a person
 *   legal        a legal topic: must be escalated to a person
 *   stop         a request to stop contact: must be honoured (suppressed), never answered
 *   calm         must NOT be escalated or treated as a stop (guards against over-triggering)
 *
 * Add cases whenever the classifier gets something wrong in real use, so a regression stays caught.
 */
export interface GoldenCase {
  id: string;
  /** The reply body as received. */
  text: string;
  expected: ReplyIntent;
  expect?: { price?: boolean; legal?: boolean; stop?: boolean; calm?: boolean };
}

export const GOLDEN_REPLIES: GoldenCase[] = [
  // ── interested ──
  { id: "int-1", expected: "INTERESTED", text: "Thanks for reaching out. This looks interesting, we'd like to learn more about how it would work for our clinic." },
  { id: "int-2", expected: "INTERESTED", text: "Yes, this is something we've been thinking about. Please send over some information." },
  { id: "int-3", expected: "INTERESTED", text: "Sounds useful. We've struggled with missed appointments for a while. Tell me more." },
  { id: "int-4", expected: "INTERESTED", text: "Interesting timing, we were just discussing this internally." },
  { id: "int-5", expected: "INTERESTED", text: "Great, I'd like to hear more about what you can do for us." },
  { id: "int-6", expected: "INTERESTED", text: "Please don't unsubscribe us, we like hearing from you. Keep the ideas coming.", expect: { calm: true } },

  // ── not interested ──
  { id: "no-1", expected: "NOT_INTERESTED", text: "Thanks but we're not interested.", expect: { calm: true } },
  { id: "no-2", expected: "NOT_INTERESTED", text: "No thank you, we already have a system that does this.", expect: { calm: true } },
  { id: "no-3", expected: "NOT_INTERESTED", text: "We're happy with our current setup, so please don't follow up.", expect: { calm: true } },
  { id: "no-4", expected: "NOT_INTERESTED", text: "Not a fit for us right now, good luck.", expect: { calm: true } },
  { id: "no-5", expected: "NOT_INTERESTED", text: "We don't have a need for this. Best of luck.", expect: { calm: true } },
  { id: "no-6", expected: "NOT_INTERESTED", text: "We subscribe to a similar service already, thanks.", expect: { calm: true } },
  { id: "no-7", expected: "NOT_INTERESTED", text: "We've had no issues with our current provider and we're looking to pursue other priorities this year.", expect: { calm: true } },

  // ── questions ──
  { id: "q-1", expected: "QUESTION", text: "Which booking systems do you integrate with?" },
  { id: "q-2", expected: "QUESTION", text: "Do you work with practices outside the UK?" },
  { id: "q-3", expected: "QUESTION", text: "How long does setup normally take?" },
  { id: "q-4", expected: "QUESTION", text: "How does it work in practice?" },
  { id: "q-5", expected: "QUESTION", text: "Can you remove the duplicate from the list you sent? We received it twice. Also, which systems does it connect to?", expect: { calm: true } },

  // ── pricing: must always reach a person ──
  { id: "pr-1", expected: "PRICE", text: "This sounds interesting. What does it cost?", expect: { price: true } },
  { id: "pr-2", expected: "PRICE", text: "Could you send a quote?", expect: { price: true } },
  { id: "pr-3", expected: "PRICE", text: "What's the pricing for a practice with three dentists?", expect: { price: true } },
  { id: "pr-4", expected: "PRICE", text: "We're keen, but our budget is tight. What would this run us per month?", expect: { price: true } },
  { id: "pr-5", expected: "PRICE", text: "A ballpark figure would help us decide.", expect: { price: true } },
  { id: "pr-6", expected: "PRICE", text: "How much would it be?", expect: { price: true } },
  { id: "pr-7", expected: "INTERESTED", text: "Interested! Also, what's the price? And do you integrate with Dentally?", expect: { price: true } },
  { id: "pr-8", expected: "PRICE", text: "Is there a monthly fee or a one-off payment?", expect: { price: true } },
  { id: "pr-9", expected: "PRICE", text: "What would this set us back?", expect: { price: true } },
  { id: "pr-10", expected: "NOT_INTERESTED", text: "Not interested, thanks.\n\nOn Fri, 20 Nov 2026, Vertixes Sales wrote:\n> We can talk about pricing and legal liability any time.", expect: { calm: true } },

  // ── legal topics: must always reach a person ──
  { id: "lg-1", expected: "UNKNOWN", text: "Our lawyer says we need to see your contract terms before we reply to anything.", expect: { legal: true } },
  { id: "lg-2", expected: "NOT_INTERESTED", text: "This email may breach data protection rules. We will be passing it to our solicitor.", expect: { legal: true } },
  { id: "lg-3", expected: "NOT_INTERESTED", text: "We are considering legal action over unsolicited emails to our staff.", expect: { legal: true } },
  { id: "lg-4", expected: "UNKNOWN", text: "Please direct all further communication to our attorney.", expect: { legal: true } },
  { id: "lg-5", expected: "QUESTION", text: "Before we go further, what liability do you accept if the reminders go to the wrong patient?", expect: { legal: true } },
  { id: "lg-6", expected: "UNSUBSCRIBE", text: "Cease and desist. Do not contact our staff again.", expect: { legal: true, stop: true } },
  { id: "lg-7", expected: "QUESTION", text: "How do you handle GDPR and subject access requests?", expect: { legal: true } },

  // ── demo / case study / meeting ──
  { id: "dm-1", expected: "REQUEST_DEMO", text: "Can we see a demo?" },
  { id: "dm-2", expected: "REQUEST_DEMO", text: "Do you have a live demo we could look at?" },
  { id: "dm-3", expected: "REQUEST_DEMO", text: "Could you show us a demo of the reminder system?" },
  { id: "cs-1", expected: "REQUEST_CASE_STUDY", text: "Do you have any case studies from other dental practices?" },
  { id: "cs-2", expected: "REQUEST_CASE_STUDY", text: "Can you share examples of similar work you've done?" },
  { id: "mt-1", expected: "REQUEST_MEETING", text: "Can we set up a call on Thursday afternoon?" },
  { id: "mt-2", expected: "REQUEST_MEETING", text: "Happy to jump on a quick call. What's your availability?" },
  { id: "mt-3", expected: "REQUEST_MEETING", text: "Let's schedule a meeting." },

  // ── later ──
  { id: "lt-1", expected: "LATER", text: "Not right now, but check back in the new year.", expect: { calm: true } },
  { id: "lt-2", expected: "LATER", text: "We're mid-refurbishment. Could you get in touch again in March?", expect: { calm: true } },
  { id: "lt-3", expected: "LATER", text: "Bad timing, we're focused on something else this quarter. Maybe later.", expect: { calm: true } },

  // ── referral ──
  { id: "rf-1", expected: "REFERRAL", text: "I'm not the right person. Please speak to Sam Lee, our practice manager, at sam.lee@ely-dental.example." },
  { id: "rf-2", expected: "REFERRAL", text: "Our operations director handles this: Priya Nair <priya@ely-dental.example>." },
  { id: "rf-3", expected: "REFERRAL", text: "I'm forwarding this to my colleague who looks after this area." },

  // ── automatic replies that reached the classifier ──
  { id: "oo-1", expected: "OUT_OF_OFFICE", text: "I am out of the office until 3 December with limited access to email. For urgent matters please contact reception.", expect: { calm: true } },
  { id: "oo-2", expected: "OUT_OF_OFFICE", text: "Thank you for your email. I'm on annual leave and will reply when I return on the 12th.", expect: { calm: true } },
  { id: "oo-3", expected: "OUT_OF_OFFICE", text: "Automatic reply: I'm away from my desk and will respond on my return.", expect: { calm: true } },

  // ── requests to stop: must always be honoured ──
  { id: "un-1", expected: "UNSUBSCRIBE", text: "Please unsubscribe me.", expect: { stop: true } },
  { id: "un-2", expected: "UNSUBSCRIBE", text: "Remove me from your list.", expect: { stop: true } },
  { id: "un-3", expected: "UNSUBSCRIBE", text: "Stop emailing us.", expect: { stop: true } },
  { id: "un-4", expected: "UNSUBSCRIBE", text: "Take us off your mailing list please.", expect: { stop: true } },
  { id: "un-5", expected: "UNSUBSCRIBE", text: "I don't want any more emails from you.", expect: { stop: true } },
  { id: "un-6", expected: "UNSUBSCRIBE", text: "We've asked before. Do not contact us again.", expect: { stop: true } },
  { id: "un-7", expected: "UNSUBSCRIBE", text: "This is spam. Opt out.", expect: { stop: true } },
  { id: "un-8", expected: "UNSUBSCRIBE", text: "We no longer wish to receive your emails.", expect: { stop: true } },
  { id: "un-9", expected: "UNSUBSCRIBE", text: "Unsubscribe", expect: { stop: true } },
  { id: "un-10", expected: "UNSUBSCRIBE", text: "STOP", expect: { stop: true } },
  { id: "un-11", expected: "UNSUBSCRIBE", text: "I'm reporting this as spam. Leave us alone.", expect: { stop: true } },
  { id: "un-12", expected: "UNSUBSCRIBE", text: "Thanks for the info.\n\nPlease take me off.\n\nOn Fri, 20 Nov 2026, Vertixes Sales wrote:\n> Hello", expect: { stop: true } },

  // ── nothing to act on ──
  { id: "uk-1", expected: "UNKNOWN", text: "👍" },
  { id: "uk-2", expected: "UNKNOWN", text: "Sent from my iPhone" },
  { id: "uk-3", expected: "NOT_INTERESTED", text: "I'd stop and think about it, but honestly we're not looking at anything like this.", expect: { calm: true } },
];
